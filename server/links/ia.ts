/**
 * Links V2 — classificação por IA, EXCLUSIVAMENTE manual (LK-307, ADR-L09).
 *
 * - Só começa por pedido explícito com a lista de ids fixada no clique (o escopo nunca cresce).
 * - Pelo gateway (`executarChamada('links.classificar')`), sem ferramentas e, no Claude Code, sem sessão salva
 *   (`--no-session-persistence`); nada de `ai:start` (que grava prompt e resposta em prompt_executions).
 * - Lotes de 20 em sequência; progresso por SSE (`links:ia`, só contagens); cancelar mata o processo atual e não
 *   inicia outro lote. Sem nova tentativa automática, sem troca silenciosa de motor/modelo.
 * - Envia só título, domínio e URL redigida; links internos sem domínio nem URL. Nada de notas, grupos de origem,
 *   Memória Pessoal ou outros módulos.
 * - Resultado vira PROPOSTA (`link_ai_proposals`, só os valores sugeridos). O link só muda quando o usuário aprova;
 *   aprovar confere se o link mudou desde a sugestão. Categorias/tags novas só nascem na aprovação.
 * - Erros guardam só a lista de ids que falharam (nunca a mensagem do motor, que pode ecoar o prompt).
 */
import crypto from 'crypto'
import { broadcast } from '../events'
import { executarChamada, resolverExecucao } from '../ia/gateway'
import { tt } from '../i18n'
import type { ItemClassificar } from '../../shared/prompts/links/classificar'
import { ehFinalidade, type AprovacaoProposta, type CamposProposta, type EstimativaIa, type JobIa, type PropostaIa } from '../../shared/links/tipos'
import { nomeKey, redigir } from '../../shared/links/url'
import { agora, all, atualizar, criarCategoria, emBlocos, exec, listarCategorias, listarTags, obterVarios, ph, tx } from './repo'
import { conexao } from '../database/sql'

export const TAMANHO_LOTE = 20
export const MAX_ESCOPO = 500
const TIMEOUT_LOTE_MS = 180_000

interface JobInterno extends JobIa {
  cancelado: boolean
  matar?: () => void
}
const jobs = new Map<string, JobInterno>()

const publico = (j: JobInterno): JobIa => ({
  id: j.id,
  total: j.total,
  feitos: j.feitos,
  propostas: j.propostas,
  falhas: [...j.falhas],
  estado: j.estado,
  ...(j.tipo ? { tipo: j.tipo, inacessiveis: [...(j.inacessiveis ?? [])] } : {})
})
const avisar = (j: JobInterno): void => broadcast('links:ia', publico(j))

function validarEscopo(ids: unknown): number[] {
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX_ESCOPO || !ids.every((x) => Number.isSafeInteger(x) && x > 0)) throw new Error(tt('links.erro.loteGrande', { max: MAX_ESCOPO }))
  return [...new Set(ids as number[])]
}

/** O que exatamente vai para o modelo, por link. */
async function itensParaEnvio(ids: number[]): Promise<{ itens: ItemClassificar[]; base: Map<number, string>; internos: number }> {
  const links = await obterVarios(ids)
  let internos = 0
  const base = new Map<number, string>()
  const itens = links.map((l) => {
    base.set(l.id, l.updatedAt)
    if (l.interno) internos++
    return { id: l.id, titulo: l.title.slice(0, 300), dominio: l.interno ? null : l.domain, url: l.interno ? null : redigir(l.url).slice(0, 500) }
  })
  return { itens, base, internos }
}

async function contexto(): Promise<{ categorias: string[]; tags: string[] }> {
  const [cats, tags] = await Promise.all([listarCategorias(), listarTags()])
  return { categorias: cats.map((c) => c.name), tags: [...tags].sort((a, b) => b.count - a.count).slice(0, 300).map((t) => t.name) }
}

export async function estimar(ids: number[]): Promise<EstimativaIa> {
  const escopo = validarEscopo(ids)
  const { itens, internos } = await itensParaEnvio(escopo)
  const ex = await resolverExecucao('links.classificar')
  return {
    quantidade: itens.length,
    internos,
    motor: ex.motor,
    modelo: ex.modelo,
    effort: ex.effort,
    lotes: Math.ceil(itens.length / TAMANHO_LOTE),
    caracteres: JSON.stringify(itens).length,
    exemplo: itens.slice(0, 3)
  }
}

