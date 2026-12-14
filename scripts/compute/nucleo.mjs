/**
 * Núcleo de medição da Fase 6C (sem dependências; Linux, WSL2 e macOS). Usado por medir-maquina.mjs (perfil do rickOS)
 * e medir-tarefas.mjs (tarefas autorizadas de QUALQUER projeto, sem supor npm, Node ou a estrutura do rickOS).
 *
 * O que mede, por etapa:
 *  - parede; CPU (usuário + sistema) dos processos coletados, via /usr/bin/time (Linux: pacote "time"; macOS: BSD)
 *    ou pelos contadores do /proc;
 *  - MAIOR PROCESSO (RSS máximo de um processo, do time) e PICO DA ÁRVORE (soma do RSS de todos os descendentes,
 *    amostrada por `ps` a cada segundo: subestima picos mais curtos que 1 s);
 *  - memória do SISTEMA, separando "disponível" de "pressão":
 *      Linux: menor MemAvailable; maior pressão PSI (/proc/pressure/memory, "some avg10", % do tempo com tarefas
 *             esperando memória; indisponível sem PSI, comum no WSL2); swap usado (aumento durante a etapa);
 *      macOS: menor % de memória livre do kernel (kern.memorystatus_level); maior nível de pressão
 *             (kern.memorystatus_vm_pressure_level: 1 normal, 2 aviso, 4 crítico); swap usado (vm.swapusage).
 *    "Disponível baixo" com pressão normal é cache sendo usado (saudável); pressão em aviso/crítico ou swap subindo é
 *    falta real de memória;
 *  - maior carga (loadavg de 1 min);
 *  - RESPONSIVIDADE (sonda): a cada 2 s, um trabalho de CPU fixo no próprio processo e a partida de um processo
 *    mínimo; o relatório compara com a máquina antes de começar (fator p50/p95). É o custo que a etapa impõe a quem
 *    usa a máquina ao mesmo tempo.
 *
 * Toda etapa roda em grupo de processos próprio: timeout e fim matam o grupo inteiro (sobreviventes incluídos).
 */
import { execFile, spawn, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const arred = (n) => Math.round(n * 10) / 10
const POSIX = process.platform !== 'win32'

// ── argumentos ────────────────────────────────────────────────────────────────────────────────────────────────────
export function argumentos(argv = process.argv.slice(2)) {
  return {
    opt: (n) => {
      const i = argv.indexOf(n)
      return i >= 0 ? argv[i + 1] : undefined
    },
    flag: (n) => argv.includes(n)
  }
}

// ── pasta temporária, sanitização e limpeza ──────────────────────────────────────────────────────────────────────
export function criarSessao({ prefixo, trocasExtras = [], manter = false }) {
  const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefixo)))
  fs.mkdirSync(path.join(TMP, 'tmp'), { recursive: true })
  const trocas = [
    [TMP, '<tmp>'],
    [os.tmpdir(), '<tmpdir>'],
    [os.homedir(), '~'],
    [process.cwd(), '<cwd>'],
    ...trocasExtras,
    [os.hostname(), '<maquina>'],
    [os.userInfo().username, '<usuario>']
  ].filter(([de]) => de && de.length > 2)
  const sanitizar = (texto) => {
    let s = String(texto)
    for (const [de, para] of trocas) s = s.split(de).join(para)
    return s.replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, '<ip>').replace(/\b[0-9a-f]{0,4}(:[0-9a-f]{0,4}){3,7}\b/gi, (m) => (m.includes('::') || m.split(':').length > 4 ? '<ip>' : m))
  }
  const limpezas = []
  let limpo = false
  const limpar = () => {
    if (limpo) return
    limpo = true
    for (const f of limpezas.splice(0)) {
      try {
        f()
      } catch {
        /* melhor esforço */
      }
    }
    if (!manter) {
      try {
        fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 3 })
      } catch {
        /* o relatório diz se sobrou */
      }
    }
  }
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => (console.error(`\n${s}: limpando`), limpar(), process.exit(130)))
  return { TMP, sanitizar, limpar, aoLimpar: (f) => limpezas.push(f), adicionarTroca: (de, para) => de && de.length > 2 && trocas.unshift([de, para]) }
}

