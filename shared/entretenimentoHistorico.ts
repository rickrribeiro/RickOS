/**
 * Histórico do Entretenimento: agrupamento por dia e resumo visual de avanços seguidos, e as
 * estatísticas derivadas SÓ dos eventos de consumo registrados. Puro (sem React, sem i18n).
 * O agrupamento é só visual: cada evento continua no banco e pode ser expandido.
 */
import { numeroDoCapitulo, type EventoHistorico, type Progresso } from './entretenimento'

export type ItemHistorico =
  | { tipo: 'evento'; chave: string; evento: EventoHistorico }
  | {
      tipo: 'grupo'
      chave: string
      /** Os eventos do grupo, mais recente primeiro (como vieram). */
      eventos: EventoHistorico[]
      /** Estado antes do mais antigo e depois do mais recente. */
      antes: Partial<Progresso> | null
      depois: Partial<Progresso> | null
    }

export interface DiaHistorico {
  /** Chave do dia no fuso de quem vê ("2026-11-30"). */
  dia: string
  itens: ItemHistorico[]
}

/** "2026-11-30" no fuso local do navegador (ou do relógio dado nos testes). */
export function diaLocal(iso: string, fusoMin = new Date(iso).getTimezoneOffset()): string {
  const d = new Date(Date.parse(iso) - fusoMin * 60_000)
  return d.toISOString().slice(0, 10)
}

const agrupavel = (e: EventoHistorico): boolean => e.tipo === 'progresso' && !e.cadastro

/** O mais novo continua exatamente de onde o mais velho parou? (Uma correção escondida no meio quebra.) */
function encadeia(maisNovo: EventoHistorico, maisVelho: EventoHistorico): boolean {
  const antes = (maisNovo.antes ?? {}) as Record<string, unknown>
  const depois = (maisVelho.depois ?? {}) as Record<string, unknown>
  return Object.keys(antes).every((k) => k in depois && depois[k] === antes[k])
}

/**
 * Agrupa por dia (eventos já em ordem decrescente) e junta avanços SEGUIDOS e ENCADEADOS de
 * progresso da mesma obra e do mesmo ciclo, no mesmo dia (ex.: três "+1 cap" viram "Cap. 12 → 15").
 * Qualquer outro evento no meio, ou um salto (correção escondida no modo "só consumo"), quebra o grupo.
 */
export function agruparHistorico(eventos: EventoHistorico[], diaDe: (iso: string) => string = (iso) => diaLocal(iso)): DiaHistorico[] {
  const dias: DiaHistorico[] = []
  let atual: DiaHistorico | null = null
  let corrente: EventoHistorico[] = []
  const fechar = (): void => {
    if (!atual || !corrente.length) return
    if (corrente.length === 1) atual.itens.push({ tipo: 'evento', chave: `e${corrente[0].id}`, evento: corrente[0] })
    else
      atual.itens.push({
        tipo: 'grupo',
        chave: `g${corrente[0].id}`,
        eventos: corrente,
        antes: corrente[corrente.length - 1].antes as Partial<Progresso> | null,
        depois: corrente[0].depois as Partial<Progresso> | null
      })
    corrente = []
  }
  for (const e of eventos) {
    const dia = diaDe(e.em)
    if (!atual || atual.dia !== dia) {
      fechar()
      atual = { dia, itens: [] }
      dias.push(atual)
    }
    const ultimo = corrente[corrente.length - 1]
    const continua = ultimo && agrupavel(e) && e.obraId === ultimo.obraId && e.cicloId === ultimo.cicloId && encadeia(ultimo, e)
    if (!continua) fechar()
    if (agrupavel(e)) corrente.push(e)
    else atual.itens.push({ tipo: 'evento', chave: `e${e.id}`, evento: e })
  }
  fechar()
  return dias
}

// ── Estatísticas simples ─────────────────────────────────────────────────────

