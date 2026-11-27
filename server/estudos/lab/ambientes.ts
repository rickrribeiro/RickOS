
/**
 * Perfis de AMBIENTE de execução (o que o motor injeta antes do prompt):
 *  - native: o motor como o app usa hoje (sem nenhuma flag a mais);
 *  - custom: instruções-base próprias + o mínimo de contexto de programação, SÓ com mecanismos
 *    oficiais de cada CLI. Proteções obrigatórias ficam (sandbox read-only do Codex; nenhuma
 *    ferramenta no Claude Code). Nenhuma configuração global é alterada: tudo vai por argumento.
 *
 * Codex (`codex exec`): `-c model_instructions_file=<arquivo>` troca as instruções-base ("You are
 * Codex…"); `-c mcp_servers={}` remove os MCPs; `--disable <feature>` desliga ferramentas/plugins;
 * `-c skills.config=[{path, enabled=false}]` tira cada skill do catálogo. O que sobra (ferramentas
 * de orquestração, papel multiagente, environment_context) é registrado em cada execução.
 *
 * Claude Code (`claude -p`): `--system-prompt-file` SUBSTITUI o system prompt padrão (diferente do
 * `--append-system-prompt` da produção); `--tools ""` + `--strict-mcp-config` (o motor já põe com
 * ferramentas 'nenhuma'); `--disable-slash-commands` (skills/comandos); `--setting-sources ""`
 * (não carrega settings de usuário/projeto: hooks, plugins); `--no-session-persistence`.
 * `--bare` NÃO é usado: exige ANTHROPIC_API_KEY (não usa o login da assinatura).
 */
export type Ambiente = 'native' | 'custom'
// Peças do ambiente custom compartilhadas com a produção do v2 (server/estudos/v2/ambiente.ts)
export { FEATURES_CODEX_DESLIGADAS, argsCodexCustom, rodar, promptInputCodex, skillsDoCodex } from '../v2/ambiente'
import { rodar } from '../v2/ambiente'
export const AMBIENTES: Ambiente[] = ['native', 'custom']

export function argsClaude(ambiente: Ambiente, instrucoesBaseAbs: string | null, schema: Record<string, unknown> | null): string[] {
  const comum = ['--no-session-persistence', ...(schema ? ['--json-schema', JSON.stringify(schema)] : [])]
  if (ambiente === 'native') return comum
  if (!instrucoesBaseAbs) throw new Error('Ambiente custom exige instruções-base.')
  return ['--system-prompt-file', instrucoesBaseAbs, '--disable-slash-commands', '--setting-sources', '', ...comum]
}

/** Caminho absoluto do binário real (o wrapper de captura chama este). */
export async function binarioReal(nome: 'codex' | 'claude'): Promise<string> {
  const r = await rodar('/usr/bin/which', [nome])
  const p = r.out.trim().split('\n')[0]
  if (!r.ok || !p) throw new Error(`Não achei o binário "${nome}" no PATH.`)
  return p
}

export async function versaoCli(bin: string): Promise<string> {
  const r = await rodar(bin, ['--version'])
  return (r.out || r.err).trim().split('\n').filter((l) => !/command not found/.test(l)).pop() ?? '?'
}

export interface Camada {
  tipo: string
  papel: string | null
  caracteres: number
  inicio: string
}

/** Resumo das camadas de um `codex debug prompt-input` (o que o modelo vê, sem enviar nada). */
export function camadasCodex(itens: unknown[]): Camada[] {
  return itens.map((x) => {
    const it = x as { type?: string; role?: string; content?: { text?: string }[]; tools?: unknown[] }
    const s = JSON.stringify(x)
    const txt = it.content?.[0]?.text ?? (it.tools ? `ferramentas: ${nomesFerramentas(it.tools).join(', ')}` : '')
    return { tipo: it.type ?? '?', papel: it.role ?? null, caracteres: s.length, inicio: txt.replace(/\s+/g, ' ').slice(0, 90) }
  })
}

function nomesFerramentas(ts: unknown[]): string[] {
  const out: string[] = []
  for (const t of ts as { name?: string; tools?: unknown[] }[]) {
    if (t.tools) out.push(...nomesFerramentas(t.tools).map((n) => `${t.name}.${n}`))
    else if (t.name) out.push(t.name)
  }
  return out
}

/** Args de config (`-c`, `--disable`) que valem também para `codex debug prompt-input`. */
export function argsDeConfig(args: string[]): string[] {
  const out: string[] = []
  for (let i = 0; i < args.length; i++) {
    if ((args[i] === '-c' || args[i] === '--disable' || args[i] === '--enable') && i + 1 < args.length) out.push(args[i], args[++i])
  }
  return out
}

