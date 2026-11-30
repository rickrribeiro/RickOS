/**
 * Recorrência dos Primários (L4), funções puras. Datas são `YYYY-MM-DD` de calendário local, sem hora; o "hoje"
 * vem SEMPRE do aparelho do usuário (ADR-L04), nunca do relógio do servidor.
 *
 * Regras (docs/links/arquitetura.md §6):
 * - Ocorrência atual = a data devida mais recente ≤ hoje (e ≥ início da regra).
 * - Pendente se a última resolução é anterior à ocorrência atual e não há adiamento futuro.
 * - Sem acúmulo: dias perdidos viram UMA pendência.
 * - Dia 29/30/31 em mês mais curto cai no último dia do mês (nunca pula o mês).
 * - `intervalo`: a próxima conta a partir da última resolução (antes da primeira, o início).
 */

export type RegraRecorrencia =
  | { tipo: 'diaria'; inicio: string }
  | { tipo: 'semanal'; dias: number[]; inicio: string } // 0 = domingo … 6 = sábado
  | { tipo: 'mensal'; dia: number | 'ultimo'; inicio: string }
  | { tipo: 'intervalo'; dias: number; inicio: string }

export interface EstadoRecorrencia {
  regra: RegraRecorrencia
  ultimaResolvida: string | null
  adiadoAte: string | null
}

export interface SituacaoRecorrencia {
  pendente: boolean
  /** Ocorrência devida agora (null = nenhuma ainda). */
  atual: string | null
  /** Próxima data em que o link fica pendente (a atual, se pendente). */
  proxima: string
  adiado: boolean
}

const RE_DATA = /^\d{4}-\d{2}-\d{2}$/
export const ehData = (v: unknown): v is string => typeof v === 'string' && RE_DATA.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))

const ms = (d: string): number => Date.parse(`${d}T00:00:00Z`)
const fmt = (t: number): string => new Date(t).toISOString().slice(0, 10)
export const somarDias = (d: string, n: number): string => fmt(ms(d) + n * 86_400_000)
const diaSemana = (d: string): number => new Date(ms(d)).getUTCDay()
const ultimoDiaDoMes = (ano: number, mes0: number): number => new Date(Date.UTC(ano, mes0 + 1, 0)).getUTCDate()

/** Data local do aparelho em `YYYY-MM-DD`. */
export function hojeLocal(agora = new Date()): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${agora.getFullYear()}-${p(agora.getMonth() + 1)}-${p(agora.getDate())}`
}

function noMes(ano: number, mes0: number, dia: number | 'ultimo'): string {
  // normaliza mês fora da faixa (ex.: -1 → dezembro do ano anterior)
  const base = new Date(Date.UTC(ano, mes0, 1))
  const a = base.getUTCFullYear()
  const m = base.getUTCMonth()
  const ultimo = ultimoDiaDoMes(a, m)
  const d = dia === 'ultimo' ? ultimo : Math.min(dia, ultimo)
  return fmt(Date.UTC(a, m, d))
}

/** Valida uma regra vinda do cliente. Inválida → null. */
export function validarRegra(v: unknown): RegraRecorrencia | null {
  if (!v || typeof v !== 'object') return null
  const r = v as Record<string, unknown>
  if (!ehData(r.inicio)) return null
  const inicio = r.inicio
  switch (r.tipo) {
    case 'diaria':
      return { tipo: 'diaria', inicio }
    case 'semanal': {
      if (!Array.isArray(r.dias)) return null
      const dias = [...new Set(r.dias)].filter((d): d is number => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6).sort()
      return dias.length && dias.length === r.dias.length ? { tipo: 'semanal', dias, inicio } : null
    }
    case 'mensal':
      return r.dia === 'ultimo' || (Number.isInteger(r.dia) && (r.dia as number) >= 1 && (r.dia as number) <= 31) ? { tipo: 'mensal', dia: r.dia as number | 'ultimo', inicio } : null
    case 'intervalo':
      return Number.isInteger(r.dias) && (r.dias as number) >= 1 && (r.dias as number) <= 365 ? { tipo: 'intervalo', dias: r.dias as number, inicio } : null
    default:
      return null
  }
}

/** Data devida mais recente ≤ hoje (e ≥ início), ou null. */
export function ocorrenciaAtual(regra: RegraRecorrencia, hoje: string, ultimaResolvida: string | null): string | null {
  if (hoje < regra.inicio) return null
  let d: string | null
  switch (regra.tipo) {
    case 'diaria':
      d = hoje
      break
    case 'semanal': {
      d = null
      for (let k = 0; k < 7; k++) {
        const c = somarDias(hoje, -k)
        if (regra.dias.includes(diaSemana(c))) {
          d = c
          break
        }
      }
      break
    }
    case 'mensal': {
      const [a, m] = hoje.split('-').map(Number)
      const este = noMes(a, m - 1, regra.dia)
      d = este <= hoje ? este : noMes(a, m - 2, regra.dia)
      break
    }
    case 'intervalo': {
      const devida = ultimaResolvida ? somarDias(ultimaResolvida, regra.dias) : regra.inicio
      d = devida <= hoje ? devida : null
      break
    }
  }
  return d && d >= regra.inicio ? d : null
}

/** Próxima data devida estritamente depois de `depois`. */
function proximaDepois(regra: RegraRecorrencia, depois: string, ultimaResolvida: string | null): string {
  const minimo = depois < regra.inicio ? somarDias(regra.inicio, -1) : depois
  switch (regra.tipo) {
    case 'diaria':
      return somarDias(minimo, 1)
    case 'semanal':
      for (let k = 1; k <= 7; k++) {
        const c = somarDias(minimo, k)
        if (regra.dias.includes(diaSemana(c))) return c
      }
      return somarDias(minimo, 7)
    case 'mensal': {
      const [a, m] = minimo.split('-').map(Number)
      const este = noMes(a, m - 1, regra.dia)
      return este > minimo ? este : noMes(a, m, regra.dia)
    }
    case 'intervalo': {
      const devida = ultimaResolvida ? somarDias(ultimaResolvida, regra.dias) : regra.inicio
      return devida > minimo ? devida : somarDias(minimo, 1)
    }
  }
}

export function situacao(e: EstadoRecorrencia, hoje: string): SituacaoRecorrencia {
  const atual = ocorrenciaAtual(e.regra, hoje, e.ultimaResolvida)
  const devida = !!atual && (!e.ultimaResolvida || e.ultimaResolvida < atual)
  const adiado = !!e.adiadoAte && e.adiadoAte > hoje
  const pendente = devida && !adiado
  let proxima: string
  if (pendente) proxima = atual!
  else if (devida && adiado) proxima = e.adiadoAte!
  else proxima = proximaDepois(e.regra, hoje, e.ultimaResolvida)
  return { pendente, atual, proxima, adiado }
}
