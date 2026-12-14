import type { automacoes as pt } from '../pt-BR/automacoes'

export const automacoes: Record<keyof typeof pt, string> = {
  'automacoes.agendadoFalhou': 'El agente programado falló ({erro}). No hay reintento automático: usa "Ejecutar ahora" en Automatizaciones si quieres.',
  'automacoes.agendadosInterrompidosTitulo': '{count} agente programado interrumpido|{count} agentes programados interrumpidos',
  'automacoes.agendadosInterrompidosCorpo':
    'El servidor se detuvo durante la ejecución de: {nomes}. El resultado es desconocido y nada se repitió solo. Revisa la Bandeja y, si hace falta, usa "Ejecutar ahora" en Automatizaciones.',
  'automacoes.regraFalhouTitulo': 'Una regla de automatización falló',
  'automacoes.regraFalhouCorpo': 'La regla se detuvo en este error: {erro}. Las demás reglas siguen; el aviso vuelve solo si el error cambia.'
}