export interface Estatisticas {
  episodios: number
  /** Capítulos regulares inteiros (conservador). */
  capitulos: number
  /** Partes, decimais e especiais alcançados (contados à parte, nunca como capítulo inteiro). */
  capitulosExtras: number
  filmes: number
  paginas: number
  temporadas: number
  obrasConcluidas: number
  livrosConcluidos: number
}
export const ESTATISTICAS_VAZIAS: Estatisticas = { episodios: 0, capitulos: 0, capitulosExtras: 0, filmes: 0, paginas: 0, temporadas: 0, obrasConcluidas: 0, livrosConcluidos: 0 }

type EventoContavel = Pick<EventoHistorico, 'tipo' | 'obraTipo' | 'antes' | 'depois' | 'cadastro'>
type P = Partial<Progresso> & Record<string, unknown>
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** Episódios de UM evento de progresso, só o que dá para afirmar. */
function episodiosDo(a: P, d: P): number {
  // numeração absoluta nos dois lados: é a mais precisa
  const aa = num(a.episodioAbsoluto)
  const da = num(d.episodioAbsoluto)
  if (aa != null && da != null) return Math.max(0, da - aa)
  const dEp = num(d.episodio)
  if ('temporada' in d) {
    // virou a temporada: conta só os episódios da nova (o fim da anterior não é conhecido)
    const at = num(a.temporada) ?? 0
    const dt = num(d.temporada)
    return dt != null && dt === at + 1 && dEp != null ? Math.max(0, dEp) : 0
  }
  if (!('episodio' in d) || dEp == null) return 0
  return Math.max(0, dEp - (num(a.episodio) ?? 0))
}

/** Número comparável de um rótulo de capítulo ("12", "12.5"); especial → null. */
const capituloNum = (v: unknown): number | null => (v == null ? 0 : numeroDoCapitulo(String(v))) // sem capítulo ainda: começa do zero

/**
 * Capítulos de UM evento, conservador. Regulares = só os capítulos inteiros efetivamente
 * atravessados: "10 → 15" = 5, "12.5 → 13" = 1, "10.5 → 15" = 5, "12 → 12.5" = 0 (é uma parte ou
 * um extra, não um capítulo inteiro). Chegar num decimal ou num especial nomeado ("Extra 3") conta
 * como 1 extra. Partindo de um especial (sem número) a base é desconhecida: nada é contado como
 * regular. Voltar não é ler.
 */
function capitulosDo(a: P, d: P): { regulares: number; extras: number } {
  const nada = { regulares: 0, extras: 0 }
  if (!('capitulo' in d) || d.capitulo == null) return nada
  const x = capituloNum(a.capitulo)
  const y = capituloNum(d.capitulo)
  if (y == null) return { regulares: 0, extras: 1 }
  if (x == null || y <= x) return nada
  return { regulares: Math.max(0, Math.floor(y) - Math.floor(x)), extras: Number.isInteger(y) ? 0 : 1 }
}

/**
 * Estatísticas derivadas SÓ de eventos de consumo registrados: correção, status, cadastro e
 * eventos desfeitos (apagados) nunca entram. Nada de horas estimadas.
 */
export function calcularEstatisticas(eventos: EventoContavel[]): Estatisticas {
  const s = { ...ESTATISTICAS_VAZIAS }
  for (const e of eventos) {
    if (e.cadastro) continue
    const a = (e.antes ?? {}) as P
    const d = (e.depois ?? {}) as P
    switch (e.tipo) {
      case 'progresso':
        if (e.obraTipo === 'anime' || e.obraTipo === 'serie') s.episodios += episodiosDo(a, d)
        else if (e.obraTipo === 'manga') {
          const c = capitulosDo(a, d)
          s.capitulos += c.regulares
          s.capitulosExtras += c.extras
        }
        else if (e.obraTipo === 'livro' && 'pagina' in d) s.paginas += Math.max(0, (num(d.pagina) ?? 0) - (num(a.pagina) ?? 0))
        break
      case 'filme_assistido':
        s.filmes++
        break
      case 'temporada_concluida':
        s.temporadas++
        break
      case 'ciclo_concluido':
        if (e.obraTipo === 'livro') s.livrosConcluidos++
        else s.obrasConcluidas++
        break
    }
  }
  return s
}
