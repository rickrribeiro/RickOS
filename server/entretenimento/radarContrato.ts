/**
 * Radar: entrada compacta, lotes e validação da resposta do Gemini (puro: sem banco nem rede).
 * A resposta é dado NÃO CONFIÁVEL: tudo é revalidado aqui; nada nela vira ação privilegiada.
 */
import {
  TIPOS_LANCAMENTO,
  dataComPrecisao,
  ehSeriado,
  normalizarTitulo,
  type DesfechoConsulta,
  type Franquia,
  type LancamentoInput,
  type ObraResumo,
  type PrecisaoData,
  type TipoLancamento,
  type TipoObra
} from '../../shared/entretenimento'
import type { ApoioGrounding, FonteGrounding, ResultadoGemini } from '../ia/motores/gemini'

/** Máximo de obras por chamada (acima disso, lotes sem quebrar franquias; avisado antes). */
export const MAX_OBRAS_POR_CHAMADA = 60

// ── Entrada ──────────────────────────────────────────────────────────────────

function ondeParei(o: ObraResumo): string {
  const p = o.ciclo?.progresso
  if (!p || o.status === 'quero') return 'não comecei'
  if (p.desconhecido) return 'não sei'
  if (ehSeriado(o.tipo)) {
    if (p.temporadaConcluida) return `T${p.temporada ?? 1} concluída`
    if (p.episodio == null && p.episodioAbsoluto == null) return p.temporada ? `T${p.temporada}` : '—'
    return [p.temporada || p.episodio ? `T${p.temporada ?? 1} · E${p.episodio ?? 0}` : '', p.episodioAbsoluto != null ? `ep. ${p.episodioAbsoluto}` : ''].filter(Boolean).join(' · ')
  }
  if (o.tipo === 'filme') return p.assistido ? 'assistido' : 'não assisti'
  return p.capitulo ? `cap. ${p.capitulo}` : '—'
}

function ultimoConhecido(o: ObraResumo): string {
  const l = o.ultimoLancado
  const a = o.proximoAnunciado
  const fmt = (x: NonNullable<ObraResumo['ultimoLancado']>): string =>
    [x.temporada != null ? `T${x.temporada}` : '', x.episodio != null ? `E${x.episodio}` : '', x.episodioAbsoluto != null ? `ep. ${x.episodioAbsoluto}` : '', x.capituloNum != null ? `cap. ${x.capituloNum}` : '', x.titulo ?? '', x.data ? `(${x.data})` : '']
      .filter(Boolean)
      .join(' ')
  return [l ? `${fmt(l)} lançado` : '', a ? `${fmt(a)} anunciado` : ''].filter(Boolean).join('; ') || '—'
}

export interface Grupo {
  /** Franquia (null = obra solta). */
  franquia: string | null
  obras: ObraResumo[]
}

/** Agrupa por franquia (os fatos compartilhados são pesquisados uma vez). */
export function agruparPorFranquia(obras: ObraResumo[], franquias: Franquia[]): Grupo[] {
  const nome = new Map(franquias.map((f) => [f.id, f.titulo]))
  const por = new Map<string, Grupo>()
  const soltas: Grupo[] = []
  for (const o of [...obras].sort((a, b) => a.titulo.localeCompare(b.titulo))) {
    const f = o.franquiaId != null ? nome.get(o.franquiaId) : undefined
    if (!f) soltas.push({ franquia: null, obras: [o] })
    else por.set(f, { franquia: f, obras: [...(por.get(f)?.obras ?? []), o] })
  }
  return [...[...por.values()].sort((a, b) => a.franquia!.localeCompare(b.franquia!)), ...soltas]
}

