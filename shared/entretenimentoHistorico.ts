/**
 * Histórico do Entretenimento: agrupamento por dia e resumo visual de avanços seguidos, e as
 * estatísticas derivadas SÓ dos eventos de consumo registrados. Puro (sem React, sem i18n).
 * O agrupamento é só visual: cada evento continua no banco e pode ser expandido.
 */
import type { EventoHistorico, Progresso } from './entretenimento'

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
