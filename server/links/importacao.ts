/**
 * Links V2 — prévia e confirmação de importação (LK-303). docs/links/importacao.md.
 *
 * Camadas separadas: leitura (shared/links/importacao.ts) → validação/normalização/deduplicação (prévia, aqui,
 * sem gravar nada) → persistência (confirmação, transação + persistirAgora()).
 * - A prévia vive só em memória (30 min). Nada do conteúdo importado é gravado além dos links escolhidos;
 *   `link_imports` guarda só contagens e índices.
 * - Idempotência: o mesmo `reqId` (reenvio técnico após timeout/falha) devolve o mesmo resultado, sem criar nada.
 *   Uma nova importação dos mesmos links é outra prévia: o que já existe aparece como "já existe".
 * - Revalidação: na confirmação, as correspondências com links existentes são recalculadas; se mudaram desde a
 *   prévia (outra aba/aparelho), nada é gravado e a prévia nova volta para revisão.
 * - Nunca sobrescreve título, nota, categoria ou tags de um link existente; "completar" só preenche título
 *   provisório. NENHUMA chamada de IA e NENHUMA requisição de rede.
 */
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { backupDbFile, dbFilePath } from '../database/db'
import { broadcast } from '../events'
import { tt } from '../i18n'
import { lerImportacao, type FormatoImportacao, type ItemBruto, type ResultadoLeitura } from '../../shared/links/importacao'
import {
  ehFinalidade, LIMITES, type AcaoImportacao, type DecisoesImportacao, type Finalidade, type ItemPrevia, type PreviaImportacao,
  type PreviaMudou, type ResultadoImportacao, type ResultadoItemImportacao, type StatusPrevia
} from '../../shared/links/tipos'
import { chaveParecida, classificarRisco, diferencasEntre, dominio, nomeKey, normalizarTexto, redigir, textoDeBusca, tituloProvisorio, urlKey, validarUrl } from '../../shared/links/url'
import { agora, all, emBlocos, espelharTags, exec, garantirTag, lastId, one, ph, validarCategoria } from './repo'
import { ehData, validarRegra } from '../../shared/links/recorrencia'
import { ESTADOS_CONSUMO, INTENCOES } from '../../shared/links/tipos'
import { conexao, persistirAgora, type Conexao } from '../database/sql'

const TTL_MS = 30 * 60_000
const MAX_PREVIAS = 5
/** Acima disto, backup do banco antes de gravar (mecanismo existente `backupDbFile`), mantendo só os 3 últimos. */
export const LIMIAR_BACKUP = 200
const PREFIXO_BACKUP = 'pre-importacao-links'
const BACKUPS_MANTIDOS = 3

interface PreviaInterna {
  previa: PreviaImportacao
  leitura: ResultadoLeitura
  /** urlKey → ids existentes no momento da prévia (para revalidar na confirmação). */
  estado: string
  hash: string
  em: number
}
const previas = new Map<string, PreviaInterna>()

function limparExpiradas(): void {
  const agoraMs = Date.now()
  for (const [id, p] of previas) if (agoraMs - p.em > TTL_MS) previas.delete(id)
  while (previas.size > MAX_PREVIAS) previas.delete(previas.keys().next().value as string)
}

const ACAO_PADRAO: Record<StatusPrevia, AcaoImportacao> = {
  novo: 'importar',
  parecido: 'importar',
  existente: 'usar_existente',
  duplicado_lote: 'ignorar',
  invalido: 'ignorar'
}

interface LinhaExistente {
  id: number
  url: string
  title: string
  purpose: string
  archivedAt: string | null
  urlKey: string
}

