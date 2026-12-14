/**
 * Saúde dos jobs de segundo plano declarados nos manifestos (registro no invólucro da plataforma, server/jobs.ts;
 * Fase 6E.5). Só metadado: nada de prompt, resposta, credencial ou conteúdo; a mensagem de falha é curta.
 */
export type DesfechoDoJob = 'sucesso' | 'falha'

export interface EstadoDoJob {
  id: string
  descricao: string
  intervaloMs: number
  /** Ligado neste processo. */
  ligado: boolean
  emCurso: boolean
  inicioEm: string | null
  fimEm: string | null
  desfecho: DesfechoDoJob | null
  duracaoMs: number | null
  falhasSeguidas: number
  ultimoSucessoEm: string | null
  ultimaFalha: { em: string; mensagem: string } | null
  /** Próximo disparo do timer (não é a próxima execução de um agendamento: o tick decide). */
  proximaVerificacaoEm: string | null
  disparosIgnorados: number
}
