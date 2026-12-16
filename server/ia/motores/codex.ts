import fs from 'fs'
import os from 'os'
import path from 'path'
import { getSetting } from '../../configuracoes'
import { recordAiUsage } from '../uso'
import { ambienteDoAgente, ErroDeCli, resolverCli } from '../cliDoAgente'
import { exigirIaLigada } from '../interruptor'
import { executarPrograma, FalhaDePrograma, iniciarPrograma } from '../../processos'
import type { ExecucaoIa, MotorExecutor } from './tipos'
import { eventoDoCodexExec } from '../../../shared/telemetriaDeAgentes'
import { emitirTelemetria } from '../telemetria'

/**
 * Codex CLI (`codex exec --json`, prompt via stdin). Eventos JSONL:
 *  item.completed {item: {type: 'agent_message', text}} → resposta;
 *  turn.completed {usage} → tokens; turn.failed / error → erro.
 * Sem sessão salva (`--ephemeral`) e fora de repositório quando preciso (`--skip-git-repo-check`).
 */
export const motorCodex: MotorExecutor = {
  id: 'codex',
  async executar(req: ExecucaoIa): Promise<string> {
    await exigirIaLigada()
    const bin = ((await getSetting('codex_command')) || 'codex').trim()
    const prog = await resolverCli('codex', bin)
    const sandbox = req.ferramentas === 'agentic' ? 'workspace-write' : 'read-only'
    const cwd = req.cwd && fs.existsSync(req.cwd) ? req.cwd : undefined
    let schemaFile: string | null = null
    if (req.schemaSaida) {
      schemaFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-codex-')), 'schema.json')
      fs.writeFileSync(schemaFile, JSON.stringify(req.schemaSaida))
    }
    const limpar = (): void => {
      if (schemaFile) fs.rmSync(path.dirname(schemaFile), { recursive: true, force: true })
    }
    const args = [
      'exec',
      '--json',
      '--skip-git-repo-check',
      '--ephemeral',
      '-s',
      sandbox,
      ...(req.modelo ? ['-m', req.modelo] : []),
      ...(req.effort ? ['-c', `model_reasoning_effort="${req.effort.replace(/[^a-z]/gi, '')}"`] : []),
      ...(cwd ? ['-C', cwd] : []),
      ...(schemaFile ? ['--output-schema', schemaFile] : []),
      ...(req.codexArgs ?? []),
      '-'
    ]
    const entrada = req.sistema ? `${req.sistema}\n\n---\n\n${req.prompt}` : req.prompt
    const inicio = Date.now()

    const timeout = req.timeoutMs ?? 120_000
    let esgotou = false
    let proc: Awaited<ReturnType<typeof iniciarPrograma>>
    try {
      proc = await iniciarPrograma(prog.programa, args, { cwd, env: ambienteDoAgente('codex', prog.env), stdin: 'pipe', timeoutMs: timeout, aoEsgotar: () => (esgotou = true) })
    } catch (e) {
      limpar()
      if (e instanceof FalhaDePrograma && e.tipo === 'nao-encontrado') throw new Error(`Codex CLI não encontrado ("${bin}"). Instale ou ajuste em Configurações.`)
      throw e
    }
    const child = proc.child
    return new Promise<string>((resolve, reject) => {
      let cancelado = false
      req.registerChild?.(() => {
        cancelado = true
        proc.encerrar()
      })
      // telemetria mínima da execução gerenciada (Central de Decisões): só tipo e id da thread, nunca o JSONL
      let thread: string | null = null
      const observar = (tipo: string): void => {
        if (thread) emitirTelemetria({ fonte: 'exec-json', motor: 'codex', sessao: thread, tipo, origem: 'gerenciada', projeto: req.usage?.projectId ?? null, workspace: cwd ?? null, meta: { validado: false } })
      }
      let buf = ''
      let stderr = ''
      let ultima = ''
      let erro: string | null = null
      let terminou = false
      let textoTotal = ''
      const linha = (l: string): void => {
        const t = l.trim()
        if (!t) return
        let ev: { type?: string; item?: { type?: string; text?: string }; usage?: Record<string, number>; error?: { message?: string }; message?: string }
        try {
          ev = JSON.parse(t)
        } catch {
          return
        }
        const obs = eventoDoCodexExec(ev)
        if (obs?.thread && !thread && /^[A-Za-z0-9._:@-]{1,128}$/.test(obs.thread)) thread = obs.thread
        if (obs) observar(obs.tipo)
        if (ev.type === 'item.completed' && ev.item?.type === 'agent_message' && ev.item.text) {
          ultima = ev.item.text
          req.onChunk?.((textoTotal ? '\n\n' : '') + ev.item.text)
          textoTotal += ev.item.text
        } else if (ev.type === 'turn.completed' && ev.usage && req.onTokens) {
          const u = ev.usage
          req.onTokens({ input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cached: u.cached_input_tokens ?? 0, reasoning: u.reasoning_output_tokens ?? 0 })
        }
        if (ev.type === 'turn.completed' && ev.usage && req.usage) {
          const u = ev.usage
          const cache = u.cached_input_tokens ?? 0
          recordAiUsage({
            source: req.usage.source,
            projectId: req.usage.projectId ?? null,
            model: req.modelo || 'codex',
            inputTokens: Math.max(0, (u.input_tokens ?? 0) - cache),
            outputTokens: (u.output_tokens ?? 0) + (u.reasoning_output_tokens ?? 0),
            cacheReadTokens: cache,
            cacheCreationTokens: u.cache_write_input_tokens ?? 0,
            costUsd: 0,
            durationMs: Date.now() - inicio,
            numTurns: 1,
            isError: false
          }).catch(() => undefined)
        } else if (ev.type === 'turn.failed' || ev.type === 'error') {
          erro = ev.error?.message || ev.message || 'Codex falhou.'
        }
      }

      child.stdout!.on('data', (d: Buffer) => {
        buf += d.toString()
        const partes = buf.split('\n')
        buf = partes.pop() ?? ''
        partes.forEach(linha)
      })
      child.stderr!.on('data', (d: Buffer) => {
        stderr += d.toString()
      })
      child.on('close', (code) => {
        limpar()
        if (terminou) return
        terminou = true
        // `codex exec` é uma sessão de um turno: o processo terminou, a sessão terminou (interrupção ≠ sucesso)
        if (cancelado || esgotou) observar('turno.interrompido')
        else if (code !== 0 && !ultima && !erro) observar('turno.falhou')
        observar('sessao.fim')
        if (esgotou) return reject(new Error(`Codex não respondeu em ${Math.round(timeout / 1000)} s.`))
        if (buf) linha(buf)
        if (erro) return reject(new Error(erro))
        if (code !== 0 && !ultima) return reject(new Error(stderr.trim().split('\n').slice(-3).join(' ') || `Codex saiu com código ${code}.`))
        resolve(ultima.trim())
      })
      child.stdin!.end(entrada)
    })
  }
}

