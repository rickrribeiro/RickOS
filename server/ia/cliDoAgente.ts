import fs from 'fs'
import os from 'os'
import path from 'path'
import { dataDir } from '../config'
import { confirmadoLocalmente } from '../confirmacaoLocal'
import { tt } from '../i18n'
import { ambienteMinimo } from '../processos'

/**
 * Programa e ambiente dos CLIs de agente (Claude Code, Codex), comum ao gateway de IA, ao Prompt Runner, às delegações
 * e aos limites de uso (Fase 6B.0). Substitui o antigo fallback `$SHELL -ilc` (que rodava os arquivos de
 * inicialização do shell do usuário e resolvia qualquer alias):
 *
 *  - nome simples (`claude`, `codex`, `claude-beta`): procurado como executável no PATH ampliado (`buildPath`);
 *  - convenção de alias de outra conta `claude-<nome>` sem executável com esse nome: vira `claude` com
 *    `CLAUDE_CONFIG_DIR=~/.claude-<nome>`, se essa pasta existe e é do usuário (o modo de autenticação que o alias fazia);
 *  - caminho absoluto: arquivo regular executável, do usuário ou do root, sem escrita para grupo/outros, fora da pasta
 *    de dados do rickOS;
 *  - qualquer valor diferente do padrão (`claude`/`codex`) só vale se foi confirmado NESTE computador
 *    (`confirmacaoLocal.ts`): um valor gravado por cliente remoto, inclusive antigo, é recusado com mensagem.
 *
 * O ambiente é mínimo (`ambienteMinimo`): básicas + as variáveis de autenticação, proxy e certificados do fornecedor,
 * por nome ou prefixo. Nada de herdar o `process.env` inteiro (tokens de outros serviços, RICKOS_*).
 */
export type MotorCli = 'claude' | 'codex'

/** Lugares comuns dos CLIs além do PATH do processo (apps de interface gráfica herdam um PATH curto). */
export function buildPath(): string {
  const home = os.homedir()
  const extra = ['/usr/local/bin', '/opt/homebrew/bin', '/usr/bin', path.join(home, '.claude', 'local'), path.join(home, '.npm-global', 'bin'), path.join(home, '.local', 'bin'), ...binsDoNvm(home)]
  return [process.env.PATH || '', ...extra].join(path.delimiter)
}

/**
 * `bin/` de cada Node do nvm, da versão mais nova para a mais antiga. O Stable roda por LaunchAgent, sem o PATH do
 * terminal: um CLI instalado com `npm i -g` (o `codex`, por exemplo) só fica nessas pastas.
 */
function binsDoNvm(home: string): string[] {
  const base = path.join(process.env.NVM_DIR || path.join(home, '.nvm'), 'versions', 'node')
  let versoes: string[]
  try {
    versoes = fs.readdirSync(base).filter((v) => /^v\d+\.\d+\.\d+$/.test(v))
  } catch {
    return []
  }
  const num = (v: string): number[] => v.slice(1).split('.').map(Number)
  versoes.sort((a, b) => {
    const [x, y] = [num(a), num(b)]
    return y[0] - x[0] || y[1] - x[1] || y[2] - x[2]
  })
  return versoes.map((v) => path.join(base, v, 'bin'))
}

export class ErroDeCli extends Error {
  constructor(
    message: string,
    public readonly tipo: 'invalido' | 'nao-confirmado' | 'nao-encontrado' | 'pasta-de-config'
  ) {
    super(message)
    this.name = 'ErroDeCli'
  }
}

export interface CliResolvido {
  programa: string
  /** Variáveis fixas que o CLI precisa (CLAUDE_CONFIG_DIR da conta). */
  env: Record<string, string>
}

const NOME = /^[A-Za-z0-9_.-]+$/
const ALIAS_DE_CONTA = /^claude-([A-Za-z0-9_-]+)$/