/** Lotes de até `max` obras, nunca dividindo uma franquia (a não ser que ela sozinha passe do limite). */
export function lotes(grupos: Grupo[], max = MAX_OBRAS_POR_CHAMADA): Grupo[][] {
  const out: Grupo[][] = []
  let atual: Grupo[] = []
  let n = 0
  for (const g of grupos) {
    if (n && n + g.obras.length > max) {
      out.push(atual)
      atual = []
      n = 0
    }
    atual.push(g)
    n += g.obras.length
  }
  if (atual.length) out.push(atual)
  return out
}

/** Linhas da entrada: só id, título, tipo, franquia, onde parei e último lançamento conhecido. */
export function montarEntrada(grupos: Grupo[]): string {
  const linha = (o: ObraResumo, recuo: string): string => `${recuo}[${o.id}] ${o.titulo} · ${o.tipo} · onde parei: ${ondeParei(o)} · último conhecido: ${ultimoConhecido(o)}`
  return grupos.map((g) => (g.franquia ? [`Franquia ${g.franquia}`, ...g.obras.map((o) => linha(o, '  '))].join('\n') : linha(g.obras[0], ''))).join('\n')
}

// ── Validação ────────────────────────────────────────────────────────────────

/** Tipos de lançamento coerentes com o tipo da obra (nada de capítulo em anime nem episódio em mangá). */
const TIPOS_POR_OBRA: Record<TipoObra, TipoLancamento[]> = {
  anime: ['episodio', 'temporada', 'filme', 'especial', 'spinoff', 'continuacao', 'cancelamento', 'outro'],
  serie: ['episodio', 'temporada', 'filme', 'especial', 'spinoff', 'continuacao', 'cancelamento', 'outro'],
  manga: ['capitulo', 'volume', 'especial', 'spinoff', 'continuacao', 'cancelamento', 'outro'],
  filme: ['filme', 'especial', 'spinoff', 'continuacao', 'cancelamento', 'outro'],
  livro: []
}

export interface ResultadoObra {
  obraId: number
  desfecho: DesfechoConsulta
  /** Identificação ambígua (homônimos/remakes): fica inconclusiva. */
  ambigua: boolean
  lancamentos: LancamentoInput[]
  /** Índices (na lista de fontes da consulta) que sustentam afirmações desta obra. */
  fontes: number[]
  observacao: string | null
  /** Itens recusados pela validação (contagem, para diagnóstico). */
  descartados: number
}

export interface Relacionada {
  obraId: number
  titulo: string
  tipo: Exclude<TipoObra, 'livro'>
  situacao: 'lancado' | 'anunciado'
  data: string | null
  precisao: PrecisaoData
}

export interface Interpretacao {
  obras: ResultadoObra[]
  relacionadas: Relacionada[]
  /** Houve pesquisa COM evidência (o provedor devolveu fontes)? Consultas sem fonte não bastam: nada é confirmado. */
  comPesquisa: boolean
  /** A resposta não era JSON utilizável (truncada, inválida). */
  invalida: boolean
}

const int = (v: unknown, max: number): number | null => {
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isInteger(n) && n >= 0 && n <= max ? n : null
}
const texto = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null
  // sem quebras nem marcação: é só um nome
  const s = v.replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim()
  return s ? s.slice(0, max) : null
}

/** JSON da resposta: tolera cerca de markdown (```json) quando o JSON veio pelo prompt. */
export function extrairJson(t: string): unknown {
  const s = t.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  try {
    return JSON.parse(s)
  } catch {
    const i = s.indexOf('{')
    const j = s.lastIndexOf('}')
    if (i >= 0 && j > i) {
      try {
        return JSON.parse(s.slice(i, j + 1))
      } catch {
        return null
      }
    }
    return null
  }
}

