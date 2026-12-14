/**
 * Antigo hub de consultas. Não tem mais implementação: cada tabela tem dono, e o código de produção importa do dono.
 * Fica só como reexportação para os testes diferenciais e de caracterização que usam o namespace `q.*`.
 *
 * - settings: `server/configuracoes.ts`
 * - ai_usage: `server/ia/uso.ts`; ai_chamadas: `server/ia/chamadas.ts`
 * - notifications: `server/services/notifications.ts`
 *
 * Código novo não importa daqui (o teste de fronteiras acusa domínio → hub).
 */
export { getAllSettings, getSetting, setSetting, setSettings } from '../configuracoes'
export { getAiUsage, recordAiUsage, type AiUsageInput, type DbAiUsage } from '../ia/uso'
export { getAiChamada, getAiChamadas, setAiChamadaModelo, setAiChamadaMotor, setAiChamadaPrompt, type DbAiChamada } from '../ia/chamadas'
export {
  clearNotifications,
  createNotification,
  deleteNotification,
  getNotifications,
  getUnreadNotificationCount,
  markAllNotificationsRead,
  markNotificationRead,
  type DbNotification,
  type NotificationInput,
  type NotificationScope
} from '../services/notifications'
