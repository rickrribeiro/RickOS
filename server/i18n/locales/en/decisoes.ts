/** Central de Decisões: mensagens do servidor. */
import type { decisoes as pt } from '../pt-BR/decisoes'

export const decisoes: Record<keyof typeof pt, string> = {
  'decisoes.naoEncontrada': 'Decision not found.',
  'decisoes.ticketInvalido': 'Invalid ticket for this decision.',
  'decisoes.estadoNaoPermite': 'The decision is "{estado}": this operation no longer applies.',
  'decisoes.soPessoa': 'Only a person (browser session or access key) answers or closes decisions; an agent credential does not.',
  'decisoes.semConversa': 'This decision did not come from a Prompt Runner conversation: the agent reads the answer through the CLI.',
  'decisoes.novaBloqueante': 'Pending decision from an agent ({motor})',
  'decisoes.entregaTexto': 'Decision recorded by a person in the Decision Center (it is a decision; it does not authorize commands or approve tools).\nQuestion: {pergunta}\nAnswer: {resposta}',
  'decisoes.alternativaEscolhida': 'option "{rotulo}"',
  'decisoes.projetoSemPasta': 'The project has no valid local folder (Edit → local path).'
}