/** Classifica cada item: inválido > duplicado no lote > já existe (exato) > possível duplicata > novo. */
function classificar(db: Conexao, leitura: ResultadoLeitura): { itens: ItemPrevia[]; estado: string } {
  const chaves = leitura.itens.map((it) => {
    const v = validarUrl(it.url)
    return v.ok ? urlKey(v.original) : null
  })
  const distintas = [...new Set(chaves.filter((k): k is string => !!k))]
  const existentes = new Map<string, LinhaExistente[]>()
  for (const b of emBlocos(distintas)) {
    for (const l of all<LinhaExistente>(db, `SELECT id, url, title, purpose, archivedAt, urlKey FROM links WHERE urlKey IN (${ph(b.length)}) ORDER BY id`, b)) {
      const arr = existentes.get(l.urlKey) ?? []
      arr.push(l)
      existentes.set(l.urlKey, arr)
    }
  }
  // possíveis duplicatas contra o banco: chave "parecida" de todos os links (barato até dezenas de milhares)
  const parecidosBanco = new Map<string, LinhaExistente>()
  for (const l of all<LinhaExistente>(db, 'SELECT id, url, title, purpose, archivedAt, urlKey FROM links ORDER BY id')) {
    const k = chaveParecida(l.url)
    if (!parecidosBanco.has(k)) parecidosBanco.set(k, l)
  }
  const vistosExato = new Map<string, number>()
  const vistosParecido = new Map<string, number>()
  const itens: ItemPrevia[] = leitura.itens.map((it, i) => {
    const v = validarUrl(it.url)
    const base = {
      i,
      url: it.url,
      urlExibicao: v.ok ? redigir(v.original) : it.url.slice(0, 200),
      titulo: it.titulo,
      grupo: it.grupo,
      tags: it.tags,
      adicionadoEm: it.adicionadoEm,
      temClassificacao: !!it.json && !!(it.json.finalidade || it.json.categoria || it.json.tags?.length || it.json.nota)
    }
    let item: Omit<ItemPrevia, 'acaoPadrao'>
    if (!v.ok) item = { ...base, status: 'invalido', motivo: v.motivo }
    else {
      const k = chaves[i]!
      const kp = chaveParecida(v.original)
      const ex = existentes.get(k)
      if (vistosExato.has(k)) item = { ...base, status: 'duplicado_lote', duplicadoDe: vistosExato.get(k) }
      else if (ex?.length) {
        const e = ex[0]
        item = {
          ...base,
          status: 'existente',
          existente: { id: e.id, title: e.title, purpose: ehFinalidade(e.purpose) ? e.purpose : 'inbox', arquivado: !!e.archivedAt, tituloProvisorio: e.title === tituloProvisorio(e.url) }
        }
      } else if (parecidosBanco.has(kp)) {
        const e = parecidosBanco.get(kp)!
        item = { ...base, status: 'parecido', parecido: { linkId: e.id, titulo: e.title, diferencas: diferencasEntre(e.url, v.original) } }
      } else if (vistosParecido.has(kp)) {
        const j = vistosParecido.get(kp)!
        item = { ...base, status: 'parecido', parecido: { i: j, titulo: leitura.itens[j].titulo ?? leitura.itens[j].url, diferencas: diferencasEntre(leitura.itens[j].url, v.original) } }
      } else item = { ...base, status: 'novo' }
      if (!vistosExato.has(k)) vistosExato.set(k, i)
      if (!vistosParecido.has(kp)) vistosParecido.set(kp, i)
    }
    return { ...item, acaoPadrao: ACAO_PADRAO[item.status] }
  })
  const estado = JSON.stringify(distintas.sort().map((k) => [k, (existentes.get(k) ?? []).map((e) => e.id)]))
  return { itens, estado: hash(estado) }
}

const hash = (s: string): string => crypto.createHash('sha256').update(s).digest('hex').slice(0, 32)

