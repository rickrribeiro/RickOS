import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { EstadoDoArquivoDeHook, HooksDoProjeto } from '../../shared/decisoes/contrato'
import { tt } from '../i18n'
import { pastaDoProjeto } from '../projetos/publico'
import { exigirChamadaLocal } from '../seguranca'
import { MARCA_DO_HOOK, ativarCredenciais, credenciaisAtivas, hooksDaCentral, type EntradaDeHook } from './credenciais'

/**
 * Hooks da Central na pasta de um projeto (botão em Projetos → Código). Junta-se ao que já existe nos arquivos de
 * PROJETO (nunca na configuração global do agente) e só mexe nas entradas com a marca da Central:
 *   Claude Code  <pasta>/.claude/settings.local.json
 *   Codex        <pasta>/.codex/hooks.json   (o Codex pede a revisão de confiança em /hooks; nada é forçado)
 * Os dois arquivos levam caminhos absolutos da pasta de dados: entram em `.git/info/exclude` (local, nunca
 * versionado) e, se já forem versionados pelo repositório, a instalação é recusada para aquele arquivo.
 */

const ARQUIVOS: Record<'claude' | 'codex', string> = { claude: path.join('.claude', 'settings.local.json'), codex: path.join('.codex', 'hooks.json') }
const MOTORES_DE_PROJETO = Object.keys(ARQUIVOS) as ('claude' | 'codex')[]

type Configuracao = { hooks?: Record<string, EntradaDeHook[]> } & Record<string, unknown>

const nossa = (e: EntradaDeHook): boolean => !!e.hooks?.some((h) => typeof h.command === 'string' && h.command.includes(MARCA_DO_HOOK))

function ler(arq: string): Configuracao | 'invalido' {
  if (!fs.existsSync(arq)) return {}
  const bruto = fs.readFileSync(arq, 'utf8').trim()
  if (!bruto) return {}
  try {
    const x: unknown = JSON.parse(bruto)
    return x && typeof x === 'object' && !Array.isArray(x) ? (x as Configuracao) : 'invalido'
  } catch {
    return 'invalido'
  }
}

function gravar(arq: string, cfg: Configuracao): void {
  fs.mkdirSync(path.dirname(arq), { recursive: true })
  const tmp = `${arq}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2) + '\n')
  fs.renameSync(tmp, arq)
}

/** Raiz git da pasta (null fora de repositório). */
function raizGit(dir: string): string | null {
  try {
    return execFileSync('git', ['-C', dir, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null
  } catch {
    return null
  }
}

function versionado(dir: string, rel: string): boolean {
  try {
    return execFileSync('git', ['-C', dir, 'ls-files', '--', rel], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() !== ''
  } catch {
    return false
  }
}

/** Acrescenta os arquivos ao `.git/info/exclude` do repositório (vale também para worktrees: o exclude é comum). */
function excluirDoGit(dir: string, rels: string[]): void {
  const raiz = raizGit(dir)
  if (!raiz) return
  let arq: string
  try {
    arq = path.resolve(dir, execFileSync('git', ['-C', dir, 'rev-parse', '--git-path', 'info/exclude'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim())
  } catch {
    return
  }
  const linhas = rels.map((r) => '/' + path.relative(raiz, path.join(dir, r)).split(path.sep).join('/'))
  const atual = fs.existsSync(arq) ? fs.readFileSync(arq, 'utf8') : ''
  const faltam = linhas.filter((l) => !atual.split('\n').includes(l))
  if (!faltam.length) return
  fs.mkdirSync(path.dirname(arq), { recursive: true })
  fs.appendFileSync(arq, (atual && !atual.endsWith('\n') ? '\n' : '') + '# rickOS: hooks da Central de Decisões (caminhos locais)\n' + faltam.join('\n') + '\n')
}

function estadoDe(dir: string, motor: 'claude' | 'codex'): EstadoDoArquivoDeHook {
  const cfg = ler(path.join(dir, ARQUIVOS[motor]))
  if (cfg === 'invalido') return 'invalido'
  const instalado = Object.values(cfg.hooks ?? {}).some((l) => Array.isArray(l) && l.some(nossa))
  if (instalado) return 'instalado'
  return versionado(dir, ARQUIVOS[motor]) ? 'versionado' : 'ausente'
}

async function pastaOuErro(projetoId: number): Promise<string> {
  const dir = await pastaDoProjeto(projetoId)
  if (!dir) throw new Error(tt('decisoes.projetoSemPasta'))
  return dir
}

export async function hooksDoProjeto(projetoId: number): Promise<HooksDoProjeto> {
  exigirChamadaLocal('hooks da Central de Decisões')
  const dir = await pastaDoProjeto(projetoId)
  if (!dir) return { pasta: null, centralAtiva: credenciaisAtivas(), claude: 'ausente', codex: 'ausente' }
  return { pasta: dir, centralAtiva: credenciaisAtivas(), claude: estadoDe(dir, 'claude'), codex: estadoDe(dir, 'codex') }
}

/** Instala (ou atualiza) os hooks da Central no projeto; ativa as credenciais se ainda não estiverem ativas. */
export async function configurarProjeto(projetoId: number): Promise<HooksDoProjeto> {
  exigirChamadaLocal('hooks da Central de Decisões')
  const dir = await pastaOuErro(projetoId)
  if (!credenciaisAtivas()) await ativarCredenciais()
  const gravados: string[] = []
  for (const motor of MOTORES_DE_PROJETO) {
    const arq = path.join(dir, ARQUIVOS[motor])
    const cfg = ler(arq)
    if (cfg === 'invalido') continue // nunca sobrescreve o arquivo do usuário
    if (versionado(dir, ARQUIVOS[motor])) continue // caminhos absolutos não podem ir para um commit
    const hooks: Record<string, EntradaDeHook[]> = {}
    for (const [evento, lista] of Object.entries(cfg.hooks ?? {})) {
      const resto = Array.isArray(lista) ? lista.filter((e) => !nossa(e)) : lista
      if (!Array.isArray(resto) || resto.length) hooks[evento] = resto
    }
    for (const [evento, lista] of Object.entries(hooksDaCentral(motor))) hooks[evento] = [...(hooks[evento] ?? []), ...lista]
    gravar(arq, { ...cfg, hooks })
    gravados.push(ARQUIVOS[motor])
  }
  if (gravados.length) excluirDoGit(dir, gravados)
  return hooksDoProjeto(projetoId)
}

/** Tira só as entradas da Central dos arquivos do projeto; apaga o arquivo se ele ficar vazio. */
export async function removerDoProjeto(projetoId: number): Promise<HooksDoProjeto> {
  exigirChamadaLocal('hooks da Central de Decisões')
  const dir = await pastaOuErro(projetoId)
  for (const motor of MOTORES_DE_PROJETO) {
    const arq = path.join(dir, ARQUIVOS[motor])
    const cfg = ler(arq)
    if (cfg === 'invalido' || !cfg.hooks) continue
    const hooks: Record<string, EntradaDeHook[]> = {}
    for (const [evento, lista] of Object.entries(cfg.hooks)) {
      const resto = Array.isArray(lista) ? lista.filter((e) => !nossa(e)) : lista
      if (!Array.isArray(resto) || resto.length) hooks[evento] = resto
    }
    const novo: Configuracao = { ...cfg, hooks }
    if (!Object.keys(hooks).length) delete novo.hooks
    if (Object.keys(novo).length) gravar(arq, novo)
    else fs.rmSync(arq, { force: true })
  }
  return hooksDoProjeto(projetoId)
}
