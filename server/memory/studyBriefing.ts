import type { CampoBriefing, ClasseBriefing, OrigemBriefing, PedidoBriefing, ResultadoBriefing, SugestaoBriefing } from '../../shared/briefingEstudo'
import { CAMPOS_BRIEFING } from '../../shared/briefingEstudo'
import { callAi, parseJsonObject } from './ai'
import { getMemoryCandidates } from './context'
import { all, currentOwner } from './repo'
import type { Scored } from './retrieval'
import { tokens } from './retrieval'
import { conexao } from '../database/sql'

/**
 * Briefing de um estudo guiado a partir da Memória Pessoal (política `estudos.briefing`).
 *
 * Exceção explícita e localizada à regra "Estudos não usa memória": a memória só ajuda a PREENCHER
 * o formulário. Tudo aqui devolve SUGESTÕES com origem; o usuário seleciona, edita ou rejeita, e só
 * o texto aprovado vai para o perfil do estudo (contratos existentes). Nenhum módulo de
 * `server/estudos/` importa a memória (teste em `server/estudos/__tests__/briefing-memoria.test.ts`).
 *
 * • `buscarBriefing`: determinístico (BM25 da própria memória), sem LLM e sem custo.
 * • `ampliarBriefing`: UMA chamada explícita (modelo rápido, limite diário da Memória) sobre um
 *   conjunto enxuto de candidatas já filtradas pela política; ids fora das candidatas são descartados.
 */

const USE_CASE = 'estudos.briefing'
const PROPOSITO = 'preencher o briefing de um estudo guiado'

/** Palavras do pedido que não dizem nada sobre o assunto (evitam casar com "Aprendizados" etc.). */
const GENERICAS = new Set(
  'quero queria gostaria preciso aprender aprendendo aprendizado aprendizagem estudar estudo estudando saber conseguir entender dominar curso cursos usar fazer melhor melhorar bem bom boa basico basica avancado avancada nivel zero comecar inicio iniciante intermediario pratica praticar conhecimento conhecimentos objetivo objetivos meta capaz forma jeito dia ano anos sozinho sozinha'.split(' ')
)