function montarPrevia(db: Conexao, leitura: ResultadoLeitura, hashConteudo: string, id: string = crypto.randomUUID()): PreviaInterna {
  const { itens, estado } = classificar(db, leitura)
  const contagens = { novo: 0, parecido: 0, existente: 0, duplicado_lote: 0, invalido: 0 } as Record<StatusPrevia, number>
  for (const it of itens) contagens[it.status]++
  let restauracao: PreviaImportacao['restauracao']
  if (leitura.formato === 'json') {
    const cats = new Set(all<{ nameKey: string }>(db, 'SELECT nameKey FROM link_categories').map((c) => c.nameKey))
    const tags = new Set(all<{ nameKey: string }>(db, 'SELECT nameKey FROM link_tags').map((t) => t.nameKey))
    const catsUsadas = [...new Set(leitura.itens.map((it) => it.json?.categoria).filter((c): c is string => !!c))]
    const tagsUsadas = [...new Set(leitura.itens.flatMap((it) => it.json?.tags ?? []))]
    restauracao = { categoriasNovas: catsUsadas.filter((c) => !cats.has(nomeKey(c))), tagsNovas: tagsUsadas.filter((t) => !tags.has(nomeKey(t))) }
  }
  const previa: PreviaImportacao = {
    id,
    formato: leitura.formato,
    criadaEm: agora(),
    itens,
    erros: leitura.erros,
    grupos: leitura.grupos,
    truncado: leitura.truncado,
    contagens,
    restauracao
  }
  return { previa, leitura, estado, hash: hashConteudo, em: Date.now() }
}

/** Prévia a partir de texto (colar/OneTab/HTML/JSON). Não grava nada. */
export async function previaDeTexto(texto: string, formato?: FormatoImportacao): Promise<PreviaImportacao> {
  if (typeof texto !== 'string') throw new Error(tt('links.erro.dadosInvalidos'))
  const leitura = lerImportacao(texto, formato)
  const db = await conexao()
  const p = montarPrevia(db, leitura, hash(texto))
  limparExpiradas()
  previas.set(p.previa.id, p)
  return p.previa
}

/** Prévia a partir de itens estruturados (captura do Safari). Não grava nada. */
export async function previaDeItens(itens: Array<{ url: string; titulo?: string | null; grupo?: string | null }>, formato: 'safari'): Promise<PreviaImportacao> {
  if (!Array.isArray(itens) || itens.length > LIMITES.lote) throw new Error(tt('links.erro.dadosInvalidos'))
  const brutos: ItemBruto[] = itens.map((it, ordem) => ({
    ordem,
    url: typeof it?.url === 'string' ? it.url.slice(0, 8192) : '',
    titulo: typeof it?.titulo === 'string' ? it.titulo.slice(0, LIMITES.titulo) : null,
    grupo: typeof it?.grupo === 'string' ? it.grupo.slice(0, 200) : null,
    adicionadoEm: null,
    tags: [],
    descricao: null
  }))
  const leitura: ResultadoLeitura = { formato: formato as unknown as FormatoImportacao, itens: brutos, erros: [], grupos: [], truncado: false }
  const cont = new Map<string, number>()
  for (const b of brutos) if (b.grupo) cont.set(b.grupo, (cont.get(b.grupo) ?? 0) + 1)
  leitura.grupos = [...cont].map(([nome, quantidade]) => ({ nome, quantidade }))
  const db = await conexao()
  const p = montarPrevia(db, leitura, hash(JSON.stringify(brutos.map((b) => [b.url, b.titulo, b.grupo]))))
  p.previa.formato = formato
  limparExpiradas()
  previas.set(p.previa.id, p)
  return p.previa
}

/** Corrige a URL de um item da prévia e reclassifica a prévia inteira (a correção pode criar/desfazer duplicatas). */
export async function corrigirItem(previaId: string, i: number, url: string): Promise<PreviaImportacao> {
  const p = previas.get(previaId)
  if (!p) throw new Error(tt('links.erro.previaExpirou'))
  const it = p.leitura.itens[i]
  if (!it || typeof url !== 'string') throw new Error(tt('links.erro.dadosInvalidos'))
  it.url = url.trim().slice(0, 8192)
  const db = await conexao()
  const nova = montarPrevia(db, p.leitura, p.hash, previaId)
  nova.previa.formato = p.previa.formato
  previas.set(previaId, nova)
  return nova.previa
}

