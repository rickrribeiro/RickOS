import type { JobDeModulo } from '../manifesto'
import { podarObservacao } from './observacao'

/** Retenção da observação: uma vez por dia (e 5 min depois de subir). Decisões nunca são apagadas por ela. */
export const JOB_RETENCAO: JobDeModulo = {
  id: 'decisoes.retencao',
  descricao: 'Poda eventos de agentes com mais de 30 dias e sessões encerradas há 90 dias sem decisão.',
  iniciar() {
    const rodar = (): void => void podarObservacao().catch(() => undefined)
    const primeiro = setTimeout(rodar, 5 * 60_000)
    const diario = setInterval(rodar, 24 * 3_600_000)
    return () => {
      clearTimeout(primeiro)
      clearInterval(diario)
    }
  }
}