/** Valida um lançamento para a obra; null = recusado. `hoje` corrige "lançado" com data futura. */
export function validarItem(tipoObra: TipoObra, raw: Record<string, unknown>, hoje: string): LancamentoInput | null {
  const tipo = (TIPOS_LANCAMENTO as readonly string[]).includes(String(raw.tipo)) ? (raw.tipo as TipoLancamento) : null
  if (!tipo || !TIPOS_POR_OBRA[tipoObra].includes(tipo)) return null
  let situacao: 'lancado' | 'anunciado' | null = raw.situacao === 'lancado' || raw.situacao === 'anunciado' ? raw.situacao : null
  if (!situacao) return null
  const temporada = int(raw.temporada, 100)
  let episodio = int(raw.episodio, 5000)
  let episodioAbsoluto = int(raw.episodio_absoluto, 20000)
  // episódio sem temporada é numeração absoluta (animes longos): nunca vira "E1120 da temporada 1"
  if (episodio != null && temporada == null) {
    episodioAbsoluto = episodioAbsoluto ?? episodio
    episodio = null
  }
  const cap = raw.capitulo == null || raw.capitulo === '' ? null : Number(raw.capitulo)
  const capituloNum = cap != null && Number.isFinite(cap) && cap >= 0 && cap <= 20000 ? Math.round(cap * 100) / 100 : null
  const { data, precisao } = dataComPrecisao(raw.data, raw.precisao)
  // coerência mínima por tipo de lançamento
  if (tipo === 'episodio' && episodio == null && episodioAbsoluto == null) return null
  if (tipo === 'temporada' && temporada == null) return null
  if (tipo === 'capitulo' && capituloNum == null) return null
  // "lançado" com data no futuro é anúncio; "anunciado" com dia exato já passado é contraditório (recusado)
  if (situacao === 'lancado' && data && data.slice(0, 10) > hoje && precisao === 'dia') situacao = 'anunciado'
  else if (situacao === 'anunciado' && data && precisao === 'dia' && data.slice(0, 10) < hoje) return null
  const titulo = texto(raw.titulo, 120)
  if (!titulo && temporada == null && episodio == null && episodioAbsoluto == null && capituloNum == null) return null
  return {
    tipo,
    situacao,
    titulo,
    temporada: tipo === 'capitulo' || tipo === 'volume' ? null : temporada,
    episodio: tipo === 'episodio' ? episodio : null,
    episodioAbsoluto: tipo === 'episodio' ? episodioAbsoluto : null,
    capituloNum: tipo === 'capitulo' ? capituloNum : null,
    data,
    precisao
  }
}

/** Trechos da resposta que pertencem a cada obra (do `"id": N` até o próximo). */
function spans(t: string, ids: number[]): { id: number; ini: number; fim: number }[] {
  const pos: { id: number; ini: number }[] = []
  for (const id of ids) {
    const m = new RegExp(`"id"\\s*:\\s*${id}(?!\\d)`).exec(t)
    if (m) pos.push({ id, ini: m.index })
  }
  pos.sort((a, b) => a.ini - b.ini)
  return pos.map((p, i) => ({ ...p, fim: pos[i + 1]?.ini ?? t.length }))
}

/**
 * Fontes (índices) que o provedor ligou a trechos de cada obra. O provedor liga blocos grandes do
 * JSON (às vezes começando no fim da obra anterior): um trecho que contém `"id": N` é da obra N;
 * sem id dentro dele, vale a obra onde o trecho começa. Links escritos pelo modelo não contam.
 */
export function fontesPorObra(t: string, ids: number[], apoios: ApoioGrounding[]): Map<number, number[]> {
  const out = new Map<number, number[]>()
  const sp = spans(t, ids)
  const somar = (id: number, f: number[]): void => void out.set(id, [...new Set([...(out.get(id) ?? []), ...f])])
  for (const a of apoios) {
    const i = a.texto ? t.indexOf(a.texto) : -1
    const ini = i >= 0 ? i : a.inicio
    const fim = i >= 0 ? i + a.texto.length : a.fim
    const dentro = sp.filter((s) => s.ini >= ini && s.ini < fim)
    if (dentro.length) {
      for (const s of dentro) somar(s.id, a.fontes)
      continue
    }
    const alvo = sp.find((s) => ini >= s.ini && ini < s.fim)
    if (alvo) somar(alvo.id, a.fontes)
  }
  return out
}

