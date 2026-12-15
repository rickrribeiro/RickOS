/** Tipos públicos do módulo `automacoes` (regras e agentes agendados). */

export interface Rule {
  id: number
  type: string
  enabled: number
  params: string
  lastFiredAt: string | null
  createdAt: string
}

export interface ScheduledJob {
  id: number
  name: string
  prompt: string
  hour: number
  enabled: number
  /** Dia local (AAAA-MM-DD) da última execução reivindicada. */
  lastRunAt: string | null
  createdAt: string
  /** Estado da última execução (Fase 6E.1); null = nunca rodou. */
  estado?: EstadoDoAgendado | null
  estadoEm?: string | null
  ultimoSucessoEm?: string | null
  /** Erro curto da última falha (categoria + mensagem truncada). */
  ultimoErro?: string | null
}

/**
 * reivindicado: tentativa registrada, a chamada ainda não começou · em-execucao: chamada iniciada · sucesso · falha
 * (confirmada) · desconhecido: o servidor parou durante a chamada (não se repete sozinho) · nao-executado: parou
 * antes da chamada (pode rodar de novo).
 */
export type EstadoDoAgendado = 'reivindicado' | 'em-execucao' | 'sucesso' | 'falha' | 'desconhecido' | 'nao-executado'