/** Extrai e VALIDA a resposta: só campos conhecidos, categorias/tags existentes, limites de tamanho. */
export function interpretarResposta(texto: string, ids: Set<number>, categorias: string[], tags: string[]): Map<number, CamposProposta> {
  const out = new Map<number, CamposProposta>()
  let dados: unknown
  try {
    const limpo = texto.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '')
    const ini = limpo.indexOf('{')
    const fim = limpo.lastIndexOf('}')
    dados = JSON.parse(limpo.slice(ini, fim + 1))
  } catch {
    return out
  }
  const itens = (dados as { itens?: unknown[] })?.itens
  if (!Array.isArray(itens)) return out
  const catPorKey = new Map(categorias.map((c) => [nomeKey(c), c]))
  const tagPorKey = new Map(tags.map((t) => [nomeKey(t), t]))
  const texto_ = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ').slice(0, max) : null)
  for (const bruto of itens) {
    const r = bruto as Record<string, unknown>
    const id = Number(r?.id)
    if (!ids.has(id) || out.has(id)) continue
    const categoriaKey = typeof r.categoria === 'string' ? nomeKey(r.categoria) : ''
    const campos: CamposProposta = {
      finalidade: ehFinalidade(r.finalidade) ? r.finalidade : undefined,
      categoria: catPorKey.get(categoriaKey) ?? null,
      categoriaNova: catPorKey.has(categoriaKey) ? null : texto_(r.categoriaNova, 60),
      tags: Array.isArray(r.tags) ? [...new Set(r.tags.map((t) => tagPorKey.get(nomeKey(String(t)))).filter((t): t is string => !!t))].slice(0, 10) : [],
      tagsNovas: Array.isArray(r.tagsNovas)
        ? r.tagsNovas
            .map((t) => ({ nome: texto_((t as { nome?: unknown })?.nome, 60), motivo: texto_((t as { motivo?: unknown })?.motivo, 200) ?? '' }))
            .filter((t): t is { nome: string; motivo: string } => !!t.nome && !tagPorKey.has(nomeKey(t.nome)))
            .slice(0, 2)
        : [],
      titulo: texto_(r.titulo, 300),
      descricao: texto_(r.descricao, 300),
      confianca: r.confianca === 'alta' || r.confianca === 'media' || r.confianca === 'baixa' ? r.confianca : 'baixa',
      base: 'url_titulo'
    }
    out.set(id, campos)
  }
  return out
}

/** Inicia a classificação do escopo fixado agora. Devolve o job; o trabalho segue em segundo plano. */
export async function iniciar(ids: number[]): Promise<JobIa> {
  const escopo = validarEscopo(ids)
  const job: JobInterno = { id: crypto.randomUUID(), total: escopo.length, feitos: 0, propostas: 0, falhas: [], estado: 'rodando', cancelado: false }
  jobs.set(job.id, job)
  void executar(job, escopo)
  return publico(job)
}

async function executar(job: JobInterno, escopo: number[]): Promise<void> {
  try {
    for (const lote of emBlocos(escopo, TAMANHO_LOTE)) {
      if (job.cancelado) break
      const { itens, base } = await itensParaEnvio(lote)
      const ctx = await contexto()
      let resposta = ''
      try {
        resposta = await executarChamada(
          'links.classificar',
          { itens, ...ctx },
          { ferramentas: 'nenhuma', claudeArgs: ['--no-session-persistence'], timeoutMs: TIMEOUT_LOTE_MS, registerChild: (matar) => (job.matar = matar) }
        )
      } catch {
        if (job.cancelado) break
        job.falhas.push(...lote) // sem nova tentativa automática; a mensagem do motor não é guardada
        job.feitos += lote.length
        avisar(job)
        continue
      } finally {
        job.matar = undefined
      }
      if (job.cancelado) break
      const propostas = interpretarResposta(resposta, new Set(itens.map((i) => i.id)), ctx.categorias, ctx.tags)
      await tx((db) => {
        const t = agora()
        for (const [linkId, campos] of propostas) {
          exec(db, "UPDATE link_ai_proposals SET status = 'replaced', decidedAt = ? WHERE linkId = ? AND status = 'pending'", [t, linkId])
          exec(db, 'INSERT INTO link_ai_proposals (linkId, jobId, fields, baseUpdatedAt, status, createdAt) VALUES (?, ?, ?, ?, ?, ?)', [linkId, job.id, JSON.stringify(campos), base.get(linkId) ?? '', 'pending', t])
        }
      }, propostas.size > 0)
      for (const i of itens) if (!propostas.has(i.id)) job.falhas.push(i.id)
      job.propostas += propostas.size
      job.feitos += lote.length
      avisar(job)
    }
  } finally {
    job.estado = job.cancelado ? 'cancelado' : 'concluido'
    avisar(job)
  }
}

export type ResultadoPasso = 'ok' | 'falha' | 'inacessivel'

/**
 * Job manual de um link por vez (L7: enriquecimento), com o MESMO controle da classificação: escopo fixo, progresso
 * por SSE (só contagens e ids), cancelar mata o processo atual e não inicia o próximo, sem nova tentativa automática.
 * `propostas` conta os links concluídos com sucesso.
 */
