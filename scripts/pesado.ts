/**
 * Roda uma tarefa pesada com vaga coordenada entre sessões e worktrees (ver scripts/tarefas/vagas.ts).
 *
 *   node --import tsx scripts/pesado.ts [--exclusiva] [--descricao "<texto>"] -- <comando> [args...]
 *   node --import tsx scripts/pesado.ts --estado
 *
 * Sempre `node --import tsx`, nunca o CLI `tsx`: na sandbox do Codex o CLI falha ao abrir o pipe de IPC dele.
 *
 * Ambiente: RICKOS_TAREFAS_LIMITE (vagas, padrão 2), RICKOS_TAREFAS_TIMEOUT (minutos de espera, padrão 30),
 * RICKOS_TAREFAS_DIR (pasta comum; padrão /tmp/rickos-tarefas-<uid>/<hash do repositório>), RICKOS_TAREFAS_ESTRITO=1 (pasta sem
 * escrita = erro; sem ele, a tarefa roda SEM coordenação, com aviso explícito), RICKOS_TAREFAS=off (desliga).
 * Saída 75 quando a espera esgota. No fim, uma linha com a espera pela vaga e a execução separadas (e historico.jsonl na pasta das vagas). Interrupção (Ctrl-C, SIGTERM) é repassada ao comando; a vaga é liberada na saída
 * e, se o processo morrer sem liberar, a próxima tarefa a retoma (dono morto).
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { adquirir, exigirPastaPropria, limitePadrao, liberar, ocupantes, pastaPadrao, TempoEsgotado } from './tarefas/vagas'

const args = process.argv.slice(2)
const sep = args.indexOf('--')
const opts = sep >= 0 ? args.slice(0, sep) : args
const cmd = sep >= 0 ? args.slice(sep + 1) : []
const log = (m: string): void => void process.stderr.write(`[rickOS:tarefas] ${m}\n`)

/**
 * Espera pela vaga e execução, separadas (6C.1): o tempo total de uma suíte medido de fora mistura os dois. Uma linha
 * no stderr e, com coordenação, um registro em `<pasta das vagas>/historico.jsonl` (só descrição e números; limitado).
 */
function registrar(dir: string | null, descricao: string, esperaMs: number, execucaoMs: number, codigo: number, vagas: number[]): void {
  log(`"${descricao}": espera pela vaga ${(esperaMs / 1000).toFixed(1)} s · execução ${(execucaoMs / 1000).toFixed(1)} s · código ${codigo}`)
  if (!dir || !vagas.length) return
  try {
    const arq = path.join(dir, 'historico.jsonl')
    if (fs.existsSync(arq) && fs.statSync(arq).size > 512 * 1024) fs.renameSync(arq, `${arq}.1`)
    fs.appendFileSync(arq, JSON.stringify({ em: new Date().toISOString(), descricao, esperaMs, execucaoMs, codigo, vagas: vagas.length }) + '\n', { mode: 0o600 })
  } catch {
    /* histórico é diagnóstico: falhar aqui não muda o resultado da tarefa */
  }
}

async function main(): Promise<number> {
  const inicio = Date.now()
  const limite = limitePadrao()
  let dir: string | null
  try {
    dir = pastaPadrao()
  } catch {
    dir = null
  }
  if (opts.includes('--estado')) {
    if (!dir) return (log('fora de um repositório git'), 1)
    const o = fs.existsSync(dir) ? ocupantes(dir, limite) : []
    console.log(o.length ? o.join('\n') : `nenhuma tarefa pesada em andamento (${dir}, ${limite} vaga(s))`)
    return 0
  }
  if (!cmd.length) return (log('uso: pesado.ts [--exclusiva] [--descricao x] -- <comando> [args]'), 2)
  const exclusiva = opts.includes('--exclusiva')
  const di = opts.indexOf('--descricao')
  const descricao = di >= 0 ? opts[di + 1] : cmd.join(' ').slice(0, 80)
  const herdadas = process.env.RICKOS_TAREFA_VAGAS
  let vagas: number[] = []
  if (process.env.RICKOS_TAREFAS === 'off') log('coordenação desligada (RICKOS_TAREFAS=off)')
  else if (herdadas) {
    /* subprocesso de tarefa que já tem vaga: reentrância, não pede outra */
  } else {
    let gravavel = !!dir
    if (dir) {
      try {
        if (process.env.RICKOS_TAREFAS_DIR) fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
        else exigirPastaPropria(dir)
        fs.accessSync(dir, fs.constants.W_OK)
      } catch {
        gravavel = false
      }
    }
    if (!gravavel) {
      const m = `pasta de coordenação sem escrita (${dir ?? 'fora de um repositório git'})`
      if (process.env.RICKOS_TAREFAS_ESTRITO === '1') return (log(`${m}; RICKOS_TAREFAS_ESTRITO=1: não rodo sem coordenação. Use RICKOS_TAREFAS_DIR=<pasta comum gravável>.`), 1)
      log(`AVISO: ${m}; rodando SEM coordenação com outras sessões. Defina RICKOS_TAREFAS_DIR=<pasta comum gravável> para coordenar.`)
    } else {
      const timeoutMs = Number(process.env.RICKOS_TAREFAS_TIMEOUT ?? 30) * 60_000
      try {
        vagas = await adquirir({
          classe: exclusiva ? 'exclusiva' : 'comum',
          descricao,
          timeoutMs,
          limite,
          dir: dir!,
          aguardando: (o) => log(`aguardando vaga para "${descricao}" (${exclusiva ? 'exclusiva' : `${limite} vaga(s)`}):\n  ${o.join('\n  ')}`)
        })
      } catch (e) {
        if (e instanceof TempoEsgotado) return (log(`desisti: ${e.message}`), 75)
        throw e
      }
    }
  }
  const inicioExecucao = Date.now()
  const filho = spawn(cmd[0], cmd.slice(1), { stdio: 'inherit', env: { ...process.env, RICKOS_TAREFA_VAGAS: herdadas ?? (vagas.join(',') || 'sem-coordenacao') } })
  const repassar = (s: NodeJS.Signals): void => void filho.kill(s)
  process.on('SIGINT', repassar)
  process.on('SIGTERM', repassar)
  process.on('SIGHUP', repassar)
  const codigo = await new Promise<number>((res) => filho.on('exit', (c, sinal) => res(c ?? (sinal ? 128 + (os.constants.signals[sinal] ?? 1) : 1))))
  if (dir && vagas.length) liberar(dir, vagas)
  if (!herdadas) registrar(dir, descricao, inicioExecucao - inicio, Date.now() - inicioExecucao, codigo, vagas)
  return codigo
}

main().then(
  (c) => process.exit(c),
  (e) => {
    log(`erro: ${(e as Error).message}`)
    process.exit(1)
  }
)
