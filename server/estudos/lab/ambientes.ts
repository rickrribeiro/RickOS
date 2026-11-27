import { execFile } from 'child_process'
import os from 'os'
import path from 'path'
import { buildPath } from '../../services/claude'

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
export const AMBIENTES: Ambiente[] = ['native', 'custom']

/** Features do Codex desligadas no custom (todas "stable" em `codex features list`, codex-cli 0.172). */
export const FEATURES_CODEX_DESLIGADAS = [
  'shell_tool',
  'plugins',
  'apps',
  'hooks',
  'sleep_tool',
  'tool_suggest',
  'image_generation',
  'browser_use',
  'computer_use',
  'in_app_browser',
  'goals',
  'skill_search'
]

export function argsCodexCustom(instrucoesBaseAbs: string, skillsDesligadas: string[]): string[] {
  const toml = (s: string): string => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
  return [
    '-c',
    `model_instructions_file=${toml(instrucoesBaseAbs)}`,
    '-c',
    'mcp_servers={}',
    ...FEATURES_CODEX_DESLIGADAS.flatMap((f) => ['--disable', f]),
    ...(skillsDesligadas.length ? ['-c', `skills.config=[${skillsDesligadas.map((p) => `{path=${toml(p)},enabled=false}`).join(',')}]`] : [])
  ]
}

export function argsClaude(ambiente: Ambiente, instrucoesBaseAbs: string | null, schema: Record<string, unknown> | null): string[] {
  const comum = ['--no-session-persistence', ...(schema ? ['--json-schema', JSON.stringify(schema)] : [])]
  if (ambiente === 'native') return comum
  if (!instrucoesBaseAbs) throw new Error('Ambiente custom exige instruções-base.')
  return ['--system-prompt-file', instrucoesBaseAbs, '--disable-slash-commands', '--setting-sources', '', ...comum]
}

export function rodar(bin: string, args: string[], opts: { cwd?: string; timeoutMs?: number } = {}): Promise<{ ok: boolean; out: string; err: string }> {
  return new Promise((resolve) => {
    execFile(bin, args, { cwd: opts.cwd, timeout: opts.timeoutMs ?? 60_000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, PATH: buildPath() } }, (e, out, err) =>
      resolve({ ok: !e, out: String(out), err: String(err) })
    )
  })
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

/**
 * Reconstrói a entrada visível ao modelo para a MESMA configuração (modelo, effort, sandbox, cwd,
 * flags), sem chamar o modelo. Não é interceptação da requisição HTTP.
 */
export async function promptInputCodex(bin: string, opts: { modelo: string; effort: string; configArgs: string[]; cwd: string; prompt: string }): Promise<unknown[] | null> {
  const args = [
    'debug',
    'prompt-input',
    '-c',
    'sandbox_mode="read-only"',
    ...(opts.modelo ? ['-c', `model="${opts.modelo}"`] : []),
    ...(opts.effort ? ['-c', `model_reasoning_effort="${opts.effort}"`] : []),
    ...opts.configArgs,
    opts.prompt
  ]
  const r = await rodar(bin, args, { cwd: opts.cwd })
  if (!r.ok) return null
  try {
    return JSON.parse(r.out) as unknown[]
  } catch {
    return null
  }
}

/** Skills que o Codex listaria neste diretório (para desligar cada uma no custom). */
export async function skillsDoCodex(bin: string, cwd: string): Promise<string[]> {
  const itens = await promptInputCodex(bin, { modelo: '', effort: '', configArgs: [], cwd, prompt: '.' })
  const txt = (itens ?? []).map((x) => JSON.stringify(x)).join('\n')
  const bloco = (itens ?? []).map((x) => (x as { content?: { text?: string }[] }).content?.[0]?.text ?? '').find((t) => t.includes('<skills_instructions>')) ?? ''
  const raizes = new Map<string, string>()
  for (const m of bloco.matchAll(/- `(r\d+)` = `([^`]+)`/g)) raizes.set(m[1], m[2].replace(/^~(?=\/)/, os.homedir()))
  const arquivos = [...bloco.matchAll(/\(file: (r\d+)\/([^)]+)\)/g)].map((m) => (raizes.has(m[1]) ? path.join(raizes.get(m[1])!, m[2]) : null)).filter((x): x is string => !!x)
  return txt ? [...new Set(arquivos)] : []
}
