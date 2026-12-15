import { jobPeriodico } from '../jobs'
import { podarObservacao } from './observacao'

const diaLocal = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

let ultimoDia = ''
/**
 * Retenção da observação: no máximo uma poda por dia local, decidida pelo relógio de parede a cada disparo (de hora em
 * hora, o primeiro 5 min depois de subir). Antes era um intervalo de 24 h, que conta tempo acordado e atrasa com o
 * computador suspenso. Relógio para trás não repete o dia. A poda é idempotente; decisões nunca são apagadas por ela.
 */
export async function tickDaRetencao(agora: Date = new Date()): Promise<boolean> {
  const hoje = diaLocal(agora)
  if (hoje <= ultimoDia) return false
  await podarObservacao(agora.getTime())
  ultimoDia = hoje
  return true
}

export const JOB_RETENCAO = jobPeriodico(
  'decisoes.retencao',
  'Poda eventos de agentes com mais de 30 dias e sessões encerradas há 90 dias sem decisão.',
  5 * 60_000,
  60 * 60_000,
  async () => void (await tickDaRetencao())
)
