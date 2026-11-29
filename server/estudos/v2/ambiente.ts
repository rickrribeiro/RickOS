import fs from 'fs'
import os from 'os'
import path from 'path'
import { execFile } from 'child_process'
import { dataDir } from '../../config'
import { buildPath } from '../../services/claude'

/**
 * Ambiente CUSTOM de execução do Codex, o mesmo validado no laboratório (R2/R3) e usado pelas
 * chamadas v2: instruções-base neutras (`model_instructions_file`), MCP vazio, ferramentas/plugins
 * desligados, skills tiradas do catálogo e busca na web desabilitada. Só mecanismos oficiais, por
 * argumento de execução: nenhuma configuração global do Codex é alterada. O laboratório reexporta
 * estas funções (lab/ambientes.ts).
 */
export const AMBIENTE_V2 = 'codex-custom-neutra-v1-sem-busca'

/** Texto idêntico a shared/prompts/estudos/v2/fontes/instrucoes-base/neutra-v1.md (o teste confere). */
export const INSTRUCOES_BASE_NEUTRA = 'Você é um assistente de IA de uso geral.\nSiga as instruções da mensagem do usuário e responda diretamente a ela.\n'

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

export function rodar(bin: string, args: string[], opts: { cwd?: string; timeoutMs?: number } = {}): Promise<{ ok: boolean; out: string; err: string }> {
  return new Promise((resolve) => {
    execFile(bin, args, { cwd: opts.cwd, timeout: opts.timeoutMs ?? 60_000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, PATH: buildPath() } }, (e, out, err) =>
      resolve({ ok: !e, out: String(out), err: String(err) })
    )
  })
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

let skillsCache: { quando: number; lista: string[] } | null = null

/** Diretório vazio (o Codex não tem o que ler além do contexto enviado) e o arquivo de instruções-base. */
export function diretoriosV2(): { cwd: string; instrucoes: string } {
  const base = path.join(dataDir(), 'estudos', 'v2')
  const cwd = path.join(base, 'codex-vazio')
  fs.mkdirSync(cwd, { recursive: true })
  const instrucoes = path.join(base, 'instrucoes-base-neutra-v1.md')
  if (!fs.existsSync(instrucoes) || fs.readFileSync(instrucoes, 'utf8') !== INSTRUCOES_BASE_NEUTRA) fs.writeFileSync(instrucoes, INSTRUCOES_BASE_NEUTRA)
  return { cwd, instrucoes }
}

/** Argumentos do ambiente custom para o Codex (skills descobertas uma vez por processo, com validade de 1 h). */
export async function argsAmbienteV2(bin = 'codex'): Promise<{ args: string[]; cwd: string }> {
  const { cwd, instrucoes } = diretoriosV2()
  if (!skillsCache || Date.now() - skillsCache.quando > 3_600_000) {
    let lista: string[] = []
    try {
      // testes com motor falso não executam o CLI real
      if (process.env.RICKOS_ESTUDOS_V2_SEM_DESCOBERTA !== '1') lista = await skillsDoCodex(bin, cwd)
    } catch { /* sem descoberta: segue sem desligar skills (registrado no run pelo ambiente) */ }
    skillsCache = { quando: Date.now(), lista }
  }
  return { args: [...argsCodexCustom(instrucoes, skillsCache.lista), '-c', 'web_search="disabled"'], cwd }
}

