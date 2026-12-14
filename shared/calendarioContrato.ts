import { canal, definirContrato, retorno, v } from './contratos/rpc'
import type { CalendarEvent } from './calendario'

/**
 * Contrato público do Calendário: `calendar:*` (implementação: server/calendario/rpc.ts; cliente:
 * window.api.calendar). Eventos manuais e os importados do Google (que voltam a cada sincronização). Não há canal de
 * edição: nada gravado é reenviado, então nenhum estado legado passa a ser recusado. O Google (`google:*`) segue no
 * adaptador legado.
 */
const TEXTO = 2_000
const DATA = 40
const leitura = { sensibilidade: 'pessoal', efeitos: [], aprovacaoHumana: false, duracaoTipicaMs: 50, conteudo: 'externo' } as const
const escrita = { sensibilidade: 'pessoal', efeitos: ['banco'], reversivel: 'sim', aprovacaoHumana: false, duracaoTipicaMs: 50, conteudo: 'proprio' } as const

export const contratoCalendar = definirContrato('calendar', {
  upcoming: canal({ tipo: 'consulta', args: [v.texto(DATA), v.inteiro(1, 500)], retorno: retorno<CalendarEvent[]>(), agente: leitura, descricao: 'Próximos eventos a partir de um instante (ISO), até o limite.' }),
  range: canal({ tipo: 'consulta', args: [v.texto(DATA), v.texto(DATA)], retorno: retorno<CalendarEvent[]>(), agente: leitura, descricao: 'Eventos no intervalo [início, fim) (ISO).' }),
  create: canal({
    tipo: 'comando',
    args: [v.texto(TEXTO), v.texto(DATA), v.anulavel(v.texto(DATA)), v.anulavel(v.texto(TEXTO))],
    retorno: retorno<CalendarEvent>(),
    agente: escrita,
    descricao: 'Cria um evento manual (título, início, fim e local opcionais).'
  }),
  delete: canal({ tipo: 'comando', args: [v.id()], retorno: retorno<void>(), agente: { ...escrita, reversivel: 'nao', aprovacaoHumana: true }, descricao: 'Exclui o evento (um do Google volta na próxima sincronização).' })
})