/**
 * Diagnóstico LOCAL do Codex CLI (não envia prompt nem contexto ao provedor): versão, login e se
 * os modelos pedidos existem no catálogo local (`codex debug models`). Para mensagens acionáveis.
 */
export interface DiagnosticoCodex {
  instalado: boolean
  versao: string | null
  logado: boolean | null
  modelos: { slug: string; disponivel: boolean; efforts: string[] }[]
  erro: string | null
}

export async function diagnosticoCodex(modelos: string[]): Promise<DiagnosticoCodex> {
  const bin = ((await getSetting('codex_command')) || 'codex').trim()
  let prog: { programa: string; env: Record<string, string> }
  try {
    prog = await resolverCli('codex', bin)
  } catch (e) {
    if (e instanceof ErroDeCli && e.tipo === 'nao-encontrado') return { instalado: false, versao: null, logado: null, modelos: [], erro: `Codex CLI não encontrado ("${bin}").` }
    return { instalado: false, versao: null, logado: null, modelos: [], erro: e instanceof Error ? e.message : String(e) }
  }
  const rodar = async (args: string[]): Promise<{ ok: boolean; out: string; err: string; enoent: boolean }> => {
    try {
      const r = await executarPrograma(prog.programa, args, { cwd: os.tmpdir(), timeoutMs: 20_000, maxSaida: 16 * 1024 * 1024, env: ambienteDoAgente('codex', prog.env) })
      return { ok: true, out: r.stdout, err: r.stderr, enoent: false }
    } catch (e) {
      const f = e instanceof FalhaDePrograma ? e : null
      return { ok: false, out: '', err: f?.stderr ?? String(e), enoent: f?.tipo === 'nao-encontrado' }
    }
  }
  const v = await rodar(['--version'])
  if (v.enoent) return { instalado: false, versao: null, logado: null, modelos: [], erro: `Codex CLI não encontrado ("${bin}").` }
  const login = await rodar(['login', 'status'])
  const cat = await rodar(['debug', 'models'])
  let lista: { slug: string; efforts: string[] }[] = []
  try {
    const j = JSON.parse(cat.out)
    const arr = (Array.isArray(j) ? j : j.models ?? []) as { slug?: string; id?: string; supported_reasoning_levels?: ({ effort?: string } | string)[] }[]
    lista = arr.map((m) => ({ slug: String(m.slug ?? m.id ?? ''), efforts: (m.supported_reasoning_levels ?? []).map((e) => (typeof e === 'string' ? e : String(e.effort ?? ''))) }))
  } catch { /* versão sem catálogo */ }
  return {
    instalado: true,
    versao: v.out.trim() || null,
    logado: login.ok ? !/not logged in/i.test(login.out + login.err) : null,
    modelos: modelos.map((slug) => {
      const m = lista.find((x) => x.slug === slug)
      return { slug, disponivel: lista.length ? !!m : true, efforts: m?.efforts ?? [] }
    }),
    erro: null
  }
}
