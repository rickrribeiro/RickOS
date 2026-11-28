/**
 * Autoria externa de aulas (estudo guiado): gerar a aula fora do rickOS (ChatGPT ou outro modelo,
 * manualmente) e importá-la como uma versão da unidade. Lógica pura, usada pelo servidor (que
 * valida e grava) e pelo front (prévia idêntica ao que será gravado).
 */

/** Teto de tamanho de uma aula importada (proteção; uma aula longa tem ~30–60 mil caracteres). */
export const MAX_AULA_IMPORTADA = 300_000

/** Promptid gravado no artefato importado: nunca finge modelo, execução ou revisão. */
export const PROMPT_ID_IMPORTACAO = 'importacao-externa'

/** Versões do Lesson Author (Markdown puro) que podem ser copiadas para gerar fora. */
export const PROMPTS_AUTORIA_EXTERNA = { '1.0': 'aula-completa.v1', '1.1': 'aula-completa.v1.1' } as const
export type VersaoAutoriaExterna = keyof typeof PROMPTS_AUTORIA_EXTERNA

/**
 * Normaliza o que o estudante colou/enviou, sem reescrever conteúdo: BOM, CRLF, espaços nas
 * pontas e a cerca que alguns chats colocam em volta do documento inteiro (```markdown … ```).
 */
export function normalizarAulaImportada(texto: string): { markdown: string; ajustes: string[] } {
  const ajustes: string[] = []
  let md = texto
  if (md.charCodeAt(0) === 0xfeff) {
    md = md.slice(1)
    ajustes.push('bom')
  }
  if (/\r\n?/.test(md)) {
    md = md.replace(/\r\n?/g, '\n')
    ajustes.push('quebras-de-linha')
  }
  md = md.trim()
  // só a cerca que envolve o documento inteiro: marcada como markdown/md, ou sem linguagem e com o
  // interior começando por um título (uma aula que começa e termina com blocos de código não casa)
  const cerca = /^(`{3,}|~{3,})[ \t]*(markdown|md)?[ \t]*\n([\s\S]*)\n\1[ \t]*$/i.exec(md)
  if (cerca && (cerca[2] || /^\s*#\s/.test(cerca[3]))) {
    md = cerca[3].trim()
    ajustes.push('cerca-externa')
  }
  return { markdown: md, ajustes }
}

export interface ProvenienciaAulaV2 {
  origem: 'gerada' | 'importada'
  /** Prompt que gerou (gerada) ou `importacao-externa`. */
  promptId: string | null
  /** Só importada: o que o estudante declarou (opcional, texto livre) e o briefing exportado, se houver. */
  origemDeclarada: string | null
  briefing: { promptId: string; sha256: string } | null
  sha256: string
}

/** Briefing exportado para gerar a aula fora (prompt integral + metadados de proveniência). */
export interface BriefingExternoV2 {
  prompt: string
  /** Documento para baixar: cabeçalho com os metadados + o prompt integral. */
  documento: string
  meta: {
    topico: string
    curriculoId: number
    curriculoUid: string
    curriculoVersao: number
    unidadeUid: string
    unidadeLocalId: string
    unidadeTitulo: string
    promptId: string
    promptVersao: string
    promptSha256: string
    briefingSha256: string
    geradoEm: string
  }
}