export function descartarPrevia(previaId: string): void {
  previas.delete(previaId)
}

function podarBackups(): void {
  try {
    const dir = path.dirname(dbFilePath())
    const meus = fs
      .readdirSync(dir)
      .filter((f) => f.startsWith(`${PREFIXO_BACKUP}-`) && f.endsWith('.db'))
      .sort()
    for (const f of meus.slice(0, Math.max(0, meus.length - BACKUPS_MANTIDOS))) fs.rmSync(path.join(dir, f), { force: true })
  } catch {
    /* poda é melhor esforço; o backup novo já existe */
  }
}

function resultadoGravado(db: Conexao, reqId: string): ResultadoImportacao | null {
  const r = one<{ id: number; criados: number; reutilizados: number; ignorados: number; invalidos: number; resultado: string }>(
    db,
    'SELECT id, criados, reutilizados, ignorados, invalidos, resultado FROM link_imports WHERE reqId = ?',
    [reqId]
  )
  if (!r) return null
  const porItem = (JSON.parse(r.resultado) as Array<[number, ResultadoItemImportacao, number | null]>).map(([i, resultado, linkId]) => ({ i, resultado, linkId }))
  return {
    importId: r.id,
    repetida: true,
    criados: r.criados,
    reutilizados: r.reutilizados,
    completados: porItem.filter((p) => p.resultado === 'completado').length,
    ignorados: r.ignorados,
    invalidos: r.invalidos,
    porItem
  }
}

/**
 * Confirma a importação. Transação única + persistirAgora(): sucesso só depois de gravado no arquivo. Mesmo `reqId` →
 * mesmo resultado (sem criar nada). Banco diferente da prévia → `{ previaMudou, previa }` e nada gravado.
 */
