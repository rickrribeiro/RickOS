/** Automações (agentes agendados): mensagens do servidor. */
export const automacoes = {
  'automacoes.agendadoFalhou': 'O agente agendado falhou ({erro}). Não há nova tentativa automática: use "Rodar agora" em Automações, se quiser.',
  'automacoes.agendadosInterrompidosTitulo': '{count} agente agendado interrompido|{count} agentes agendados interrompidos',
  'automacoes.agendadosInterrompidosCorpo':
    'O servidor parou durante a execução de: {nomes}. O resultado é desconhecido e nada foi repetido sozinho. Confira o Inbox e, se precisar, use "Rodar agora" em Automações.',
  'automacoes.regraFalhouTitulo': 'Uma regra de automação falhou',
  'automacoes.regraFalhouCorpo': 'A regra parou neste erro: {erro}. As outras regras seguem; o aviso volta só se o erro mudar.'
}