function semAcento(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

/** Consulta só com o que identifica o assunto (nome, idioma-alvo, termos do pedido e do objetivo). */
export function consultaDoEstudo(p: PedidoBriefing): string {
  const bruto = [p.nome, p.idiomaAlvo ?? '', p.pedido, p.objetivo].join(' ')
  return bruto
    .split(/[^\p{L}\p{N}+#./-]+/u)
    .filter((w) => w.length >= 2 && !GENERICAS.has(semAcento(w)))
    .join(' ')
    .slice(0, 600)
}

const data = (iso: string): string => String(iso ?? '').slice(0, 10)

function origem(s: Scored): OrigemBriefing {
  return { id: s.memory.id, titulo: s.memory.title, categoria: s.categoryName, atualizadaEm: data(s.memory.updatedAt) }
}

export function classeDe(s: Scored): ClasseBriefing {
  const m = s.memory
  if (m.reliability === 'inferred' || m.type === 'INFERENCE') return 'hipotese'
  if (m.type === 'EXPERIENCE' || s.categorySlug === 'profissional') return 'experiencia'
  return 'declarado'
}

function campoDe(s: Scored, classe: ClasseBriefing, termosAssunto: Set<string>): CampoBriefing {
  const m = s.memory
  if (m.type === 'GOAL' || s.categorySlug === 'objetivos') return 'objetivosRelacionados'
  if (m.type === 'PREFERENCE' || m.type === 'CONSTRAINT' || m.type === 'HABIT' || s.categorySlug === 'perfil-cognitivo' || s.categorySlug === 'preferencias') return 'restricoes'
  if (classe === 'experiencia') return 'experiencias'
  const fala = [...tokens(m.title), ...tokens(m.content)].some((t) => termosAssunto.has(t))
  return fala && classe === 'declarado' ? 'conhecimentoEspecifico' : 'conhecimentosAdjacentes'
}

function textoDe(s: Scored): string {
  const t = s.memory.title.trim()
  const c = s.memory.content.trim().replace(/\s+/g, ' ')
  const frase = c.split(/(?<=[.!?])\s/)[0] ?? ''
  const corpo = !frase || semAcento(frase).startsWith(semAcento(t)) ? frase || t : `${t}: ${frase}`
  return corpo.length > 200 ? `${corpo.slice(0, 197)}…` : corpo
}

const MS_ANO = 365 * 86_400_000

/** Conflitos (relação CONTRADICTS) e possíveis desatualizações → pergunta ao usuário. */
async function sinaisDeConfirmacao(sel: Scored[], agora = Date.now()): Promise<Map<number, string>> {
  const out = new Map<number, string>()
  if (!sel.length) return out
  const ids = sel.map((s) => s.memory.id)
  const titulo = new Map(sel.map((s) => [s.memory.id, s.memory.title]))
  const db = await conexao()
  const ph = ids.map(() => '?').join(',')
  const rel = all<{ fromId: number; toId: number }>(db, `SELECT fromId, toId FROM memory_relations WHERE ownerId = ? AND kind = 'CONTRADICTS' AND (fromId IN (${ph}) OR toId IN (${ph}))`, [currentOwner(), ...ids, ...ids])
  for (const r of rel) {
    for (const [a, b] of [[r.fromId, r.toId], [r.toId, r.fromId]] as const) {
      if (titulo.has(a)) out.set(a, `Conflita com «${titulo.get(b) ?? `memória ${b}`}». Qual vale hoje?`)
    }
  }
  for (const s of sel) {
    if (out.has(s.memory.id)) continue
    const idade = agora - Date.parse(s.memory.updatedAt)
    if ((s.memory.stability === 'evolving' || s.memory.stability === 'transient') && idade > MS_ANO) out.set(s.memory.id, `Registrada em ${data(s.memory.updatedAt).slice(0, 7)} e pode ter mudado. Ainda vale?`)
  }
  return out
}

function sugestao(chave: string, campo: CampoBriefing, texto: string, classe: ClasseBriefing, origens: OrigemBriefing[], confirmar: string | null): SugestaoBriefing {
  const pergunta = confirmar ?? (classe === 'hipotese' ? 'É uma dedução, não algo que você disse. Confirma?' : null)
  return { chave, campo, texto, classe, origem: origens, confirmar: pergunta, selecionada: !pergunta }
}

/** Busca determinística (sem LLM): memórias que citam o assunto. */
export async function buscarBriefing(p: PedidoBriefing): Promise<ResultadoBriefing> {
  const q = consultaDoEstudo(p)
  if (!q.trim()) return { permitido: true, modo: 'busca', sugestoes: [], consideradas: 0, aviso: 'Informe o assunto (nome) do estudo.' }
  const r = await getMemoryCandidates({ useCase: USE_CASE, query: q, purpose: PROPOSITO }, { maxItems: 15, maxTokens: 900 })
  if (!r.allowed) return { permitido: false, modo: 'busca', sugestoes: [], consideradas: 0, aviso: r.blockedReason }
  const assunto = new Set(tokens(`${p.nome} ${p.idiomaAlvo ?? ''}`))
  const conf = await sinaisDeConfirmacao(r.selected)
  const sugestoes = r.selected.map((s) => {
    const classe = classeDe(s)
    return sugestao(`m${s.memory.id}`, campoDe(s, classe, assunto), textoDe(s), classe, [origem(s)], conf.get(s.memory.id) ?? null)
  })
  return { permitido: true, modo: 'busca', sugestoes, consideradas: r.candidates, aviso: null }
}

interface SaidaIa {
  sugestoes?: { campo?: string; texto?: string; classe?: string; memorias?: unknown[]; confirmar?: string | null }[]
}

const CLASSES: ClasseBriefing[] = ['declarado', 'experiencia', 'hipotese']

/** Valida a saída da IA: campos e classes conhecidos, ids SÓ entre as candidatas, texto curto. */
export function validarSaidaBriefing(raw: SaidaIa, candidatas: Scored[], conf: Map<number, string>): SugestaoBriefing[] {
  const porId = new Map(candidatas.map((s) => [s.memory.id, s]))
  const out: SugestaoBriefing[] = []
  const vistas = new Set<string>()
  for (const [i, x] of (Array.isArray(raw?.sugestoes) ? raw.sugestoes : []).entries()) {
    const campo = x?.campo as CampoBriefing
    if (!CAMPOS_BRIEFING.includes(campo)) continue
    const ids = [...new Set((Array.isArray(x.memorias) ? x.memorias : []).map(Number).filter((n) => porId.has(n)))]
    if (!ids.length) continue // sem memória que sustente: descartada (nada inventado)
    const texto = String(x.texto ?? '').trim().replace(/\s+/g, ' ').slice(0, 300)
    if (!texto) continue
    const chave = `${campo}|${[...ids].sort((a, b) => a - b).join(',')}`
    if (vistas.has(chave)) continue // a IA repetiu a mesma sugestão (mesmo campo, mesmas memórias)
    vistas.add(chave)
    const fontes = ids.map((id) => porId.get(id)!)
    // a classe nunca fica "mais forte" que a das memórias de origem (hipótese continua hipótese)
    let classe: ClasseBriefing = CLASSES.includes(x.classe as ClasseBriefing) ? (x.classe as ClasseBriefing) : 'declarado'
    if (fontes.some((s) => classeDe(s) === 'hipotese')) classe = 'hipotese'
    const pedidoIa = typeof x.confirmar === 'string' ? x.confirmar.replace(/^[\s⚠️!*-]+/u, '').trim().slice(0, 200) : ''
    const pergunta = pedidoIa || ids.map((id) => conf.get(id)).find(Boolean) || null
    out.push(sugestao(`ia${i}`, campo, texto, classe, fontes.map(origem), pergunta))
  }
  return out.slice(0, 15)
}

function linhaCandidata(s: Scored): string {
  const m = s.memory
  const c = m.content.trim().replace(/\s+/g, ' ')
  return `[${m.id}] (${s.categoryName ?? 'sem categoria'} · ${m.type} · ${m.reliability} · ${data(m.updatedAt).slice(0, 7)}) ${m.title}: ${c.length > 220 ? `${c.slice(0, 217)}…` : c}`
}

/** "Ampliar com IA": uma chamada sobre um conjunto enxuto de candidatas da política. */
export async function ampliarBriefing(p: PedidoBriefing): Promise<ResultadoBriefing> {
  const q = consultaDoEstudo(p)
  if (!q.trim()) return { permitido: true, modo: 'ia', sugestoes: [], consideradas: 0, aviso: 'Informe o assunto (nome) do estudo.' }
  // relevância mínima 0: entram também memórias sem termo em comum (ex.: AWS para Terraform),
  // ordenadas pela relevância e importância, dentro do orçamento da política
  const r = await getMemoryCandidates({ useCase: USE_CASE, query: q, purpose: PROPOSITO }, { minRelevance: 0, maxItems: 40, maxTokens: 1800 })
  if (!r.allowed) return { permitido: false, modo: 'ia', sugestoes: [], consideradas: 0, aviso: r.blockedReason }
  if (!r.selected.length) return { permitido: true, modo: 'ia', sugestoes: [], consideradas: 0, aviso: null } // nada a enviar: sem chamada
  const estudo = [
    `Nome: ${p.nome}`,
    `Tipo: ${p.tipoEstudo}${p.idiomaAlvo ? ` (idioma-alvo: ${p.idiomaAlvo})` : ''}`,
    p.pedido.trim() ? `Pedido: ${p.pedido.trim().slice(0, 600)}` : '',
    p.objetivo.trim() ? `Objetivo: ${p.objetivo.trim().slice(0, 600)}` : ''
  ].filter(Boolean).join('\n')
  const raw = await callAi('briefing', 'memoria.briefingEstudo', { estudo, memorias: r.selected.map(linhaCandidata).join('\n'), max: 12 })
  const conf = await sinaisDeConfirmacao(r.selected)
  return { permitido: true, modo: 'ia', sugestoes: validarSaidaBriefing(parseJsonObject<SaidaIa>(raw), r.selected, conf), consideradas: r.selected.length, aviso: null }
}
