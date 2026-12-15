import type { contratoNotifications } from '../../shared/contratos/notificacoes'
import type { ImplementacaoDe } from '../../shared/contratos/rpc'
import * as n from './notifications'

/**
 * Implementação dos canais da central de notificações (contrato em shared/contratos/notificacoes.ts). Quem registra
 * é a raiz de composição (server/rpc.ts, `registrarContrato`): a plataforma do servidor não depende da de contratos.
 */
export function implementacaoDasNotificacoes(): ImplementacaoDe<(typeof contratoNotifications)['canais']> {
  return {
    list: (limit) => n.getNotifications(limit ?? 100),
    unreadCount: () => n.getUnreadNotificationCount(),
    create: (input) => n.notify(input),
    markRead: async (id, read) => {
      await n.markNotificationRead(id, read !== false)
      n.notificationsChanged()
    },
    markAllRead: async (scope) => {
      await n.markAllNotificationsRead(scope)
      n.notificationsChanged()
    },
    delete: async (id) => {
      await n.deleteNotification(id)
      n.notificationsChanged()
    },
    clear: async (onlyRead, scope) => {
      await n.clearNotifications(!!onlyRead, scope)
      n.notificationsChanged()
    }
  }
}