/**
 * Interpreta a resposta para as obras pedidas. Obra omitida, id desconhecido ou item inválido
 * nunca vira "sem novidades": omitida = inconclusiva; id estranho = ignorado.
 */
export function interpretar(r: Pick<ResultadoGemini, 'texto' | 'busca'>, pedidas: ObraResumo[], hoje: string): Interpretacao {
  const porId = new Map(pedidas.map((o) => [o.id, o]))
  const json = extrairJson(r.texto) as { obras?: unknown; relacionadas?: unknown } | null
  // só fontes devolvidas pelo provedor contam como evidência (o teste real mostrou buscas sem nenhuma fonte)
  const comPesquisa = !!r.busca && r.busca.fontes.length > 0
  const vistos = new Map<number, ResultadoObra>()
  const fontes = fontesPorObra(r.texto, pedidas.map((o) => o.id), r.busca?.apoios ?? [])
  const lista = json && Array.isArray(json.obras) ? (json.obras as Record<string, unknown>[]) : []
  for (const item of lista) {
    const o = porId.get(Number(item?.id))
    if (!o || vistos.has(o.id)) continue
    const brutos = Array.isArray(item.lancamentos) ? (item.lancamentos as Record<string, unknown>[]).slice(0, 8) : []
    const validos = brutos.map((x) => validarItem(o.tipo, x ?? {}, hoje)).filter((x): x is LancamentoInput => !!x)
    const ambigua = item.resultado === 'ambigua'
    let desfecho: DesfechoConsulta =
      item.resultado === 'sem_novidades' ? 'sem_novidades' : item.resultado === 'novidades' && validos.length ? 'novidades' : 'inconclusivo'
    // sem pesquisa de verdade, nada é confirmado
    if (!comPesquisa || ambigua) desfecho = 'inconclusivo'
    vistos.set(o.id, {
      obraId: o.id,
      desfecho,
      ambigua,
      lancamentos: desfecho === 'inconclusivo' ? [] : validos,
      fontes: fontes.get(o.id) ?? [],
      observacao: texto(item.observacao, 200),
      descartados: brutos.length - validos.length
    })
  }
  for (const o of pedidas)
    if (!vistos.has(o.id)) vistos.set(o.id, { obraId: o.id, desfecho: 'inconclusivo', ambigua: false, lancamentos: [], fontes: [], observacao: null, descartados: 0 })

  const relacionadas: Relacionada[] = []
  const chaves = new Set(pedidas.map((o) => normalizarTitulo(o.titulo)))
  for (const x of json && Array.isArray(json.relacionadas) ? (json.relacionadas as Record<string, unknown>[]).slice(0, 5) : []) {
    const ref = porId.get(Number(x?.id_referencia))
    const titulo = texto(x?.titulo, 120)
    const tipo = ['anime', 'serie', 'filme', 'manga'].includes(String(x?.tipo)) ? (x.tipo as Relacionada['tipo']) : null
    const situacao = x?.situacao === 'lancado' || x?.situacao === 'anunciado' ? x.situacao : null
    if (!comPesquisa || !ref || !titulo || !tipo || !situacao || chaves.has(normalizarTitulo(titulo))) continue
    const { data, precisao } = dataComPrecisao(x.data, x.precisao)
    relacionadas.push({ obraId: ref.id, titulo, tipo, situacao, data, precisao })
  }
  return { obras: [...vistos.values()], relacionadas, comPesquisa, invalida: !json || !Array.isArray(json.obras) }
}

/** Fontes de uma obra como lista de URLs (só as do provedor), para gravar junto do fato. */
export const urlsDasFontes = (fontes: FonteGrounding[], idx: number[]): string[] => idx.map((i) => fontes[i]?.uri).filter((u): u is string => !!u && /^https?:\/\//.test(u)).slice(0, 8)
