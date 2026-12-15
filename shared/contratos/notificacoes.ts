import { canal, definirContrato, retorno, v } from './rpc'

/**
 * Contrato público da central de notificações (sino): `notifications:*` (implementação:
 * server/services/notificationsRpc.ts, dona da tabela `notifications`; cliente: window.api.notifications).
 * Nomes, ordem dos argumentos e retornos são os dos canais legados. `create` continua aberto a qualquer cliente
 * autenticado (scripts e agentes locais podem usá-lo); nada é reenviado do que está gravado, então nenhum estado
 * legado passa a ser recusado.
 */
export interface NotificacaoGravada {
  id: number
  createdAt: string
  title: string
  body: string
  source: string
  page: string | null
  readAt: string | null
}
export interface NovaNotificacao {
  title: string
  body?: string
  source?: string
  page?: string | null
}
export const ESCOPOS_DE_NOTIFICACAO = ['claude', 'other'] as const

const leitura = { sensibilidade: 'pessoal', efeitos: [], aprovacaoHumana: false, duracaoTipicaMs: 20, conteudo: 'externo' } as const
const escrita = { sensibilidade: 'pessoal', efeitos: ['banco'], reversivel: 'sim', aprovacaoHumana: false, duracaoTipicaMs: 20, conteudo: 'proprio' } as const
const exclusao = { ...escrita, reversivel: 'nao' } as const
const ESCOPO = v.opcional(v.um(ESCOPOS_DE_NOTIFICACAO))

export const contratoNotifications = definirContrato('notifications', {
  list: canal({ tipo: 'consulta', args: [v.opcional(v.inteiro(1, 1_000))], retorno: retorno<NotificacaoGravada[]>(), agente: leitura, descricao: 'Notificações mais recentes primeiro (padrão 100).' }),
  unreadCount: canal({ tipo: 'consulta', args: [], retorno: retorno<number>(), agente: leitura, descricao: 'Quantas não lidas.' }),
  create: canal({
    tipo: 'comando',
    args: [v.objetoCom({ title: v.texto(2_000) }, { body: v.opcional(v.texto(20_000)), source: v.opcional(v.texto(64)), page: v.manterOuLimpar(v.texto(200)) })],
    retorno: retorno<NotificacaoGravada | null>(),
    agente: escrita,
    descricao: 'Cria uma notificação (grava na central e mostra o popup nos clientes conectados).'
  }),
  markRead: canal({ tipo: 'comando', args: [v.id(), v.opcional(v.booleano())], retorno: retorno<void>(), agente: escrita, descricao: 'Marca como lida (ou não lida com false).' }),
  markAllRead: canal({ tipo: 'comando', args: [ESCOPO], retorno: retorno<void>(), agente: escrita, descricao: 'Marca todas (ou as de uma aba) como lidas.' }),
  delete: canal({ tipo: 'comando', args: [v.id()], retorno: retorno<void>(), agente: exclusao, descricao: 'Remove uma notificação.' }),
  clear: canal({ tipo: 'comando', args: [v.opcional(v.booleano()), ESCOPO], retorno: retorno<void>(), agente: exclusao, descricao: 'Remove todas (ou só as lidas), de todas as abas ou de uma.' })
})
