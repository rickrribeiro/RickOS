import type { automacoes as pt } from '../pt-BR/automacoes'

export const automacoes: Record<keyof typeof pt, string> = {
  'automacoes.agendadoFalhou': 'The scheduled agent failed ({erro}). There is no automatic retry: use "Run now" in Automations if you want.',
  'automacoes.agendadosInterrompidosTitulo': '{count} scheduled agent interrupted|{count} scheduled agents interrupted',
  'automacoes.agendadosInterrompidosCorpo':
    'The server stopped while running: {nomes}. The result is unknown and nothing was retried automatically. Check the Inbox and, if needed, use "Run now" in Automations.',
  'automacoes.regraFalhouTitulo': 'An automation rule failed',
  'automacoes.regraFalhouCorpo': 'The rule stopped on this error: {erro}. The other rules keep running; you are told again only if the error changes.'
}
