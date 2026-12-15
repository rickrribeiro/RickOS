import { getSetting } from '../configuracoes'

/** Comando do Claude Code configurado pelo usuário (Configurações → IA; setting `claude_command`), ou `claude`. */
export async function comandoGlobalDoClaude(): Promise<string> {
  return (await getSetting('claude_command')) || 'claude'
}
