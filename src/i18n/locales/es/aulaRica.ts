import type { Messages } from '../pt-BR'

type K = Extract<keyof Messages, `ar.${string}`>

/** Renderizador de la clase enriquecida (código, diagramas, bloques interactivos, avisos). */
export const aulaRica: Record<K, string> = {
  'ar.copiar': 'Copiar',
  'ar.copiado': 'Copiado ✓',
  'ar.copiarCodigo': 'Copiar el código',
  'ar.diagrama': 'Diagrama',
  'ar.carregandoDiagrama': 'Dibujando el diagrama…',
  'ar.diagramaIndisponivel': 'No se pudo dibujar este diagrama. El texto original está abajo.',
  'ar.diagramaNaoPermitido': 'Diagrama no mostrado ({motivo}). El texto original está abajo.',
  'ar.ampliar': '⤢ Ampliar',
  'ar.fechar': 'Cerrar',
  'ar.verFonte': 'Ver el texto del diagrama',
  'ar.blocoInvalido': 'Bloque interactivo no mostrado ({motivo}). El contenido original está abajo.',
  'ar.restaurar': 'Restaurar valores',
  'ar.exploracaoNaoConta': 'Exploración libre: no cuenta como evidencia de dominio.',
  'ar.mostrarSolucoes': '(toca para mostrar)',
  'ar.callout.note': 'Nota',
  'ar.callout.tip': 'Consejo',
  'ar.callout.important': 'Importante',
  'ar.callout.warning': 'Atención',
  'ar.callout.example': 'Ejemplo'
}
