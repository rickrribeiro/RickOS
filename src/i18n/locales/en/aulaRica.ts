import type { Messages } from '../pt-BR'

type K = Extract<keyof Messages, `ar.${string}`>

/** Rich lesson renderer (code, diagrams, interactive blocks, callouts). */
export const aulaRica: Record<K, string> = {
  'ar.copiar': 'Copy',
  'ar.copiado': 'Copied ✓',
  'ar.copiarCodigo': 'Copy the code',
  'ar.diagrama': 'Diagram',
  'ar.carregandoDiagrama': 'Drawing the diagram…',
  'ar.diagramaIndisponivel': 'This diagram could not be drawn. The original text is below.',
  'ar.diagramaNaoPermitido': 'Diagram not shown ({motivo}). The original text is below.',
  'ar.ampliar': '⤢ Enlarge',
  'ar.fechar': 'Close',
  'ar.verFonte': 'View the diagram text',
  'ar.blocoInvalido': 'Interactive block not shown ({motivo}). The original content is below.',
  'ar.restaurar': 'Reset values',
  'ar.exploracaoNaoConta': 'Free exploration: it does not count as evidence of mastery.',
  'ar.mostrarSolucoes': '(tap to show)',
  'ar.callout.note': 'Note',
  'ar.callout.tip': 'Tip',
  'ar.callout.important': 'Important',
  'ar.callout.warning': 'Warning',
  'ar.callout.example': 'Example'
}
