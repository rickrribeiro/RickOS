import path from 'path'
import { findTranscript } from './transcripts'

/**
 * API pública do Prompt Runner (módulo `promptRunner`) para outros módulos do servidor: mover as conversas na fusão de
 * projetos (Projetos) e localizar o transcript de uma sessão do Claude Code (hook "onde parei"). O resto é dos canais
 * `conv:*`.
 */
export { reatribuirProjetoNaTransacao } from './repo'

/** Worktrees de workspace (vários repositórios) para as delegações de Projetos. */
export { createWorkspaceWorktree, readWorkspaceManifest, removeWorkspaceWorktree } from './git'

/**
 * Transcript de uma sessão do Claude Code, localizado pelo id dentro das raízes autorizadas (`<config>/projects`, em
 * `~/.claude`, `~/.claude-*` e `$CLAUDE_CONFIG_DIR`). Devolve a raiz junto, para a leitura confinada a ela.
 */
export function localizarTranscript(sessionId: string): { raiz: string; arquivo: string } | null {
  const achado = findTranscript(sessionId)
  return achado ? { raiz: path.join(achado.configDir, 'projects'), arquivo: achado.file } : null
}

/**
 * Mensagem escrita por uma PESSOA a uma conversa (ex.: a resposta registrada na Central de Decisões), com as mesmas
 * regras de `conv:send`: fila se a conversa está rodando; pedida de fora deste computador = turno remoto.
 */
export async function enviarMensagemDaPessoa(conversaId: string, texto: string): Promise<void> {
  const { sendMessage } = await import('./runner')
  await sendMessage(conversaId, texto)
}