export async function aplicar(previaId: string, d: DecisoesImportacao): Promise<ResultadoImportacao | PreviaMudou> {
  if (!d || typeof d.reqId !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(d.reqId)) throw new Error(tt('links.erro.dadosInvalidos'))
  if (!ehFinalidade(d.destino)) throw new Error(tt('links.erro.finalidadeInvalida'))
  const db = await conexao()

  // 1) reenvio técnico: já aplicado com este reqId → mesmo resultado (garante que está no arquivo)
  const repetida = resultadoGravado(db, d.reqId)
  if (repetida) {
    persistirAgora()
    return repetida
  }

  const p = previas.get(previaId)
  if (!p) throw new Error(tt('links.erro.previaExpirou'))

  // 2) revalidação contra mudanças concorrentes
  const agoraPrevia = montarPrevia(db, p.leitura, p.hash, previaId)
  agoraPrevia.previa.formato = p.previa.formato
  if (agoraPrevia.estado !== p.estado) {
    previas.set(previaId, agoraPrevia)
    return { previaMudou: true, previa: agoraPrevia.previa }
  }

  const acoes = new Map<number, { acao?: AcaoImportacao; titulo?: string | null }>()
  for (const x of d.itens ?? []) if (Number.isInteger(x?.i)) acoes.set(x.i, x)
  const itens = p.previa.itens
  const vaiCriar = itens.filter((it) => {
    const a = acoes.get(it.i)?.acao ?? it.acaoPadrao
    return (a === 'importar' && it.status !== 'invalido' && it.status !== 'existente') || (a === 'manter_ambos' && it.status !== 'invalido')
  }).length
  if (vaiCriar > LIMITES.lote * 4) throw new Error(tt('links.erro.loteGrande', { max: LIMITES.lote * 4 }))
  if (vaiCriar > LIMIAR_BACKUP) {
    backupDbFile(PREFIXO_BACKUP)
    podarBackups()
  }

  const t = agora()
  const formato = p.previa.formato
  const origem = (['colar', 'onetab', 'html', 'json', 'safari'] as const).includes(formato as never) ? formato : 'colar'
  const resultado = await (async () => {
    db.run('BEGIN')
    try {
      const categoriaLote = validarCategoria(db, d.categoriaId ?? null)
      const tagsLote = [...new Set((d.tags ?? []).map((n) => garantirTag(db, String(n))))]
      const gruposTag = new Map<string, number>()
      for (const g of d.gruposComoTag ?? []) {
        if (typeof g !== 'string' || !g.trim()) continue
        gruposTag.set(g, garantirTag(db, g.split(' / ').pop()!.slice(0, LIMITES.nomeTag)))
      }
      const categoriasJson = new Map<string, number>()
      const porItem: ResultadoImportacao['porItem'] = []
      let criados = 0
      let reutilizados = 0
      let completados = 0
      let ignorados = 0
      let invalidos = 0
      exec(db, 'INSERT INTO link_imports (reqId, formato, contentHash, createdAt, total, criados, reutilizados, ignorados, invalidos, resultado) VALUES (?, ?, ?, ?, ?, 0, 0, 0, 0, ?)', [
        d.reqId, formato, p.hash, t, itens.length, '[]'
      ])
      const importId = lastId(db)
      const criadosIds: number[] = []
      for (const it of itens) {
        const escolha = acoes.get(it.i)
        const acao = escolha?.acao ?? it.acaoPadrao
        const bruto = p.leitura.itens[it.i]
        if (it.status === 'invalido') {
          invalidos++
          porItem.push({ i: it.i, resultado: 'invalido', linkId: null })
          continue
        }
        if (acao === 'ignorar') {
          ignorados++
          porItem.push({ i: it.i, resultado: 'ignorado', linkId: null })
          continue
        }
        if (it.status === 'existente' && (acao === 'usar_existente' || acao === 'completar_existente' || acao === 'importar')) {
          const ex = it.existente!
          if (acao === 'completar_existente' && ex.tituloProvisorio && bruto.titulo) {
            exec(db, 'UPDATE links SET title = ?, updatedAt = ? WHERE id = ? AND title = ?', [bruto.titulo, t, ex.id, ex.title])
            const l = one<{ title: string; url: string; description: string | null; note: string | null; reason: string | null }>(db, 'SELECT title, url, description, note, reason FROM links WHERE id = ?', [ex.id])!
            exec(db, 'UPDATE links SET searchText = ? WHERE id = ?', [textoDeBusca({ title: l.title, url: l.url, description: l.description, note: l.note, reason: l.reason }), ex.id])
            completados++
            porItem.push({ i: it.i, resultado: 'completado', linkId: ex.id })
          } else {
            reutilizados++
            porItem.push({ i: it.i, resultado: 'reutilizado', linkId: ex.id })
          }
          continue
        }
        // criar (novo, parecido, duplicado escolhido, ou "manter ambos" de um existente)
        const url = validarUrl(bruto.url)
        if (!url.ok) {
          invalidos++
          porItem.push({ i: it.i, resultado: 'invalido', linkId: null })
          continue
        }
        const titulo = (escolha && 'titulo' in escolha ? (escolha.titulo ?? '').trim() : bruto.titulo ?? '').slice(0, LIMITES.titulo) || tituloProvisorio(url.original)
        const j = d.restaurarJson && bruto.json ? bruto.json : null
        let purpose: Finalidade = d.destino
        let categoryId: number | null = categoriaLote
        let extra = { note: null as string | null, description: bruto.descricao, reason: null as string | null, checked: 0, pinned: 0, archivedAt: null as string | null, createdAt: t, updatedAt: t, lastOpenedAt: null as string | null, openCount: 0 }
        if (j) {
          if (ehFinalidade(j.finalidade)) purpose = j.finalidade
          if (j.categoria) {
            const key = nomeKey(j.categoria)
            if (!categoriasJson.has(key)) {
              const ex = one<{ id: number }>(db, 'SELECT id FROM link_categories WHERE nameKey = ?', [key])
              if (ex) categoriasJson.set(key, ex.id)
              else {
                const ordem = Number(one<{ m: number }>(db, 'SELECT coalesce(max(sortOrder), 0) AS m FROM link_categories')?.m ?? 0) + 1
                exec(db, 'INSERT INTO link_categories (name, nameKey, sortOrder, createdAt) VALUES (?, ?, ?, ?)', [j.categoria, key, ordem, t])
                categoriasJson.set(key, lastId(db))
              }
            }
            categoryId = categoriasJson.get(key)!
          }
          extra = {
            note: j.nota ?? null,
            description: j.descricao ?? bruto.descricao,
            reason: j.motivo ?? null,
            checked: j.marcado ? 1 : 0,
            pinned: j.fixado ? 1 : 0,
            archivedAt: j.arquivadoEm ?? null,
            createdAt: j.criadoEm ?? t,
            updatedAt: j.atualizadoEm ?? j.criadoEm ?? t,
            lastOpenedAt: j.ultimoAcesso ?? null,
            openCount: j.aberturas ?? 0
          }
        }
        const fonte = j?.origem && ['manual', 'legado', 'colar', 'onetab', 'html', 'json', 'safari'].includes(j.origem) ? j.origem : origem
        exec(
          db,
          `INSERT INTO links (title, url, checked, tags, createdAt, purpose, archivedAt, urlKey, domain, description, note, reason, categoryId, pinned,
            openCount, lastOpenedAt, updatedAt, source, isInternal, searchText, importId, originGroup)
           VALUES (?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            titulo, url.original, extra.checked, extra.createdAt, purpose, extra.archivedAt, urlKey(url.original), dominio(url.original), extra.description,
            extra.note, extra.reason, categoryId, extra.pinned, extra.openCount, extra.lastOpenedAt, extra.updatedAt, fonte,
            classificarRisco(url.original).interno ? 1 : 0,
            textoDeBusca({ title: titulo, url: url.original, description: extra.description, note: extra.note, reason: extra.reason }),
            importId, bruto.grupo
          ]
        )
        const linkId = lastId(db)
        const tagIds = new Set(tagsLote)
        if (bruto.grupo && gruposTag.has(bruto.grupo)) tagIds.add(gruposTag.get(bruto.grupo)!)
        if (d.tagsDaFonte || j) for (const n of j?.tags ?? bruto.tags) tagIds.add(garantirTag(db, n))
        for (const tg of tagIds) exec(db, 'INSERT OR IGNORE INTO link_tag_map (linkId, tagId) VALUES (?, ?)', [linkId, tg])
        if (j?.projetos?.length) {
          for (const pr of j.projetos) if (one(db, 'SELECT 1 AS x FROM projects WHERE id = ? AND name = ?', [pr.id, pr.nome])) exec(db, 'INSERT OR IGNORE INTO link_projects (linkId, projectId, createdAt) VALUES (?, ?, ?)', [linkId, pr.id, t])
        }
        if (j) restaurarCamposL4(db, linkId, j)
        if (tagIds.size) criadosIds.push(linkId)
        criados++
        porItem.push({ i: it.i, resultado: 'criado', linkId })
      }
      espelharTags(db, criadosIds)
      if (d.restaurarJson && p.leitura.json) restaurarExtras(db, p.leitura, porItem, t)
      exec(db, 'UPDATE link_imports SET criados = ?, reutilizados = ?, ignorados = ?, invalidos = ?, resultado = ? WHERE id = ?', [
        criados, reutilizados + completados, ignorados, invalidos, JSON.stringify(porItem.map((x) => [x.i, x.resultado, x.linkId])), importId
      ])
      db.run('COMMIT')
      return { importId, repetida: false, criados, reutilizados, completados, ignorados, invalidos, porItem } satisfies ResultadoImportacao
    } catch (e) {
      try {
        db.run('ROLLBACK')
      } catch {
        /* nada a desfazer */
      }
      throw e
    }
  })()
  persistirAgora() // depois do COMMIT: só agora o resultado é definitivo (falha aqui chega ao cliente como erro)
  previas.delete(previaId)
  broadcast('links:changed', {})
  return resultado
}

/** Só para testes. */
export function _previasEmMemoria(): number {
  return previas.size
}

/** L4: recorrência, consumo e fila de um item do JSON próprio (valores inválidos são ignorados). */
function restaurarCamposL4(db: Conexao, linkId: number, j: NonNullable<ItemBruto['json']>): void {
  const regra = j.recorrencia ? validarRegra(j.recorrencia) : null
  const intencao = (INTENCOES as readonly string[]).includes(j.intencao ?? '') ? j.intencao : null
  const estado = (ESTADOS_CONSUMO as readonly string[]).includes(j.estadoConsumo ?? '') ? j.estadoConsumo : null
  exec(db, 'UPDATE links SET recurrence = ?, recurLastDoneOn = ?, recurLastOutcome = ?, consumeIntent = ?, consumeState = ?, consumedAt = ?, queuePosition = ?, queuedAt = ? WHERE id = ?', [
    regra ? JSON.stringify(regra) : null,
    regra && ehData(j.recorrenciaUltima) ? j.recorrenciaUltima : null,
    regra && (j.recorrenciaResultado === 'done' || j.recorrenciaResultado === 'skipped') ? j.recorrenciaResultado : null,
    intencao ?? null,
    estado ?? null,
    estado === 'done' ? (j.consumidoEm ?? null) : null,
    typeof j.posicaoFila === 'number' ? j.posicaoFila : null,
    typeof j.posicaoFila === 'number' ? (j.naFilaDesde ?? null) : null,
    linkId
  ])
  if (j.enriquecimento?.resumo) {
    const e = j.enriquecimento
    exec(db, 'INSERT OR REPLACE INTO link_enrichment (linkId, summary, keyPoints, keywords, searchText, generatedAt, meta) VALUES (?, ?, ?, ?, ?, ?, ?)', [
      linkId, e.resumo, JSON.stringify(e.conceitos ?? []), JSON.stringify(e.palavrasChave ?? []),
      normalizarTexto([e.resumo, ...(e.conceitos ?? []), ...(e.palavrasChave ?? [])].join(' ')), e.geradoEm ?? new Date().toISOString(), JSON.stringify({ base: 'importado' })
    ])
  }
  // L8: tópicos de Estudos por nome (só os que existem neste banco)
  for (const nome of j.estudos ?? []) {
    const t = one<{ id: number }>(db, 'SELECT id FROM study_topics WHERE lower(name) = lower(?)', [nome])
    if (t) exec(db, 'INSERT OR IGNORE INTO link_study (linkId, topicId, createdAt) VALUES (?, ?, ?)', [linkId, t.id, new Date().toISOString()])
  }
}

/**
 * L5: coleções (membros por URL: links desta importação ou já existentes), sessões (snapshots, não criam links) e
 * filtros salvos (ids remapeados pelos nomes). Coleção/filtro com o mesmo nome já existente é reaproveitado;
 * sessão igual (nome + data de captura) não é duplicada.
 */
function restaurarExtras(db: Conexao, leitura: ResultadoLeitura, porItem: ResultadoImportacao['porItem'], t: string): void {
  const json = leitura.json!
  const porChave = new Map<string, number>()
  for (const r of porItem) if (r.linkId) porChave.set(urlKey(leitura.itens[r.i].url), r.linkId)
  const linkDe = (url: string): number | null => {
    const k = urlKey(url)
    return porChave.get(k) ?? one<{ id: number }>(db, 'SELECT id FROM links WHERE urlKey = ? ORDER BY id LIMIT 1', [k])?.id ?? null
  }
  const colecaoPorNome = new Map<string, number>()
  for (const c of json.colecoes ?? []) {
    let cid = one<{ id: number }>(db, 'SELECT id FROM link_collections WHERE lower(name) = lower(?)', [c.nome])?.id
    if (!cid) {
      exec(db, 'INSERT INTO link_collections (name, description, icon, color, favorite, sortOrder, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)', [
        c.nome, c.descricao ?? null, c.icone ?? null, c.cor ?? '#6366f1', c.favorita ? 1 : 0, c.ordem ?? 0, t
      ])
      cid = lastId(db)
    }
    colecaoPorNome.set(c.nome.toLowerCase(), cid)
    let pos = Number(one<{ m: number | null }>(db, 'SELECT max(position) AS m FROM link_collection_items WHERE collectionId = ?', [cid])?.m ?? 0)
    for (const url of c.links) {
      const lid = linkDe(url)
      if (lid) exec(db, 'INSERT OR IGNORE INTO link_collection_items (collectionId, linkId, position) VALUES (?, ?, ?)', [cid, lid, ++pos])
    }
  }
  for (const s of json.sessoes ?? []) {
    const capturada = s.capturadaEm && !Number.isNaN(Date.parse(s.capturadaEm)) ? s.capturadaEm : t
    if (one(db, 'SELECT id FROM link_sessions WHERE name = ? AND capturedAt = ?', [s.nome, capturada])) continue
    const itens = s.itens.filter((i) => validarUrl(i.url).ok)
    if (!itens.length) continue
    exec(db, 'INSERT INTO link_sessions (name, note, source, capturedAt, archivedAt, createdAt) VALUES (?, ?, ?, ?, ?, ?)', [
      s.nome, s.nota ?? null, ['selecao', 'safari', 'importacao'].includes(s.origem ?? '') ? s.origem! : 'importacao', capturada, s.arquivadaEm ?? null, t
    ])
    const sid = lastId(db)
    itens.forEach((i, k) => exec(db, 'INSERT INTO link_session_items (sessionId, position, windowIndex, url, title, linkId) VALUES (?, ?, ?, ?, ?, NULL)', [sid, k + 1, i.janela ?? 0, i.url, i.titulo ?? null]))
  }
  for (const f of json.filtrosSalvos ?? []) {
    if (one(db, 'SELECT id FROM link_saved_filters WHERE lower(name) = lower(?)', [f.nome])) continue
    const q: Record<string, unknown> = { ...f.consulta }
    delete q.projetoId // projetos não fazem parte do arquivo
    delete q.importId
    if ('categoriaId' in q && q.categoriaId !== 'nenhuma') {
      const id = f.refs?.categoria ? one<{ id: number }>(db, 'SELECT id FROM link_categories WHERE nameKey = ?', [nomeKey(f.refs.categoria)])?.id : undefined
      if (id) q.categoriaId = id
      else delete q.categoriaId
    }
    if ('tagIds' in q) {
      const ids = (f.refs?.tags ?? []).map((n) => one<{ id: number }>(db, 'SELECT id FROM link_tags WHERE nameKey = ?', [nomeKey(n)])?.id).filter((x): x is number => !!x)
      if (ids.length) q.tagIds = ids
      else delete q.tagIds
    }
    if ('colecaoId' in q) {
      const id = f.refs?.colecao ? (colecaoPorNome.get(f.refs.colecao.toLowerCase()) ?? one<{ id: number }>(db, 'SELECT id FROM link_collections WHERE lower(name) = lower(?)', [f.refs.colecao])?.id) : undefined
      if (id) q.colecaoId = id
      else delete q.colecaoId
    }
    exec(db, 'INSERT INTO link_saved_filters (name, query, pinned, sortOrder, createdAt) VALUES (?, ?, ?, ?, ?)', [f.nome, JSON.stringify(q), f.fixado ? 1 : 0, f.ordem ?? 0, t])
  }
}