/** Ambiente curto: só o necessário para rodar; nada de tokens, chaves de IA ou credenciais de nuvem. */
export const PASSA = ['PATH', 'LANG', 'LC_ALL', 'TERM', 'TZ', 'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'no_proxy', 'SystemRoot', 'ComSpec']
export function ambienteCurto(extra = {}, herdar = []) {
  const env = {}
  for (const k of [...PASSA, ...herdar]) if (process.env[k] !== undefined) env[k] = process.env[k]
  return { ...env, ...extra }
}

// ── memória e carga do sistema ────────────────────────────────────────────────────────────────────────────────────
const lerArq = (f) => {
  try {
    return fs.readFileSync(f, 'utf8')
  } catch {
    return null
  }
}
const sysctl = (k) => {
  const r = spawnSync('sysctl', ['-n', k], { encoding: 'utf8' })
  return r.status === 0 ? r.stdout.trim() : null
}

/** Um retrato da memória do sistema (campos null = indisponível nesta plataforma). */
export function memoriaDoSistema() {
  if (process.platform === 'linux') {
    const mi = lerArq('/proc/meminfo') ?? ''
    const kb = (k) => {
      const m = mi.match(new RegExp(`^${k}:\\s+(\\d+) kB`, 'm'))
      return m ? Number(m[1]) * 1024 : null
    }
    const psi = lerArq('/proc/pressure/memory')?.match(/^some avg10=([\d.]+)/m)
    const swapT = kb('SwapTotal')
    const swapL = kb('SwapFree')
    return { disponivel: kb('MemAvailable'), livrePct: null, pressaoPsi: psi ? Number(psi[1]) : null, nivelPressao: null, swapUsado: swapT != null && swapL != null ? swapT - swapL : null }
  }
  if (process.platform === 'darwin') {
    const nivel = Number(sysctl('kern.memorystatus_vm_pressure_level'))
    const pct = Number(sysctl('kern.memorystatus_level'))
    const swap = sysctl('vm.swapusage')?.match(/used = ([\d.]+)M/)
    return { disponivel: null, livrePct: Number.isFinite(pct) ? pct : null, pressaoPsi: null, nivelPressao: Number.isFinite(nivel) && nivel > 0 ? nivel : null, swapUsado: swap ? Number(swap[1]) * 1024 * 1024 : null }
  }
  return { disponivel: null, livrePct: null, pressaoPsi: null, nivelPressao: null, swapUsado: null }
}
const NIVEIS = { 1: 'normal', 2: 'aviso', 4: 'crítico' }
export const nomeDoNivel = (n) => (n == null ? 'indisponível' : (NIVEIS[n] ?? String(n)))

/** Soma do RSS (bytes) de `raiz` e de todos os descendentes, por `ps` (POSIX). */
function rssDaArvore(raiz) {
  return new Promise((res) => {
    if (!POSIX) return res(null)
    execFile('ps', ['-A', '-o', 'pid=,ppid=,rss='], { maxBuffer: 8 * 1024 * 1024 }, (e, out) => {
      if (e) return res(null)
      const filhos = new Map()
      const rss = new Map()
      for (const l of out.split('\n')) {
        const [pid, ppid, kb] = l.trim().split(/\s+/).map(Number)
        if (!pid) continue
        rss.set(pid, kb * 1024)
        if (!filhos.has(ppid)) filhos.set(ppid, [])
        filhos.get(ppid).push(pid)
      }
      let soma = 0
      const fila = [raiz]
      const vistos = new Set()
      while (fila.length) {
        const p = fila.pop()
        if (vistos.has(p)) continue
        vistos.add(p)
        soma += rss.get(p) ?? 0
        fila.push(...(filhos.get(p) ?? []))
      }
      res(soma)
    })
  })
}

// ── sonda de responsividade ───────────────────────────────────────────────────────────────────────────────────────
function trabalhoFixo() {
  const t = process.hrtime.bigint()
  let h = Buffer.alloc(64)
  for (let i = 0; i < 20000; i++) h = crypto.createHash('sha256').update(h).digest()
  return Number(process.hrtime.bigint() - t) / 1e6
}
function partidaDeProcesso() {
  const t = process.hrtime.bigint()
  spawnSync(POSIX ? 'true' : 'cmd', POSIX ? [] : ['/c', 'exit'], { stdio: 'ignore' })
  return Number(process.hrtime.bigint() - t) / 1e6
}
const pct = (l, p) => {
  if (!l.length) return null
  const o = [...l].sort((a, b) => a - b)
  return o[Math.min(o.length - 1, Math.floor((p / 100) * o.length))]
}
/** Referência da máquina ANTES das etapas (10 amostras). */
export function referenciaDaSonda() {
  const cpu = []
  const proc = []
  for (let i = 0; i < 10; i++) {
    cpu.push(trabalhoFixo())
    proc.push(partidaDeProcesso())
  }
  return { cpuMsP50: arred(pct(cpu, 50)), processoMsP50: arred(pct(proc, 50)) }
}

// ── carga de fundo sintética (cenário "máquina em uso") ───────────────────────────────────────────────────────────
/**
 * Inicia processos de carga sintética: `cpu:N` (N processos girando), `io:N` (N escritores com fsync), `mem:MB`
 * (um processo segurando MB). Devolve uma função que encerra todos (grupo próprio). Só processos criados aqui.
 */
export function iniciarCargaDeFundo(especificacao, tmp) {
  if (!especificacao) return { descricao: 'nenhuma', parar: () => {} }
  const filhos = []
  for (const parte of especificacao.split(',')) {
    const [tipo, valor] = parte.split(':')
    const n = Number(valor)
    if (!Number.isFinite(n) || n <= 0) throw new Error(`carga de fundo inválida: ${parte} (use cpu:N, io:N, mem:MB)`)
    const codigo =
      tipo === 'cpu'
        ? 'for(;;){}'
        : tipo === 'io'
          ? `const fs=require('fs');const f=fs.openSync(require('path').join(${JSON.stringify(tmp)},'fundo-'+process.pid),'w');const b=Buffer.alloc(65536,1);for(;;){fs.writeSync(f,b);fs.fsyncSync(f)}`
          : tipo === 'mem'
            ? `const b=Buffer.alloc(${Math.round(n)}*1048576);for(let i=0;i<b.length;i+=4096)b[i]=1;setInterval(()=>{for(let i=0;i<b.length;i+=4096)b[i]++},1000)`
            : null
    if (!codigo) throw new Error(`carga de fundo desconhecida: ${tipo}`)
    const quantos = tipo === 'mem' ? 1 : n
    for (let i = 0; i < quantos; i++) filhos.push(spawn(process.execPath, ['-e', codigo], { stdio: 'ignore', detached: POSIX }))
  }
  return {
    descricao: especificacao,
    parar: () => {
      for (const f of filhos) {
        try {
          if (POSIX) process.kill(-f.pid, 'SIGKILL')
          else f.kill('SIGKILL')
        } catch {
          /* já saiu */
        }
      }
    }
  }
}

// ── medição de uma etapa ──────────────────────────────────────────────────────────────────────────────────────────
const TIME = fs.existsSync('/usr/bin/time') ? '/usr/bin/time' : null
const TIME_GNU = TIME ? spawnSync(TIME, ['-f', '%e', 'true'], { encoding: 'utf8' }).status === 0 : false
const PROC = fs.existsSync('/proc/self/stat')
function cpuDosFilhosProc() {
  try {
    const f = fs.readFileSync('/proc/self/stat', 'utf8').split(') ')[1].split(' ')
    const tck = Number(spawnSync('getconf', ['CLK_TCK'], { encoding: 'utf8' }).stdout.trim()) || 100
    return (Number(f[13]) + Number(f[14])) / tck
  } catch {
    return null
  }
}
export const metodoDeCpu = () => (TIME ? (TIME_GNU ? 'GNU time' : 'BSD time -l') : PROC ? '/proc (sem maior processo)' : 'indisponível')

/**
 * Roda `cmd args` e mede. Nunca lança: devolve o resultado com o código (-1 = não iniciou; null = morto por sinal).
 * `referencia` (de referenciaDaSonda) liga a sonda de responsividade. `timeoutMs` mata o grupo.
 */
export function medir(nome, cmd, args, { cwd, env, log, timeoutMs = 0, referencia = null, sanitizar = (s) => s } = {}) {
  return new Promise((resolve) => {
    let programa = cmd
    let lista = args
    if (TIME && TIME_GNU) [programa, lista] = [TIME, ['-f', '__MEDIDA__ %e %U %S %M', cmd, ...args]]
    else if (TIME && process.platform === 'darwin') [programa, lista] = [TIME, ['-l', cmd, ...args]]
    const cpuAntes = !TIME && PROC ? cpuDosFilhosProc() : null
    const mem0 = memoriaDoSistema()
    const a = { disponivelMin: mem0.disponivel, livrePctMin: mem0.livrePct, psiMax: mem0.pressaoPsi, nivelMax: mem0.nivelPressao, swap0: mem0.swapUsado, swapMax: mem0.swapUsado, cargaMax: os.loadavg()[0], arvoreMax: 0, sondaCpu: [], sondaProc: [] }
    const minN = (x, y) => (y == null ? x : x == null ? y : Math.min(x, y))
    const maxN = (x, y) => (y == null ? x : x == null ? y : Math.max(x, y))
    const ini = process.hrtime.bigint()
    const saidaLog = log ? fs.openSync(log, 'w') : 'ignore'
    let filho
    try {
      filho = spawn(programa, lista, { cwd, env, stdio: ['ignore', saidaLog, 'pipe'], detached: POSIX })
    } catch (e) {
      return resolve({ etapa: nome, codigo: -1, erro: sanitizar(e.message), paredeS: 0 })
    }
    let tick = 0
    const amostrador = setInterval(async () => {
      const m = memoriaDoSistema()
      a.disponivelMin = minN(a.disponivelMin, m.disponivel)
      a.livrePctMin = minN(a.livrePctMin, m.livrePct)
      a.psiMax = maxN(a.psiMax, m.pressaoPsi)
      a.nivelMax = maxN(a.nivelMax, m.nivelPressao)
      a.swapMax = maxN(a.swapMax, m.swapUsado)
      a.cargaMax = Math.max(a.cargaMax, os.loadavg()[0])
      if (filho.pid) a.arvoreMax = Math.max(a.arvoreMax, (await rssDaArvore(filho.pid)) ?? 0)
      if (referencia && ++tick % 2 === 0) {
        a.sondaCpu.push(trabalhoFixo())
        a.sondaProc.push(partidaDeProcesso())
      }
    }, 1000)
    let esgotou = false
    const timer = timeoutMs > 0 ? setTimeout(() => ((esgotou = true), matarGrupo(filho.pid)), timeoutMs) : null
    let err = ''
    filho.stderr.on('data', (d) => {
      err += d
      if (err.length > 4_000_000) err = err.slice(-2_000_000)
      if (log) fs.appendFileSync(log, d)
    })
    filho.once('exit', () => matarGrupo(filho.pid)) // sobreviventes do grupo
    filho.on('close', (codigo) => {
      clearInterval(amostrador)
      if (timer) clearTimeout(timer)
      if (typeof saidaLog === 'number') fs.closeSync(saidaLog)
      const parede = Number(process.hrtime.bigint() - ini) / 1e9
      let cpu = null
      let rssMb = null
      const gnu = err.match(/__MEDIDA__ ([\d.]+) ([\d.]+) ([\d.]+) (\d+)/)
      if (gnu) {
        cpu = Number(gnu[2]) + Number(gnu[3])
        rssMb = Number(gnu[4]) / 1024
      } else if (TIME && process.platform === 'darwin') {
        const l = err.match(/([\d.]+) real\s+([\d.]+) user\s+([\d.]+) sys/)
        const r = err.match(/(\d+)\s+maximum resident set size/)
        if (l) cpu = Number(l[2]) + Number(l[3])
        if (r) rssMb = Number(r[1]) / 1024 / 1024
      } else if (cpuAntes != null) {
        const depois = cpuDosFilhosProc()
        if (depois != null) cpu = depois - cpuAntes
      }
      const mb = (b) => (b == null ? 'indisponível' : Math.round(b / 1024 / 1024))
      const vaga = err.match(/espera pela vaga ([\d.]+) s · execução ([\d.]+) s/)
      const r = {
        etapa: nome,
        codigo: esgotou ? 'timeout' : codigo,
        paredeS: arred(parede),
        cpuS: cpu == null ? 'indisponível' : arred(cpu),
        paralelismoMedio: cpu == null ? 'indisponível' : arred(cpu / parede),
        maiorProcessoMb: rssMb == null ? 'indisponível' : Math.round(rssMb),
        picoDaArvoreMb: POSIX && a.arvoreMax ? Math.round(a.arvoreMax / 1024 / 1024) : 'indisponível',
        memoriaDisponivelMinMb: mb(a.disponivelMin),
        memoriaLivrePctMin: a.livrePctMin ?? 'indisponível',
        pressaoPsiMax: a.psiMax ?? 'indisponível',
        nivelDePressaoMax: nomeDoNivel(a.nivelMax),
        swapAumentoMb: a.swap0 == null || a.swapMax == null ? 'indisponível' : Math.round((a.swapMax - a.swap0) / 1024 / 1024),
        maiorCarga1min: arred(a.cargaMax),
        ...(vaga ? { esperaPelaVagaS: Number(vaga[1]), execucaoS: Number(vaga[2]) } : {}),
        ...(referencia && a.sondaCpu.length
          ? {
              responsividade: {
                amostras: a.sondaCpu.length,
                cpuP50x: arred(pct(a.sondaCpu, 50) / referencia.cpuMsP50),
                cpuP95x: arred(pct(a.sondaCpu, 95) / referencia.cpuMsP50),
                processoP50x: arred(pct(a.sondaProc, 50) / referencia.processoMsP50),
                processoP95x: arred(pct(a.sondaProc, 95) / referencia.processoMsP50)
              }
            }
          : {})
      }
      console.log(`  ${r.codigo === 0 ? 'ok ' : 'ERRO'} ${nome}: ${r.paredeS} s de parede, CPU ${r.cpuS} s, árvore ${r.picoDaArvoreMb} MB`)
      resolve(r)
    })
    filho.on('error', (e) => {
      clearInterval(amostrador)
      if (timer) clearTimeout(timer)
      resolve({ etapa: nome, codigo: -1, erro: sanitizar(e.message), paredeS: 0 })
    })
  })
}
function matarGrupo(pid) {
  if (!pid) return
  try {
    if (POSIX) process.kill(-pid, 'SIGKILL')
    else process.kill(pid, 'SIGKILL')
  } catch {
    /* ninguém ficou */
  }
}

/** Várias etapas ao mesmo tempo: parede do conjunto + cada parte medida. */
export async function emParalelo(nome, fabricas) {
  const ini = Date.now()
  const partes = await Promise.all(fabricas.map((f) => f()))
  return { etapa: nome, codigo: partes.every((p) => p.codigo === 0) ? 0 : 1, paredeS: arred((Date.now() - ini) / 1000), partes }
}

// ── máquina ───────────────────────────────────────────────────────────────────────────────────────────────────────
export function descreverMaquina(avisos, tmp) {
  const wsl = process.platform === 'linux' && /microsoft/i.test(lerArq('/proc/version') ?? '')
  const cpus = os.cpus()
  if (wsl && (tmp.startsWith('/mnt/') || process.cwd().startsWith('/mnt/'))) avisos.push('pasta em /mnt/ (disco do Windows): I/O muito mais lento; rode a partir de ~ dentro do Linux')
  if (!TIME) avisos.push('/usr/bin/time ausente: maior processo indisponível' + (PROC ? '; CPU pelo /proc' : '; CPU indisponível') + ' (Debian/Ubuntu: sudo apt install time)')
  if (process.platform === 'linux' && !fs.existsSync('/proc/pressure/memory')) avisos.push('sem PSI (/proc/pressure): a pressão de memória fica indisponível; vale a memória disponível e o swap')
  const m = memoriaDoSistema()
  const v = (c, a) => {
    const r = spawnSync(c, a, { encoding: 'utf8' })
    return r.status === 0 ? r.stdout.trim().split('\n')[0] : 'indisponível'
  }
  return {
    so: `${os.type()} ${os.release()}`,
    plataforma: process.platform,
    arquitetura: process.arch,
    wsl,
    cpu: cpus[0]?.model?.trim() ?? 'indisponível',
    nucleosLogicos: os.availableParallelism?.() ?? cpus.length,
    memoriaTotalMb: Math.round(os.totalmem() / 1024 / 1024),
    memoriaInicial: {
      disponivelMb: m.disponivel == null ? 'indisponível' : Math.round(m.disponivel / 1024 / 1024),
      livrePct: m.livrePct ?? 'indisponível',
      nivelDePressao: nomeDoNivel(m.nivelPressao),
      pressaoPsi: m.pressaoPsi ?? 'indisponível',
      swapUsadoMb: m.swapUsado == null ? 'indisponível' : Math.round(m.swapUsado / 1024 / 1024)
    },
    cargaInicial: os.loadavg().map(arred),
    node: process.version,
    git: v('git', ['--version']),
    medidaDeCpu: metodoDeCpu()
  }
}

// ── relatório ─────────────────────────────────────────────────────────────────────────────────────────────────────
export function gravarRelatorio(pasta, prefixo, relatorio, sanitizar, paraMarkdown) {
  fs.mkdirSync(pasta, { recursive: true })
  const nome = `${prefixo}-${relatorio.maquina?.plataforma ?? process.platform}-${relatorio.iniciadoEm.replace(/[:.]/g, '-')}`
  const json = sanitizar(JSON.stringify(relatorio, null, 2))
  fs.writeFileSync(path.join(pasta, `${nome}.json`), json)
  fs.writeFileSync(path.join(pasta, `${nome}.md`), paraMarkdown(JSON.parse(json)))
  console.log(`\nRelatório sanitizado: ${path.join(pasta, nome)}.{json,md}\nConfira o arquivo antes de compartilhar.`)
}

export function cabecalhoDaMaquina(r) {
  const m = r.maquina ?? {}
  const mi = m.memoriaInicial ?? {}
  return [
    `- ${m.so} · ${m.cpu} · ${m.nucleosLogicos} núcleos · ${m.memoriaTotalMb} MB · WSL: ${m.wsl ? 'sim' : 'não'} · Node ${m.node} · ${m.git} · CPU por: ${m.medidaDeCpu}`,
    `- Início: carga ${m.cargaInicial?.join(' / ')} · memória disponível ${mi.disponivelMb} MB · livre ${mi.livrePct}% · pressão ${mi.nivelDePressao} (PSI ${mi.pressaoPsi}) · swap ${mi.swapUsadoMb} MB · fim: carga ${r.cargaFinal?.join(' / ')}`,
    `- Carga de fundo sintética: ${r.cargaDeFundo ?? 'nenhuma'} · sonda (referência): CPU ${r.sonda?.cpuMsP50 ?? '—'} ms, processo ${r.sonda?.processoMsP50 ?? '—'} ms`,
    ...(r.erro ? [`- **ERRO:** ${r.erro}`] : []),
    ...(r.avisos ?? []).map((a) => `- Aviso: ${a}`)
  ]
}

export function tabelaDeEtapas(etapas) {
  const l = [
    '| Etapa | Código | Parede (s) | Vaga / execução (s) | CPU (s) | CPU/parede | Maior proc. (MB) | Pico árvore (MB) | Disponível mín. (MB) | Livre mín. (%) | Pressão máx. | PSI máx. | Swap +MB | Carga máx. | Sonda CPU p50/p95 | Sonda processo p50/p95 |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|'
  ]
  const linha = (e, prefixo = '') => {
    const s = e.responsividade
    l.push(
      `| ${prefixo}${e.etapa} | ${e.codigo} | ${e.paredeS} | ${e.esperaPelaVagaS != null ? `${e.esperaPelaVagaS} / ${e.execucaoS}` : '—'} | ${e.cpuS ?? '—'} | ${e.paralelismoMedio ?? '—'} | ${e.maiorProcessoMb ?? '—'} | ${e.picoDaArvoreMb ?? '—'} | ${e.memoriaDisponivelMinMb ?? '—'} | ${e.memoriaLivrePctMin ?? '—'} | ${e.nivelDePressaoMax ?? '—'} | ${e.pressaoPsiMax ?? '—'} | ${e.swapAumentoMb ?? '—'} | ${e.maiorCarga1min ?? '—'} | ${s ? `${s.cpuP50x}× / ${s.cpuP95x}×` : '—'} | ${s ? `${s.processoP50x}× / ${s.processoP95x}×` : '—'} |`
    )
  }
  for (const e of etapas) {
    linha(e)
    if (e.somaSequencialS != null) l.push(`| ↳ soma das mesmas etapas em sequência | | ${e.somaSequencialS} | | | | | | | | | | | | | |`)
    for (const p of e.partes ?? []) linha(p, '↳ ')
  }
  return l
}

/**
 * TAP do node:test (Node 24). Os totais vêm do RODAPÉ do runner (autoridade: `# tests`, `# pass`, `# fail`,
 * `# skipped`, `# todo`, `# cancelled`, `# suites`); os itens servem para listar nomes e conferir. `type: 'suite'`
 * é agrupador (describe), nunca teste; o nome da linha vem antes do bloco YAML com o tipo.
 */
export function lerTap(arq, sanitizar = (s) => s) {
  const out = { rodape: {}, itens: { testes: 0, aprovados: 0, falhos: [], pulados: [], todo: [], agrupadores: 0, agrupadoresPulados: [], agrupadoresFalhos: [] }, confere: null }
  if (!fs.existsSync(arq)) return out
  const linhas = fs.readFileSync(arq, 'utf8').split('\n')
  for (let i = 0; i < linhas.length; i++) {
    const f = linhas[i].match(/^# (tests|suites|pass|fail|cancelled|skipped|todo) (\d+)$/)
    if (f) out.rodape[f[1]] = Number(f[2])
    const m = linhas[i].match(/^\s*(not ok|ok) \d+ - (.*?)(\s+#\s+(SKIP|TODO)\b(.*))?$/)
    if (!m) continue
    let tipo = null
    for (let j = i + 1; j < Math.min(i + 12, linhas.length) && !tipo; j++) tipo = linhas[j].match(/^\s*type: '(\w+)'/)?.[1] ?? null
    const nome = sanitizar(m[2]) + (m[5]?.trim() ? ` (${sanitizar(m[5].trim())})` : '')
    if (tipo === 'suite') {
      out.itens.agrupadores++
      if (m[4] === 'SKIP') out.itens.agrupadoresPulados.push(nome)
      else if (m[1] === 'not ok') out.itens.agrupadoresFalhos.push(nome)
      continue
    }
    if (tipo !== 'test') continue
    out.itens.testes++
    if (m[4] === 'SKIP') out.itens.pulados.push(nome)
    else if (m[4] === 'TODO') out.itens.todo.push(nome)
    else if (m[1] === 'not ok') out.itens.falhos.push(nome)
    else out.itens.aprovados++
  }
  const r = out.rodape
  if (r.tests != null) {
    const i = out.itens
    const dif = []
    if (r.tests !== i.testes) dif.push(`testes ${i.testes} × rodapé ${r.tests}`)
    if (r.pass !== i.aprovados) dif.push(`aprovados ${i.aprovados} × rodapé ${r.pass}`)
    if (r.fail !== i.falhos.length) dif.push(`falhos ${i.falhos.length} × rodapé ${r.fail}`)
    if (r.skipped !== i.pulados.length) dif.push(`pulados ${i.pulados.length} × rodapé ${r.skipped}`)
    if (r.suites != null && r.suites !== i.agrupadores) dif.push(`agrupadores ${i.agrupadores} × rodapé ${r.suites}`)
    out.confere = dif.length ? `DIVERGE: ${dif.join('; ')}` : 'ok (itens = rodapé)'
  }
  return out
}

export function secaoDeTestes(e) {
  const t = e.testes
  const r = t.rodape
  const l = [
    '',
    `## ${e.etapa}`,
    '',
    `Rodapé do runner: **${r.tests ?? '?'} testes** · ${r.pass ?? '?'} aprovados · ${r.fail ?? '?'} falhos · ${r.skipped ?? '?'} pulados · ${r.todo ?? 0} todo · ${r.cancelled ?? 0} cancelados · ${r.suites ?? '?'} agrupadores (describe, não são testes). Conferência com os itens: ${t.confere ?? 'sem rodapé'}.`
  ]
  for (const f of t.itens.falhos) l.push(`- FALHOU: ${f}`)
  for (const f of t.itens.agrupadoresFalhos) l.push(`- agrupador FALHOU: ${f}`)
  for (const p of t.itens.pulados) l.push(`- pulado: ${p}`)
  for (const p of t.itens.agrupadoresPulados) l.push(`- agrupador pulado (os testes dentro dele não entram no rodapé): ${p}`)
  return l
}

export const hashCurto = (v) => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 12)