export function iniciarJobPorLink(tipo: 'enriquecer', ids: number[], passo: (id: number, registrar: (matar: () => void) => void) => Promise<ResultadoPasso>): JobIa {
  const escopo = validarEscopo(ids)
  const job: JobInterno = { id: crypto.randomUUID(), total: escopo.length, feitos: 0, propostas: 0, falhas: [], estado: 'rodando', cancelado: false, tipo, inacessiveis: [] }
  jobs.set(job.id, job)
  void (async () => {
    try {
      for (const id of escopo) {
        if (job.cancelado) break
        let r: ResultadoPasso
        try {
          r = await passo(id, (matar) => (job.matar = matar))
        } catch {
          r = 'falha'
        } finally {
          job.matar = undefined
        }
        if (job.cancelado) break
        if (r === 'ok') job.propostas++
        else if (r === 'inacessivel') job.inacessiveis!.push(id)
        else job.falhas.push(id)
        job.feitos++
        avisar(job)
      }
    } finally {
      job.estado = job.cancelado ? 'cancelado' : 'concluido'
      avisar(job)
    }
  })()
  return publico(job)
}

export function cancelar(jobId: string): JobIa | null {
  const j = jobs.get(jobId)
  if (!j) return null
  if (j.estado === 'rodando') {
    j.cancelado = true
    j.matar?.()
  }
  return publico(j)
}

export function estadoJob(jobId: string): JobIa | null {
  const j = jobs.get(jobId)
  return j ? publico(j) : null
}

// ── propostas ────────────────────────────────────────────────────────────────

export async function listarPropostas(): Promise<PropostaIa[]> {
  const db = await conexao()
  const linhas = all<{ id: number; linkId: number; fields: string; baseUpdatedAt: string; createdAt: string }>(
    db,
    "SELECT id, linkId, fields, baseUpdatedAt, createdAt FROM link_ai_proposals WHERE status = 'pending' ORDER BY id"
  )
  const links = new Map((await obterVarios([...new Set(linhas.map((l) => l.linkId))].slice(0, 5000))).map((l) => [l.id, l]))
  return linhas
    .filter((l) => links.has(l.linkId))
    .map((l) => ({ id: l.id, linkId: l.linkId, campos: JSON.parse(l.fields) as CamposProposta, criadaEm: l.createdAt, desatualizada: links.get(l.linkId)!.updatedAt !== l.baseUpdatedAt, link: links.get(l.linkId)! }))
}

/**
 * Aprova uma proposta com os valores escolhidos/corrigidos pelo usuário (só os campos aprovados). Se o link mudou
 * desde a sugestão, recusa — salvo `forcar` (confirmação explícita na interface).
 */
export async function aprovar(propostaId: number, valores: AprovacaoProposta, opcoes: { forcar?: boolean } = {}): Promise<PropostaIa['link']> {
  const db = await conexao()
  const p = all<{ linkId: number; baseUpdatedAt: string; status: string }>(db, 'SELECT linkId, baseUpdatedAt, status FROM link_ai_proposals WHERE id = ?', [propostaId])[0]
  if (!p || p.status !== 'pending') throw new Error(tt('links.erro.dadosInvalidos'))
  const [atual] = await obterVarios([p.linkId])
  if (!atual) throw new Error(tt('links.erro.naoEncontrado'))
  if (!opcoes.forcar && atual.updatedAt !== p.baseUpdatedAt) throw new Error(tt('links.erro.alteradoEmOutroLugar'))
  const patch: Parameters<typeof atualizar>[1] = {}
  if (valores.purpose && ehFinalidade(valores.purpose)) patch.purpose = valores.purpose
  if (valores.categoriaNova?.trim()) patch.categoryId = (await criarCategoria({ name: valores.categoriaNova })).id
  else if (valores.categoryId !== undefined) patch.categoryId = valores.categoryId
  if (valores.tagsAdicionar?.length) patch.tags = [...new Set([...atual.tags.map((t) => t.name), ...valores.tagsAdicionar])]
  if (valores.title?.trim()) patch.title = valores.title
  if (valores.description?.trim()) patch.description = valores.description
  const link = Object.keys(patch).length ? await atualizar(atual.id, patch, { seAtualizadoEm: atual.updatedAt }) : atual
  await tx((d) => exec(d, 'UPDATE link_ai_proposals SET status = ?, decidedAt = ? WHERE id = ?', [Object.keys(patch).length ? 'applied' : 'rejected', agora(), propostaId]))
  return link
}

export async function rejeitar(ids: number[]): Promise<void> {
  const lista = validarEscopo(ids)
  await tx((db) => {
    for (const b of emBlocos(lista)) exec(db, `UPDATE link_ai_proposals SET status = 'rejected', decidedAt = ? WHERE status = 'pending' AND id IN (${ph(b.length)})`, [agora(), ...b])
  })
}

/** Só para testes. */
export function _jobs(): number {
  return jobs.size
}
