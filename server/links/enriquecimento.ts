/**
 * L7 — enriquecimento e relacionados. TODA IA aqui é por pedido explícito (botão + confirmação do escopo).
 *
 * Resumo: busca AGORA o texto público da página (`buscarTextoPublico`, mesmas proteções do fetchSeguro, sem cookies
 * nem credenciais: não passa de login/paywall), manda à IA pelo gateway sem ferramentas e sem sessão salva, e grava
 * SÓ resumo, conceitos, palavras-chave, data e metadados técnicos. O texto é descartado. Sem texto suficiente →
 * "inacessível" (nada é inventado nem gravado). Vídeos: só se a página pública trouxer texto suficiente; transcrições
 * não são baixadas.
 *
 * Relacionados: regras determinísticas (tags, categoria, domínio, palavras do título/resumo). A análise por IA é
 * outra ação explícita e não grava nada.
 */
import { executarChamada, resolverExecucao } from '../ia/gateway'
import { tt } from '../i18n'
import { normalizarTexto } from '../../shared/links/url'
import type { LinkV2, Relacionado, ResumoLink } from '../../shared/links/tipos'
import { buscarTextoPublico } from './fetchSeguro'
import { iniciarJobPorLink, type ResultadoPasso } from './ia'
import { agora, all, exec, idValido, ler, obterVarios, tx } from './repo'

let buscarTexto = buscarTextoPublico
/** Só para testes (sem rede). */
export function definirBuscadorDeTexto(fn: typeof buscarTextoPublico | null): void {
  buscarTexto = fn ?? buscarTextoPublico
}

const MAX_TEXTO = 15_000
const MIN_TEXTO = 400
const TIMEOUT_MS = 180_000
const OPCOES_IA = { ferramentas: 'nenhuma' as const, claudeArgs: ['--no-session-persistence'] }

export function interpretarJson(texto: string): Record<string, unknown> | null {
  try {
    const limpo = texto.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '')
    return JSON.parse(limpo.slice(limpo.indexOf('{'), limpo.lastIndexOf('}') + 1)) as Record<string, unknown>
  } catch {
    return null
  }
}
const lista = (v: unknown, n: number, max: number): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && !!x.trim()).map((x) => x.trim().replace(/\s+/g, ' ').slice(0, max)))].slice(0, n) : []

/** Valida a resposta da IA: só os campos esperados, com limites. `null` = não suficiente/ inválida. */
export function interpretarResumo(texto: string): Omit<ResumoLink, 'generatedAt'> | null {
  const d = interpretarJson(texto)
  if (!d || d.suficiente !== true || typeof d.resumo !== 'string' || !d.resumo.trim()) return null
  return { summary: d.resumo.trim().replace(/\s+/g, ' ').slice(0, 600), keyPoints: lista(d.conceitos, 6, 80), keywords: lista(d.palavrasChave, 10, 40) }
}

export async function estimarEnriquecimento(ids: number[]): Promise<{ quantidade: number; internos: number; motor: string; modelo: string | null; effort: string | null }> {
  const links = await obterVarios(ids.slice(0, 500))
  const ex = await resolverExecucao('links.enriquecer')
  return { quantidade: links.length, internos: links.filter((l) => l.interno).length, motor: ex.motor, modelo: ex.modelo, effort: ex.effort }
}

async function enriquecerUm(id: number, registrar: (matar: () => void) => void): Promise<ResultadoPasso> {
  const [l] = await obterVarios([id])
  if (!l || l.interno || !l.abrir) return 'inacessivel'
  let texto: string
  let titulo: string | null
  try {
    const r = await buscarTexto(l.url)
    texto = r.texto
    titulo = r.titulo
  } catch {
    return 'inacessivel'
  }
  if (texto.length < MIN_TEXTO) return 'inacessivel'
  const resposta = await executarChamada(
    'links.enriquecer',
    { titulo: (titulo ?? l.title).slice(0, 300), dominio: l.domain ?? '', conteudo: texto.slice(0, MAX_TEXTO) },
    { ...OPCOES_IA, timeoutMs: TIMEOUT_MS, registerChild: registrar }
  )
  const resumo = interpretarResumo(resposta)
  if (!resumo) return 'inacessivel'
  const ex = await resolverExecucao('links.enriquecer')
  await tx((db) => {
    exec(
      db,
      `INSERT INTO link_enrichment (linkId, summary, keyPoints, keywords, searchText, generatedAt, meta) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(linkId) DO UPDATE SET summary = excluded.summary, keyPoints = excluded.keyPoints, keywords = excluded.keywords,
         searchText = excluded.searchText, generatedAt = excluded.generatedAt, meta = excluded.meta`,
      [
        id, resumo.summary, JSON.stringify(resumo.keyPoints), JSON.stringify(resumo.keywords),
        normalizarTexto([resumo.summary, ...resumo.keyPoints, ...resumo.keywords].join(' ')), agora(),
        // metadados técnicos: motor/modelo, base e tamanho do texto usado (nunca o texto)
        JSON.stringify({ motor: ex.motor, modelo: ex.modelo, base: 'pagina_publica', caracteres: Math.min(texto.length, MAX_TEXTO) })
      ]
    )
  })
  return 'ok'
}

/** Gera ou atualiza resumos dos links escolhidos (um por vez). Escopo fixo no clique. */
export function enriquecer(ids: number[]): ReturnType<typeof iniciarJobPorLink> {
  return iniciarJobPorLink('enriquecer', ids, enriquecerUm)
}

