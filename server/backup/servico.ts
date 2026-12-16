/**
 * Backup completo do rickOS: captura consistente (captura.ts) → restic (restic.ts) → confirmação no destino.
 *
 * Configuração em `<dados>/backup/config.json` (sem senha; ver docs/operacao/backup.md) e estado em
 * `<dados>/backup/estado.json` (última tentativa, último sucesso, erro sanitizado). Garantias:
 *  - uma execução por vez (trava `backup/execucao.lock`, a mesma implementação da trava do banco);
 *  - o servidor só fica bloqueado durante a captura síncrona; o envio roda com o servidor livre;
 *  - sucesso só depois que o restic informa o snapshot E ele aparece na listagem do repositório com o número
 *    de arquivos esperado;
 *  - destino indisponível: falha registrada e notificada, o app segue funcionando, sem retentativa até o
 *    próximo intervalo; nada fica bloqueado indefinidamente (tempo limite do restic);
 *  - o staging (700, fora da pasta de dados) é sempre removido — só o desta execução.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { infoBuild } from '../build'
import { ambiente, dataDir } from '../config'
import { capturarBancoPara } from '../database/db'
import { conexao } from '../database/sql'
import { adquirirTrava, liberarTrava } from '../database/trava'
import { capturar, verificarRestaurado, type Manifesto } from './captura'
import { aplicarRetencao, copiar, enviar, ErroRestic, restaurar, snapshots, verificar, type ConfigRestic, type FonteDaSenha, type Retencao } from './restic'

export interface ConfigBackup {
  formato: 1
  ativo: boolean
  restic: ConfigRestic
  /** Backup agendado a cada N horas (0 = só manual). */
  intervaloHoras: number
  retencao: Retencao & { automatica: boolean }
  /** Pasta onde o staging é criado (padrão: temporário do sistema). Nunca dentro da pasta de dados. */
  staging?: string | null
  aceitarLinksExternos?: boolean
  /** Roda `restic check` depois de cada backup (estrutura do repositório). */
  verificarAposBackup?: boolean
  /**
   * Cópia fora do Mac (ex.: `rclone:<remote>:rickos-restic`): depois de cada backup agendado ou manual, os snapshots
   * que faltam vão do repositório local para este por `restic copy`. Senha: a do local, se omitida. Sem retenção
   * no remoto (nada é apagado lá); falha na cópia não invalida o backup local.
   */
  remoto?: { ativo: boolean; repositorio: string; senha?: FonteDaSenha }
}

export interface Tentativa {
  quando: string
  motivo: string
  ok: boolean
  duracaoMs: number
  bloqueioMs?: number
  snapshot?: string
  arquivos?: number
  erro?: string
  avisos?: string[]
}

export interface OperacaoRemota {
  quando: string
  ok: boolean
  duracaoMs: number
  snapshot?: string
  arquivos?: number
  schema?: number | null
  erro?: string
}

export interface EstadoBackup {
  ultimaTentativa: Tentativa | null
  ultimoSucesso: Tentativa | null
  /** Última cópia para o repositório remoto. */
  ultimaCopiaRemota?: OperacaoRemota | null
  /** Última restauração de teste a partir do remoto (`provarRemoto`). */
  ultimaProvaRemota?: OperacaoRemota | null
}

export type MotivoBackup = 'manual' | 'agendado' | 'pre-atualizacao' | 'pre-operacao'

const pastaBackup = (): string => path.join(dataDir(), 'backup')
const arqConfig = (): string => path.join(pastaBackup(), 'config.json')
const arqEstado = (): string => path.join(pastaBackup(), 'estado.json')

export function lerConfig(): ConfigBackup | null {
  try {
    const c = JSON.parse(fs.readFileSync(arqConfig(), 'utf8')) as ConfigBackup
    if (c.formato !== 1 || !c.restic?.repositorio || !c.restic?.senha) throw new Error('formato')
    return c
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw new Error('[rickOS] backup/config.json inválido; corrija-o (ver docs/operacao/backup.md).')
  }
}

