/** Central de Decisões: mensagens do servidor. */
import type { decisoes as pt } from '../pt-BR/decisoes'

export const decisoes: Record<keyof typeof pt, string> = {
  'decisoes.naoEncontrada': 'Decisión no encontrada.',
  'decisoes.ticketInvalido': 'Ticket inválido para esta decisión.',
  'decisoes.estadoNaoPermite': 'La decisión está "{estado}": esta operación ya no aplica.',
  'decisoes.soPessoa': 'Solo una persona (sesión del navegador o clave de acceso) responde o cierra decisiones; una credencial de agente no.',
  'decisoes.semConversa': 'Esta decisión no vino de una conversación del Prompt Runner: el agente consulta la respuesta por la CLI.',
  'decisoes.novaBloqueante': 'Decisión pendiente de un agente ({motor})',
  'decisoes.entregaTexto': 'Decisión registrada por una persona en la Central de Decisiones (es una decisión; no autoriza comandos ni aprueba herramientas).\nPregunta: {pergunta}\nRespuesta: {resposta}',
  'decisoes.alternativaEscolhida': 'alternativa "{rotulo}"',
  'decisoes.projetoSemPasta': 'El proyecto no tiene una carpeta local válida (Editar → ruta local).'
}