const COMUNS = ['HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'no_proxy', 'ALL_PROXY', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE', 'SSL_CERT_DIR', 'SHELL', 'TERM', 'SSH_AUTH_SOCK', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME', 'RICKOS_LAB_*']
/** Por nome ou prefixo (`*`): autenticação e configuração documentadas de cada fornecedor. */
export const HERDADAS: Record<MotorCli, readonly string[]> = {
  claude: [...COMUNS, 'ANTHROPIC_*', 'CLAUDE_CODE_*', 'CLAUDE_CONFIG_DIR', 'DISABLE_*', 'MCP_*', 'AWS_*', 'GOOGLE_APPLICATION_CREDENTIALS', 'CLOUD_ML_REGION', 'VERTEX_REGION_*'],
  codex: [...COMUNS, 'OPENAI_*', 'CODEX_*', 'AZURE_OPENAI_*']
}

/** Nomes do `process.env` que casam com a lista (prefixos com `*`). */
export function herdaveis(lista: readonly string[]): string[] {
  const nomes = Object.keys(process.env)
  return lista.flatMap((x) => (x.endsWith('*') ? nomes.filter((n) => n.startsWith(x.slice(0, -1))) : [x]))
}

export function ambienteDoAgente(motor: MotorCli, fixas: Record<string, string> = {}): NodeJS.ProcessEnv {
  return ambienteMinimo({ PATH: buildPath(), RICKOS_CLAUDE_RUN: '1', ...fixas }, herdaveis(HERDADAS[motor]))
}

const uid = (): number | null => (typeof process.getuid === 'function' ? process.getuid() : null)

function executavelConfiavel(arquivo: string): boolean {
  try {
    const real = fs.realpathSync.native(arquivo)
    const st = fs.statSync(real)
    if (!st.isFile()) return false
    if (process.platform === 'win32') return true
    if ((st.mode & 0o111) === 0 || (st.mode & 0o022) !== 0) return false
    const u = uid()
    if (u !== null && st.uid !== u && st.uid !== 0) return false
    const dados = fs.existsSync(dataDir()) ? fs.realpathSync.native(dataDir()) : dataDir()
    const rel = path.relative(dados, real)
    return !(rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)))
  } catch {
    return false
  }
}

function noPath(nome: string): string | null {
  const exts = process.platform === 'win32' ? ['', '.exe', '.cmd'] : ['']
  for (const dir of buildPath().split(path.delimiter).filter(Boolean)) {
    for (const e of exts) {
      const f = path.join(dir, nome + e)
      if (fs.existsSync(f) && executavelConfiavel(f)) return f
    }
  }
  return null
}

/**
 * Pasta de configuração do Claude (`CLAUDE_CONFIG_DIR`): só `~/.claude` ou `~/.claude-<nome>` existentes, do usuário.
 * Uma pasta de configuração define hooks e permissões do agente: apontar para outra seria rodar a configuração de
 * quem a escreveu. `null`/vazio = padrão (sem variável).
 */
export function pastaDeConfigDoClaude(dir: string | null | undefined): string | null {
  const v = (dir ?? '').trim()
  if (!v) return null
  const home = os.homedir()
  const abs = path.resolve(v.replace(/^~(?=\/|$)/, home))
  const recusa = (): ErroDeCli => new ErroDeCli(tt('services.pastaDeConfigRecusada'), 'pasta-de-config')
  let real: string
  try {
    real = fs.realpathSync.native(abs)
  } catch {
    throw recusa()
  }
  const homeReal = fs.realpathSync.native(home)
  if (path.dirname(real) !== homeReal || !/^\.claude(-[A-Za-z0-9_-]+)?$/.test(path.basename(real))) throw recusa()
  const st = fs.statSync(real)
  const u = uid()
  if (!st.isDirectory() || (u !== null && st.uid !== u)) throw recusa()
  return real
}

/** Programa e variáveis do CLI. Lança `ErroDeCli` (mensagem traduzida) se o valor for inválido ou não confirmado. */
export async function resolverCli(motor: MotorCli, comando: string | null | undefined): Promise<CliResolvido> {
  const valor = (comando ?? '').trim() || motor
  if (valor !== motor && !(await confirmadoLocalmente('comando-de-agente', valor))) throw new ErroDeCli(tt('services.comandoNaoConfirmado', { comando: valor }), 'nao-confirmado')
  if (path.isAbsolute(valor)) {
    if (!executavelConfiavel(valor)) throw new ErroDeCli(tt('services.comandoRecusado', { comando: valor }), 'invalido')
    return { programa: fs.realpathSync.native(valor), env: {} }
  }
  if (!NOME.test(valor)) throw new ErroDeCli(tt('services.comandoRecusado', { comando: valor }), 'invalido')
  const achado = noPath(valor)
  if (achado) return { programa: achado, env: {} }
  const conta = motor === 'claude' ? ALIAS_DE_CONTA.exec(valor) : null
  if (conta) {
    const base = noPath('claude')
    let config: string | null = null
    try {
      config = pastaDeConfigDoClaude(path.join(os.homedir(), `.claude-${conta[1]}`))
    } catch {
      config = null
    }
    if (base && config) return { programa: base, env: { CLAUDE_CONFIG_DIR: config } }
  }
  throw new ErroDeCli(tt('services.comandoNaoEncontrado', { comando: valor }), 'nao-encontrado')
}
