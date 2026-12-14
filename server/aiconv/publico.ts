import path from 'path'
import { findTranscript } from './transcripts'

/**
 * API pública do Prompt Runner (módulo `promptRunner`) para outros módulos do servidor: mover as conversas na fusão de
 * projetos (Projetos) e localizar o transcript de uma sessão do Claude Code (hook "onde parei"). O resto é dos canais
 * `conv:*`.
 */
export { reatribuirProjetoNaTransacao } from './repo'

/**
 * Transcript de uma sessão do Claude Code, localizado pelo id dentro das raízes autorizadas (`<config>/projects`, em
 * `~/.claude`, `~/.claude-*` e `$CLAUDE_CONFIG_DIR`). Devolve a raiz junto, para a leitura confinada a ela.
 */
export function localizarTranscript(sessionId: string): { raiz: string; arquivo: string } | null {
  const achado = findTranscript(sessionId)
  return achado ? { raiz: path.join(achado.configDir, 'projects'), arquivo: achado.file } : null
}