export async function removerResumo(id: unknown): Promise<void> {
  const lid = idValido(id)
  await tx((db) => exec(db, 'DELETE FROM link_enrichment WHERE linkId = ?', [lid]))
}

// ── relacionados ─────────────────────────────────────────────────────────────

const PARADAS = new Set('para com uma uns umas como mais sobre entre pelo pela pelos pelas onde quando that this with from your what have will into about guide como fazer'.split(' '))
export const palavras = (s: string): Set<string> => new Set(normalizarTexto(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !PARADAS.has(w)))

/**
 * Relacionados por regras: tags em comum (3 cada), mesma categoria (2), mesmo domínio (1), palavras em comum no
 * título/resumo/palavras-chave (1 cada, até 4). Arquivados ficam de fora. Ordena por pontos.
 */
export async function relacionados(id: unknown, limite = 10): Promise<Relacionado[]> {
  const lid = idValido(id)
  const [alvo] = await obterVarios([lid])
  if (!alvo) throw new Error(tt('links.erro.naoEncontrado'))
  const tagIds = alvo.tags.map((t) => t.id)
  const candidatos = await ler((db) => {
    const ids = new Set<number>()
    if (tagIds.length) for (const r of all<{ linkId: number }>(db, `SELECT DISTINCT linkId FROM link_tag_map WHERE tagId IN (${tagIds.map(() => '?').join(',')})`, tagIds)) ids.add(r.linkId)
    if (alvo.categoryId) for (const r of all<{ id: number }>(db, 'SELECT id FROM links WHERE categoryId = ? LIMIT 500', [alvo.categoryId])) ids.add(r.id)
    if (alvo.domain) for (const r of all<{ id: number }>(db, 'SELECT id FROM links WHERE domain = ? LIMIT 200', [alvo.domain])) ids.add(r.id)
    for (const w of [...palavras(`${alvo.title} ${alvo.resumo?.keywords.join(' ') ?? ''}`)].slice(0, 8)) {
      for (const r of all<{ id: number }>(db, "SELECT id FROM links WHERE searchText LIKE ? LIMIT 100", [`%${w}%`])) ids.add(r.id)
      for (const r of all<{ linkId: number }>(db, "SELECT linkId FROM link_enrichment WHERE searchText LIKE ? LIMIT 100", [`%${w}%`])) ids.add(r.linkId)
    }
    ids.delete(lid)
    return [...ids].slice(0, 2000)
  })
  const links = candidatos.length ? await obterVarios(candidatos) : []
  const pAlvo = palavras(`${alvo.title} ${alvo.resumo?.summary ?? ''} ${alvo.resumo?.keywords.join(' ') ?? ''}`)
  const out: Relacionado[] = []
  for (const l of links) {
    if (l.archivedAt) continue
    const motivos: string[] = []
    let pontos = 0
    const comuns = l.tags.filter((t) => tagIds.includes(t.id)).map((t) => t.name)
    if (comuns.length) {
      pontos += 3 * comuns.length
      motivos.push(`tags: ${comuns.join(', ')}`)
    }
    if (alvo.categoryId && l.categoryId === alvo.categoryId) {
      pontos += 2
      motivos.push('categoria')
    }
    if (alvo.domain && l.domain === alvo.domain) {
      pontos += 1
      motivos.push(`domínio: ${l.domain}`)
    }
    const pl = palavras(`${l.title} ${l.resumo?.summary ?? ''} ${l.resumo?.keywords.join(' ') ?? ''}`)
    const iguais = [...pAlvo].filter((w) => pl.has(w)).slice(0, 4)
    if (iguais.length) {
      pontos += iguais.length
      motivos.push(`palavras: ${iguais.join(', ')}`)
    }
    if (pontos > 0) out.push({ link: l, motivos, pontos })
  }
  return out.sort((a, b) => b.pontos - a.pontos || a.link.title.localeCompare(b.link.title)).slice(0, limite)
}

/**
 * Análise por IA (pedido explícito): manda o link e até 30 candidatos pré-selecionados pelas regras (título,
 * domínio, resumo curto — nada de notas ou dados de outros módulos). Nada é gravado.
 */
export async function relacionarComIa(id: unknown): Promise<Relacionado[]> {
  const lid = idValido(id)
  const [alvo] = await obterVarios([lid])
  if (!alvo) throw new Error(tt('links.erro.naoEncontrado'))
  const base = await relacionados(lid, 30)
  if (!base.length) return []
  const c = (l: LinkV2): { id: number; titulo: string; dominio: string | null; resumo: string | null } => ({
    id: l.id,
    titulo: l.title.slice(0, 200),
    dominio: l.interno ? null : l.domain,
    resumo: l.resumo?.summary.slice(0, 300) ?? null
  })
  const resposta = await executarChamada('links.relacionar', { alvo: c(alvo), candidatos: base.map((b) => c(b.link)) }, { ...OPCOES_IA, timeoutMs: TIMEOUT_MS })
  const d = interpretarJson(resposta)
  const porId = new Map(base.map((b) => [b.link.id, b]))
  const escolhidos = Array.isArray(d?.relacionados) ? (d!.relacionados as Array<{ id?: unknown; motivo?: unknown }>) : []
  const out: Relacionado[] = []
  for (const r of escolhidos.slice(0, 8)) {
    const b = porId.get(Number(r?.id))
    if (!b || out.some((x) => x.link.id === b.link.id)) continue
    out.push({ link: b.link, motivos: [typeof r.motivo === 'string' ? r.motivo.slice(0, 120) : 'IA'], pontos: b.pontos })
  }
  return out
}