export function lerEstado(): EstadoBackup {
  try {
    return JSON.parse(fs.readFileSync(arqEstado(), 'utf8')) as EstadoBackup
  } catch {
    return { ultimaTentativa: null, ultimoSucesso: null }
  }
}

function gravarEstado(t: Tentativa): EstadoBackup {
  const e = lerEstado()
  e.ultimaTentativa = t
  if (t.ok) e.ultimoSucesso = t
  return gravar(e)
}

function gravar(e: EstadoBackup): EstadoBackup {
  fs.mkdirSync(pastaBackup(), { recursive: true, mode: 0o700 })
  const tmp = `${arqEstado()}.tmp-${process.pid}`
  fs.writeFileSync(tmp, JSON.stringify(e, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, arqEstado())
  return e
}

/** Mensagem de erro segura para estado, log e notificação (sem caminhos privados nem segredos). */
function erroSeguro(e: unknown, c: ConfigBackup | null): string {
  let m = e instanceof Error ? e.message : String(e)
  if (c) m = m.split(c.restic.repositorio).join('<REPOSITORIO>')
  if (c?.remoto?.repositorio) m = m.split(c.remoto.repositorio).join('<REMOTO>')
  m = m.split(dataDir()).join('<DADOS>').split(os.homedir()).join('~')
  return m.replace(/^\[rickOS\] /, '').slice(0, 500)
}

let emExecucao = false
let aoFalhar: ((t: Tentativa) => void) | null = null
/** Quem avisa o usuário de uma falha (o servidor liga a notificação; testes/CLI podem não ligar). */
export function definirAvisoDeFalha(f: ((t: Tentativa) => void) | null): void {
  aoFalhar = f
}

export interface Resultado {
  tentativa: Tentativa
  manifesto?: Manifesto
}

/** Executa um backup completo. Nunca lança: o resultado (e o estado gravado) diz se deu certo. */
export async function executarBackup(motivo: MotivoBackup, opts: { config?: ConfigBackup; preservar?: boolean } = {}): Promise<Resultado> {
  const inicio = Date.now()
  const quando = new Date().toISOString()
  let config: ConfigBackup | null = null
  const falha = (e: unknown, extra: Partial<Tentativa> = {}): Resultado => {
    const t: Tentativa = { quando, motivo, ok: false, duracaoMs: Date.now() - inicio, erro: erroSeguro(e, config), ...extra }
    try {
      gravarEstado(t)
    } catch {
      /* sem estado gravável: a falha ainda é devolvida e avisada */
    }
    console.error(`[rickOS] backup (${motivo}) falhou: ${t.erro}`)
    try {
      aoFalhar?.(t)
    } catch {
      /* aviso nunca derruba o backup */
    }
    return { tentativa: t }
  }
  if (emExecucao) return falha(new Error('outro backup já está em andamento'))
  emExecucao = true
  const trava = path.join(pastaBackup(), 'execucao')
  let travado = false
  let staging: string | null = null
  try {
    config = opts.config ?? lerConfig()
    if (!config) return falha(new Error('backup não configurado (backup/config.json ausente)'))
    fs.mkdirSync(pastaBackup(), { recursive: true, mode: 0o700 })
    adquirirTrava(trava) // outro PROCESSO fazendo backup da mesma pasta → recusa
    travado = true
    const raizStaging = config.staging || os.tmpdir()
    const dados = fs.realpathSync(dataDir())
    if (fs.realpathSync(raizStaging).startsWith(dados + path.sep)) return falha(new Error('o staging não pode ficar dentro da pasta de dados'))
    const id = `${quando.replace(/[-:]/g, '').replace(/\..*/, '')}-${crypto.randomBytes(3).toString('hex')}`
    staging = fs.mkdtempSync(path.join(raizStaging, `rickos-backup-${id}-`))
    fs.chmodSync(staging, 0o700)

    await conexao() // banco aberto antes da captura
    const b = infoBuild()
    const manifesto = await capturar({
      raiz: dataDir(),
      staging,
      id,
      capturarBanco: capturarBancoPara,
      identidade: { versao: b.versao, commit: b.commit, origem: b.origem, ambiente: ambiente() },
      aceitarLinksExternos: config.aceitarLinksExternos
    })
    const tags = ['rickos', `id:${id}`, `motivo:${motivo}`, ...(opts.preservar || motivo === 'pre-atualizacao' || motivo === 'pre-operacao' ? ['preservar'] : [])]
    const resumo = await enviar(config.restic, staging, tags)
    // confirmação no destino: o snapshot existe e tem todos os arquivos (componentes + 3 de metadados)
    const lista = await snapshots(config.restic, [`id:${id}`])
    const esperado = manifesto.componentes.length + 3
    if (lista.length !== 1 || !lista[0].id.startsWith(resumo.snapshotId.slice(0, 8))) return falha(new Error('o snapshot enviado não aparece no repositório'), { bloqueioMs: manifesto.bloqueioMs })
    if (resumo.arquivosProcessados !== esperado) return falha(new Error(`o restic processou ${resumo.arquivosProcessados} arquivo(s); o esperado era ${esperado}`), { bloqueioMs: manifesto.bloqueioMs })
    const avisos = [...manifesto.avisos]
    if (config.verificarAposBackup) await verificar(config.restic)
    if (config.retencao?.automatica) {
      try {
        await aplicarRetencao(config.restic, config.retencao)
      } catch (e) {
        avisos.push(`retenção não aplicada: ${erroSeguro(e, config)}`)
      }
    }
    const t: Tentativa = { quando, motivo, ok: true, duracaoMs: Date.now() - inicio, bloqueioMs: manifesto.bloqueioMs, snapshot: resumo.snapshotId.slice(0, 8), arquivos: resumo.arquivosProcessados, avisos }
    gravarEstado(t)
    // pré-atualização/pré-operação não esperam a rede: o próximo backup agendado leva esses snapshots junto
    if (config.remoto?.ativo && (motivo === 'agendado' || motivo === 'manual')) {
      const c = await copiarRemoto(config, `id:${id}`)
      if (!c.ok) avisarFalhaRemota(quando, c, config)
    }
    return { tentativa: t, manifesto }
  } catch (e) {
    return falha(e instanceof ErroRestic ? e : e)
  } finally {
    if (staging) fs.rmSync(staging, { recursive: true, force: true })
    if (travado) liberarTrava(trava)
    emExecucao = false
  }
}

// ── Cópia remota ───────────────────────────────────────────────────────────────────────────────────────────────

/** Configuração do restic para o repositório remoto (senha do local, se não houver uma própria). */
export function resticRemoto(c: ConfigBackup): ConfigRestic {
  if (!c.remoto?.repositorio) throw new Error('backup remoto não configurado (remoto.repositorio em backup/config.json)')
  return { ...c.restic, repositorio: c.remoto.repositorio, senha: c.remoto.senha ?? c.restic.senha }
}

function registrarRemoto(campo: 'ultimaCopiaRemota' | 'ultimaProvaRemota', op: OperacaoRemota): OperacaoRemota {
  try {
    const e = lerEstado()
    e[campo] = op
    gravar(e)
  } catch {
    /* sem estado gravável: o resultado ainda é devolvido */
  }
  return op
}

function avisarFalhaRemota(quando: string, op: OperacaoRemota, c: ConfigBackup): void {
  console.error(`[rickOS] cópia remota do backup falhou: ${op.erro}`)
  try {
    aoFalhar?.({ quando, motivo: 'copia-remota', ok: false, duracaoMs: op.duracaoMs, erro: `cópia remota: ${op.erro ?? erroSeguro('falha', c)}` })
  } catch {
    /* aviso nunca derruba o backup */
  }
}

/**
 * Copia para o remoto os snapshots que faltam e confirma lá o snapshot `exigir` (tag `id:<id>`), quando dado. Quem
 * chama segura a trava de execução (executarBackup) ou a pega aqui (CLI). Nunca lança.
 */
export async function copiarRemoto(c: ConfigBackup, exigir?: string): Promise<OperacaoRemota> {
  const inicio = Date.now()
  const quando = new Date().toISOString()
  try {
    const remoto = resticRemoto(c)
    await copiar(c.restic, remoto)
    if (exigir && (await snapshots(remoto, [exigir])).length !== 1) throw new Error('o snapshot copiado não aparece no repositório remoto')
    const lista = await snapshots(remoto, ['rickos'])
    const ultimo = lista.sort((a, b) => a.time.localeCompare(b.time)).at(-1)
    return registrarRemoto('ultimaCopiaRemota', { quando, ok: true, duracaoMs: Date.now() - inicio, snapshot: ultimo?.short_id ?? ultimo?.id.slice(0, 8) })
  } catch (e) {
    return registrarRemoto('ultimaCopiaRemota', { quando, ok: false, duracaoMs: Date.now() - inicio, erro: erroSeguro(e, c) })
  }
}

/**
 * Prova de recuperação a partir do REMOTO: restaura o snapshot mais recente numa pasta temporária 700 (fora da pasta
 * de dados), confere manifesto, SHA-256, integridade e schema (verificarRestaurado) e apaga a pasta. Devolve só
 * contagens e o resultado: nada do conteúdo restaurado sai daqui. Nunca lança.
 */
export async function provarRemoto(c: ConfigBackup): Promise<OperacaoRemota> {
  const inicio = Date.now()
  const quando = new Date().toISOString()
  const alvo = fs.mkdtempSync(path.join(c.staging || os.tmpdir(), 'rickos-prova-remota-'))
  try {
    fs.chmodSync(alvo, 0o700)
    const remoto = resticRemoto(c)
    const ultimo = (await snapshots(remoto, ['rickos'])).sort((a, b) => a.time.localeCompare(b.time)).at(-1)
    if (!ultimo) throw new Error('o repositório remoto não tem snapshots do rickOS')
    await restaurar(remoto, ultimo.id, alvo)
    const m = fs.readdirSync(alvo, { recursive: true }).map(String).find((p) => path.basename(p) === 'MANIFESTO.json')
    if (!m) throw new Error('a restauração não trouxe o MANIFESTO.json')
    const v = await verificarRestaurado(path.join(alvo, path.dirname(m)))
    if (!v.ok) throw new Error(`restauração com problemas: ${v.problemas.length} (${v.problemas.slice(0, 3).join('; ')})`)
    return registrarRemoto('ultimaProvaRemota', { quando, ok: true, duracaoMs: Date.now() - inicio, snapshot: ultimo.short_id ?? ultimo.id.slice(0, 8), arquivos: v.manifesto?.componentes.length, schema: v.manifesto?.schema })
  } catch (e) {
    return registrarRemoto('ultimaProvaRemota', { quando, ok: false, duracaoMs: Date.now() - inicio, erro: erroSeguro(e, c) })
  } finally {
    fs.rmSync(alvo, { recursive: true, force: true })
  }
}

/** Para o CLI: a mesma trava de execução do backup (nada de copiar enquanto outro processo faz backup). */
export async function comTravaDeBackup<T>(fn: () => Promise<T>): Promise<T> {
  fs.mkdirSync(pastaBackup(), { recursive: true, mode: 0o700 })
  const trava = path.join(pastaBackup(), 'execucao')
  adquirirTrava(trava)
  try {
    return await fn()
  } finally {
    liberarTrava(trava)
  }
}

/**
 * Chamado periodicamente pelo agendador: roda o backup se ele está ativo e o último sucesso é mais velho que o
 * intervalo. Uma tentativa que falhou não é repetida antes de 1 h (ou do intervalo, se menor): sem
 * retentativas em laço contra um destino indisponível.
 */
export async function backupAgendadoSeDevido(agora = Date.now()): Promise<Resultado | null> {
  let c: ConfigBackup | null
  try {
    c = lerConfig()
  } catch {
    return null
  }
  if (!c?.ativo || !c.intervaloHoras) return null
  const e = lerEstado()
  const intervalo = c.intervaloHoras * 3600_000
  if (e.ultimoSucesso && agora - Date.parse(e.ultimoSucesso.quando) < intervalo) return null
  if (e.ultimaTentativa && !e.ultimaTentativa.ok && agora - Date.parse(e.ultimaTentativa.quando) < Math.min(intervalo, 3600_000)) return null
  return executarBackup('agendado', { config: c })
}
