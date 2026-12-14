#!/usr/bin/env node
/**
 * Medição de uma máquina para a Fase 6C (Compute): quanto custa preparar, validar e transferir um commit do rickOS.
 * Arquivo único, sem dependências além de Node e git, e não precisa do rickOS rodando. Roda em Linux, WSL2 e macOS.
 *
 *   node medir-maquina.mjs --commit <sha completo> [opções]
 *
 *   --commit <sha>             OBRIGATÓRIO: o mesmo commit publicado nas duas máquinas (nunca "main")
 *   --origem <url|caminho>     OBRIGATÓRIO: de onde clonar (a URL do repositório público, ou um caminho local = "modo
 *                              local", a linha de base). Sem padrão embutido: o script não carrega endereços.
 *   --relatorio <pasta>        onde gravar o relatório sanitizado; padrão ./rickos-medicao (fica depois da limpeza)
 *   --motores nativo,sqljs     motores da suíte; padrão os dois
 *   --sem-aquecido             pula a segunda rodada (cache do npm e node_modules já prontos)
 *   --sem-suite                pula a suíte (só instalação, typecheck e build)
 *   --suites-concorrentes      também mede as suítes dos dois motores AO MESMO TEMPO
 *   --transferir-para <alvo>   mede a transferência de um git bundle por SSH para <alvo> (um Host do SEU ~/.ssh/config
 *                              ou usuario@host). Sem esta opção, a transferência fica "pendente". Nada é configurado:
 *                              usa o SSH como está, com BatchMode (sem senha interativa), sem encaminhar o agente e sem
 *                              desligar a verificação da chave do host.
 *   --manter                   não apaga a pasta temporária (diagnóstico)
 *
 * Isolamento: tudo numa pasta temporária nova; HOME, cache do npm, pasta de dados (RICKOS_DATA_DIR) e vagas de
 * tarefas (RICKOS_TAREFAS_DIR) apontam para dentro dela; o ambiente passado aos comandos é uma lista curta (sem
 * tokens, chaves de IA, credenciais de nuvem). O relatório não leva caminhos, nome de usuário, nome da máquina,
 * endereço do destino nem IPs. No fim, a pasta temporária é apagada (também em erro e Ctrl-C).
 *
 * Medidas: parede de cada etapa; CPU (usuário + sistema) e maior processo (RSS) via /usr/bin/time quando existe
 * (Linux: pacote "time"); sem ele, CPU pelos contadores do /proc (Linux) ou "indisponível". Durante cada etapa,
 * amostra por segundo a menor memória disponível (Linux: MemAvailable; macOS: indisponível) e a maior carga (loadavg).
 * Os typechecks rodam sem o cache incremental do tsc (limpo antes), mais uma medida com ele.
 */
import { spawn, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const VERSAO_DO_SCRIPT = 1

// ── argumentos ────────────────────────────────────────────────────────────────────────────────────────────────────
const argv = process.argv.slice(2)
const opt = (n) => {
  const i = argv.indexOf(n)
  return i >= 0 ? argv[i + 1] : undefined
}
const flag = (n) => argv.includes(n)
const commitPedido = opt('--commit')
if (!commitPedido || !/^[0-9a-f]{40}$/i.test(commitPedido)) {
  console.error('uso: node medir-maquina.mjs --commit <sha de 40 caracteres> --origem <url|caminho> [--transferir-para ...]')
  console.error('Use o MESMO commit publicado nas duas máquinas (git rev-parse <commit>), não um nome de branch.')
  process.exit(2)
}
const origem = opt('--origem')
if (!origem) {
  console.error('informe --origem <URL do repositório público | caminho local do repositório>')
  process.exit(2)
}
const modoLocal = !/^(https?|ssh|git):\/\/|^[^/]+@[^:]+:/.test(origem)
const pastaRelatorio = path.resolve(opt('--relatorio') ?? 'rickos-medicao')
const motores = (opt('--motores') ?? 'nativo,sqljs').split(',').map((s) => s.trim()).filter(Boolean)
for (const m of motores) if (!['nativo', 'sqljs'].includes(m)) (console.error(`motor desconhecido: ${m}`), process.exit(2))
const alvoSsh = opt('--transferir-para')
if (alvoSsh && !/^[A-Za-z0-9._@-]+$/.test(alvoSsh)) (console.error('--transferir-para: use só o nome do Host (ou usuario@host), sem opções'), process.exit(2))

// ── sanitização: nada de caminho, usuário, máquina, destino ou IP no relatório ───────────────────────────────────
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-medicao-')))
const trocas = [
  [TMP, '<tmp>'],
  [os.tmpdir(), '<tmpdir>'],
  [os.homedir(), '~'],
  [process.cwd(), '<cwd>'],
  ...(alvoSsh ? [[alvoSsh, '<destino>']] : []),
  ...(modoLocal ? [[path.resolve(origem), '<origem-local>']] : []),
  [os.hostname(), '<maquina>'],
  [os.userInfo().username, '<usuario>']
].filter(([de]) => de && de.length > 2)
function sanitizar(texto) {
  let s = String(texto)
  for (const [de, para] of trocas) s = s.split(de).join(para)
  s = s.replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, '<ip>').replace(/\b[0-9a-f]{0,4}(:[0-9a-f]{0,4}){3,7}\b/gi, (m) => (m.includes('::') || m.split(':').length > 4 ? '<ip>' : m))
  return s
}

// ── ambiente isolado ──────────────────────────────────────────────────────────────────────────────────────────────
const HOME_FALSO = path.join(TMP, 'home')
const CACHE_NPM = path.join(TMP, 'npm-cache')
const REPO = path.join(TMP, 'repo')
for (const d of [HOME_FALSO, CACHE_NPM]) fs.mkdirSync(d, { recursive: true })
const PASSA = ['PATH', 'LANG', 'LC_ALL', 'TERM', 'TZ', 'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'no_proxy', 'SystemRoot', 'ComSpec']
function ambiente(extra = {}) {
  const env = {}
  for (const k of PASSA) if (process.env[k] !== undefined) env[k] = process.env[k]
  return {
    ...env,
    HOME: HOME_FALSO,
    USERPROFILE: HOME_FALSO,
    TMPDIR: path.join(TMP, 'tmp'),
    npm_config_cache: CACHE_NPM,
    npm_config_update_notifier: 'false',
    npm_config_fund: 'false',
    npm_config_audit: 'false',
    RICKOS_DATA_DIR: path.join(TMP, 'dados'),
    RICKOS_TAREFAS_DIR: path.join(TMP, 'vagas'),
    CI: '1',
    ...extra
  }
}
fs.mkdirSync(path.join(TMP, 'tmp'), { recursive: true })

// ── medição de um comando ─────────────────────────────────────────────────────────────────────────────────────────
const TIME = ['/usr/bin/time'].find((f) => fs.existsSync(f)) ?? null
const TIME_GNU = TIME ? spawnSync(TIME, ['-f', '%e', 'true'], { encoding: 'utf8' }).status === 0 : false
const PROC = fs.existsSync('/proc/self/stat')
function cpuDosFilhosProc() {
  // campos 16 e 17 (cutime, cstime) do /proc/self/stat: CPU dos filhos já coletados, em ticks
  try {
    const f = fs.readFileSync('/proc/self/stat', 'utf8').split(') ')[1].split(' ')
    const tck = Number(spawnSync('getconf', ['CLK_TCK'], { encoding: 'utf8' }).stdout.trim()) || 100
    return (Number(f[13]) + Number(f[14])) / tck
  } catch {
    return null
  }
}

/** Roda e mede. Nunca lança: devolve o resultado com o código. */
function medir(nome, cmd, args, { cwd = REPO, env = ambiente(), log } = {}) {
  return new Promise((resolve) => {
    let programa = cmd
    let lista = args
    if (TIME && TIME_GNU) [programa, lista] = [TIME, ['-f', '__MEDIDA__ %e %U %S %M', cmd, ...args]]
    else if (TIME && process.platform === 'darwin') [programa, lista] = [TIME, ['-l', cmd, ...args]]
    const cpuAntes = !TIME && PROC ? cpuDosFilhosProc() : null
    const amostras = { livreMin: memoriaDisponivel(), cargaMax: os.loadavg()[0] }
    const amostrador = setInterval(() => {
      const m = memoriaDisponivel()
      if (m != null) amostras.livreMin = Math.min(amostras.livreMin ?? m, m)
      amostras.cargaMax = Math.max(amostras.cargaMax, os.loadavg()[0])
    }, 1000)
    const ini = process.hrtime.bigint()
    const saidaLog = log ? fs.openSync(log, 'w') : 'ignore'
    const filho = spawn(programa, lista, { cwd, env, stdio: ['ignore', saidaLog, 'pipe'] })
    let err = ''
    filho.stderr.on('data', (d) => {
      err += d
      if (err.length > 4_000_000) err = err.slice(-2_000_000)
      if (log) fs.appendFileSync(log, d)
    })
    filho.on('close', (codigo) => {
      clearInterval(amostrador)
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
      const r = {
        etapa: nome,
        codigo,
        paredeS: arred(parede),
        cpuS: cpu == null ? 'indisponível' : arred(cpu),
        paralelismoMedio: cpu == null ? 'indisponível' : arred(cpu / parede),
        maiorProcessoMb: rssMb == null ? 'indisponível' : Math.round(rssMb),
        menorMemoriaDisponivelMb: amostras.livreMin == null ? 'indisponível' : Math.round(amostras.livreMin / 1024 / 1024),
        maiorCarga1min: arred(amostras.cargaMax)
      }
      console.log(`  ${codigo === 0 ? 'ok ' : 'ERRO'} ${nome}: ${r.paredeS} s de parede, CPU ${r.cpuS} s`)
      resolve(r)
    })
    filho.on('error', (e) => {
      clearInterval(amostrador)
      resolve({ etapa: nome, codigo: -1, erro: sanitizar(e.message), paredeS: 0 })
    })
  })
}
const arred = (n) => Math.round(n * 10) / 10

/**
 * Memória disponível de verdade: no Linux, MemAvailable do /proc/meminfo (o os.freemem é o MemFree, que ignora o
 * cache). No macOS não há equivalente simples sem privilégios: null = "indisponível" (o os.freemem lá fica sempre perto de zero).
 */
function memoriaDisponivel() {
  if (process.platform !== 'linux') return null
  try {
    const m = fs.readFileSync('/proc/meminfo', 'utf8').match(/^MemAvailable:\s+(\d+) kB/m)
    return m ? Number(m[1]) * 1024 : null
  } catch {
    return null
  }
}

// ── limpeza garantida ─────────────────────────────────────────────────────────────────────────────────────────────
let limpo = false
function limpar() {
  if (limpo || flag('--manter')) return
  limpo = true
  try {
    fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 3 })
  } catch {
    /* melhor esforço; o relatório diz se sobrou */
  }
}
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => (console.error(`\n${s}: limpando a pasta temporária`), limpar(), process.exit(130)))

// ── etapas ────────────────────────────────────────────────────────────────────────────────────────────────────────
const relatorio = { versaoDoScript: VERSAO_DO_SCRIPT, iniciadoEm: new Date().toISOString(), etapas: [], avisos: [] }
const versao = (c, a) => {
  const r = spawnSync(c, a, { encoding: 'utf8', env: ambiente() })
  return r.status === 0 ? r.stdout.trim().split('\n')[0] : 'indisponível'
}

function ambienteDaMaquina() {
  const wsl = process.platform === 'linux' && /microsoft/i.test(fs.existsSync('/proc/version') ? fs.readFileSync('/proc/version', 'utf8') : '')
  const cpus = os.cpus()
  if (wsl && (TMP.startsWith('/mnt/') || process.cwd().startsWith('/mnt/'))) relatorio.avisos.push('pasta em /mnt/ (disco do Windows): I/O muito mais lento; rode a partir de ~ dentro do Linux')
  if (!TIME) relatorio.avisos.push('/usr/bin/time ausente: maior processo indisponível' + (PROC ? '; CPU pelo /proc' : '; CPU indisponível') + ' (Debian/Ubuntu: sudo apt install time)')
  return {
    so: `${os.type()} ${os.release()}`,
    plataforma: process.platform,
    arquitetura: process.arch,
    wsl,
    cpu: cpus[0]?.model?.trim() ?? 'indisponível',
    nucleosLogicos: os.availableParallelism?.() ?? cpus.length,
    memoriaTotalMb: Math.round(os.totalmem() / 1024 / 1024),
    memoriaDisponivelInicialMb: memoriaDisponivel() == null ? 'indisponível' : Math.round(memoriaDisponivel() / 1024 / 1024),
    cargaInicial: os.loadavg().map(arred),
    node: process.version,
    npm: versao('npm', ['-v']),
    git: versao('git', ['--version']),
    medidaDeCpu: TIME ? (TIME_GNU ? 'GNU time' : 'BSD time -l') : PROC ? '/proc (sem pico de memória)' : 'indisponível'
  }
}

const globsDaSuite = () => {
  const arqs = []
  const base = path.join(REPO, 'server')
  for (const f of fs.readdirSync(path.join(base, '__tests__'))) if (f.endsWith('.test.ts')) arqs.push(`server/__tests__/${f}`)
  for (const d of fs.readdirSync(base)) {
    const t = path.join(base, d, '__tests__')
    if (d !== '__tests__' && fs.existsSync(t) && fs.statSync(t).isDirectory()) for (const f of fs.readdirSync(t)) if (f.endsWith('.test.ts')) arqs.push(`server/${d}/__tests__/${f}`)
  }
  return arqs.sort()
}

/** Pulados e falhos de um TAP (só itens do tipo teste; o TAP do Node 24 não diz o arquivo), sanitizados. */
function lerTap(arq) {
  const out = { total: 0, passaram: 0, falharam: [], pulados: [] }
  if (!fs.existsSync(arq)) return out
  const linhas = fs.readFileSync(arq, 'utf8').split('\n')
  for (let i = 0; i < linhas.length; i++) {
    const m = linhas[i].match(/^\s*(not ok|ok) \d+ - (.*?)(\s+#\s+(SKIP|TODO)\b.*)?$/)
    if (!m) continue
    let tipo = null
    for (let j = i + 1; j < Math.min(i + 12, linhas.length) && !tipo; j++) tipo = linhas[j].match(/^\s*type: '(\w+)'/)?.[1] ?? null
    if (tipo !== 'test') continue
    out.total++
    const nome = sanitizar(m[2])
    if (m[4] === 'SKIP') out.pulados.push(`${nome}${m[3] ? ` (${sanitizar(m[3].replace(/^\s+#\s+SKIP\s*/, ''))})` : ''}`)
    else if (m[1] === 'not ok') out.falharam.push(nome)
    else out.passaram++
  }
  return out
}

async function suite(rotulo, motor) {
  const tap = path.join(TMP, `suite-${rotulo}-${motor}.tap`)
  const r = await medir(`suite ${motor} (${rotulo})`, process.execPath, [
    '--import', 'tsx', 'scripts/pesado.ts', '--descricao', `medicao ${motor}`, '--',
    'tsx', '--test', '--test-reporter=tap', `--test-reporter-destination=${tap}`, '--test-reporter=dot', '--test-reporter-destination=stdout',
    '--import', './server/__tests__/isolamento.ts', ...globsDaSuite()
  ], { env: ambiente({ RICKOS_MOTOR_BANCO: motor, PATH: `${path.join(REPO, 'node_modules', '.bin')}${path.delimiter}${process.env.PATH}` }) })
  return { ...r, testes: lerTap(tap) }
}

async function rodada(rotulo) {
  console.log(`\n▸ rodada ${rotulo}`)
  fs.rmSync(path.join(REPO, 'node_modules'), { recursive: true, force: true })
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
  const etapas = []
  etapas.push(await medir(`npm ci (${rotulo})`, npm, ['ci', '--no-audit', '--no-fund']))
  if (etapas[0].codigo !== 0) return etapas
  const bin = path.join(REPO, 'node_modules', '.bin')
  const comBin = ambiente({ PATH: `${bin}${path.delimiter}${process.env.PATH}` })
  // sem cache incremental do tsc em cada medição (senão a etapa seguinte herda o trabalho da anterior)
  const limparIncremental = () => {
    for (const f of fs.readdirSync(REPO)) if (f.endsWith('.tsbuildinfo')) fs.rmSync(path.join(REPO, f), { force: true })
    fs.rmSync(path.join(REPO, 'node_modules', '.tmp'), { recursive: true, force: true })
  }
  const tscS = () => medir(`typecheck servidor (${rotulo})`, 'tsc', ['-p', 'tsconfig.node.json', '--noEmit'], { env: comBin })
  const tscW = () => medir(`typecheck front (${rotulo})`, 'tsc', ['-p', 'tsconfig.web.json', '--noEmit'], { env: comBin })
  const build = () => medir(`build:web (${rotulo})`, npm, ['run', '-s', 'build:web'], { env: comBin })
  // sequencial
  limparIncremental()
  const seq = [await tscS(), await tscW(), await build()]
  etapas.push(...seq)
  // concorrente: as mesmas três etapas ao mesmo tempo
  limparIncremental()
  const ini = Date.now()
  const conc = await Promise.all([tscS(), tscW(), build()])
  etapas.push({
    etapa: `typecheck ×2 + build:web CONCORRENTES (${rotulo})`,
    codigo: conc.every((c) => c.codigo === 0) ? 0 : 1,
    paredeS: arred((Date.now() - ini) / 1000),
    somaSequencialS: arred(seq.reduce((a, e) => a + e.paredeS, 0)),
    partes: conc
  })
  // o caso comum numa worktree que já compilou antes: com o cache incremental
  etapas.push(await medir(`typecheck servidor INCREMENTAL (${rotulo})`, 'tsc', ['-p', 'tsconfig.node.json', '--noEmit'], { env: comBin }))
  if (!flag('--sem-suite')) {
    for (const m of motores) etapas.push(await suite(rotulo, m))
    if (flag('--suites-concorrentes') && motores.length > 1) {
      const ini2 = Date.now()
      const partes = await Promise.all(motores.map((m) => suite(`${rotulo}-concorrente`, m)))
      etapas.push({ etapa: `suítes ${motores.join(' + ')} CONCORRENTES (${rotulo})`, codigo: partes.every((p) => p.codigo === 0) ? 0 : 1, paredeS: arred((Date.now() - ini2) / 1000), partes })
    }
  }
  return etapas
}

async function transferencia() {
  if (!alvoSsh) return { estado: 'pendente', motivo: 'sem --transferir-para: nenhuma conexão configurada foi informada; nada foi simulado' }
  const bundle = path.join(TMP, 'snapshot.bundle')
  const delta = path.join(TMP, 'delta.bundle')
  const r = { estado: 'medido', etapas: [] }
  // bundle precisa de uma ref (um sha solto dá "empty bundle"): ref própria, só neste clone temporário
  spawnSync('git', ['update-ref', 'refs/heads/medicao', commitPedido], { cwd: REPO })
  r.etapas.push(await medir('git bundle (histórico até o commit)', 'git', ['bundle', 'create', bundle, 'medicao'], {}))
  const pai = spawnSync('git', ['rev-parse', `${commitPedido}^`], { cwd: REPO, encoding: 'utf8' }).stdout.trim()
  if (pai) r.etapas.push(await medir('git bundle (só o último commit)', 'git', ['bundle', 'create', delta, `${pai}..medicao`], {}))
  r.tamanhoMb = fs.existsSync(bundle) ? arred(fs.statSync(bundle).size / 1024 / 1024) : null
  r.tamanhoDeltaKb = fs.existsSync(delta) ? Math.round(fs.statSync(delta).size / 1024) : null
  // SSH como o usuário já configurou: sem senha interativa, sem agente, sem encaminhamentos; a chave do host é verificada
  const sshOpts = ['-o', 'BatchMode=yes', '-o', 'ForwardAgent=no', '-o', 'ClearAllForwardings=yes', '-o', 'ConnectTimeout=15']
  const envSsh = { ...ambiente(), HOME: os.homedir(), SSH_AUTH_SOCK: process.env.SSH_AUTH_SOCK ?? '' }
  const dir = spawnSync('ssh', [...sshOpts, alvoSsh, 'mktemp -d'], { encoding: 'utf8', env: envSsh, timeout: 30_000 })
  const remoto = dir.status === 0 ? dir.stdout.trim() : ''
  if (!/^\/[\w./-]+$/.test(remoto)) return { ...r, estado: 'falhou', motivo: sanitizar(`ssh ${alvoSsh}: ${(dir.stderr || 'sem resposta').trim().split('\n').pop()}`) }
  try {
    r.etapas.push(await medir('scp do bundle completo', 'scp', [...sshOpts, '-q', bundle, `${alvoSsh}:${remoto}/s.bundle`], { env: envSsh }))
    if (fs.existsSync(delta)) r.etapas.push(await medir('scp do bundle do último commit', 'scp', [...sshOpts, '-q', delta, `${alvoSsh}:${remoto}/d.bundle`], { env: envSsh }))
    r.etapas.push(await medir('clone a partir do bundle (no destino)', 'ssh', [...sshOpts, alvoSsh, `git clone -q -b medicao ${remoto}/s.bundle ${remoto}/w && test "$(git -C ${remoto}/w rev-parse HEAD)" = ${commitPedido}`], { env: envSsh }))
    const s = r.etapas.find((e) => e.etapa === 'scp do bundle completo')
    if (s?.codigo === 0 && r.tamanhoMb) r.vazaoMbps = arred((r.tamanhoMb * 8) / Math.max(s.paredeS, 0.01))
  } finally {
    spawnSync('ssh', [...sshOpts, alvoSsh, `rm -rf ${remoto}`], { env: envSsh, timeout: 30_000 })
  }
  for (const e of r.etapas) e.etapa = sanitizar(e.etapa)
  return r
}

async function main() {
  console.log(`rickOS · medição de máquina (temporário: ${TMP})`)
  relatorio.maquina = ambienteDaMaquina()
  relatorio.origem = modoLocal ? 'local (linha de base)' : 'remota (URL informada)'
  console.log('\n▸ clone')
  const clone = await medir('git clone', 'git', ['clone', '-q', '--no-checkout', modoLocal ? path.resolve(origem) : origem, REPO], { cwd: TMP })
  relatorio.etapas.push(clone)
  if (clone.codigo !== 0) throw new Error('clone falhou')
  const co = spawnSync('git', ['checkout', '-q', '--detach', commitPedido], { cwd: REPO, encoding: 'utf8' })
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim()
  if (co.status !== 0 || head !== commitPedido.toLowerCase()) throw new Error(`commit ${commitPedido} não encontrado na origem (está publicado?)`)
  relatorio.commit = head
  relatorio.lockfileSha256 = crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO, 'package-lock.json'))).digest('hex')
  relatorio.arquivosDeTeste = globsDaSuite().length
  relatorio.etapas.push(...(await rodada('fria')))
  if (!flag('--sem-aquecido')) relatorio.etapas.push(...(await rodada('aquecida')))
  console.log('\n▸ transferência')
  relatorio.transferencia = await transferencia()
}

let falha = null
try {
  await main()
} catch (e) {
  falha = e instanceof Error ? e.message : String(e)
  console.error(`\nERRO: ${sanitizar(falha)}`)
} finally {
  relatorio.terminadoEm = new Date().toISOString()
  relatorio.erro = falha ? sanitizar(falha) : null
  relatorio.cargaFinal = os.loadavg().map(arred)
  limpar()
  relatorio.temporarioRemovido = !fs.existsSync(TMP)
  fs.mkdirSync(pastaRelatorio, { recursive: true })
  const nome = `medicao-${relatorio.maquina?.plataforma ?? process.platform}-${relatorio.iniciadoEm.replace(/[:.]/g, '-')}`
  const json = sanitizar(JSON.stringify(relatorio, null, 2))
  fs.writeFileSync(path.join(pastaRelatorio, `${nome}.json`), json)
  fs.writeFileSync(path.join(pastaRelatorio, `${nome}.md`), resumo(JSON.parse(json)))
  console.log(`\nRelatório sanitizado: ${path.join(pastaRelatorio, nome)}.{json,md}`)
  console.log('Confira o arquivo antes de compartilhar.')
  process.exitCode = falha ? 1 : 0
}

function resumo(r) {
  const linhas = [`# Medição rickOS (${r.maquina?.plataforma ?? '?'} ${r.maquina?.arquitetura ?? ''})`, '']
  const m = r.maquina ?? {}
  linhas.push(`- Commit: \`${r.commit ?? '?'}\` · lockfile sha256 \`${(r.lockfileSha256 ?? '?').slice(0, 16)}…\` · origem: ${r.origem}`)
  linhas.push(`- ${m.so} · ${m.cpu} · ${m.nucleosLogicos} núcleos · ${m.memoriaTotalMb} MB · WSL: ${m.wsl ? 'sim' : 'não'}`)
  linhas.push(`- Node ${m.node} · npm ${m.npm} · ${m.git} · CPU medida por: ${m.medidaDeCpu}`)
  linhas.push(`- Carga inicial ${m.cargaInicial?.join(' / ')} · final ${r.cargaFinal?.join(' / ')} · arquivos de teste: ${r.arquivosDeTeste ?? '?'}`)
  if (r.erro) linhas.push(`- **ERRO:** ${r.erro}`)
  for (const a of r.avisos ?? []) linhas.push(`- Aviso: ${a}`)
  linhas.push('', '| Etapa | Código | Parede (s) | CPU (s) | CPU/parede | Maior processo (MB) | Menor disponível (MB) | Carga máx. |', '|---|---|---|---|---|---|---|---|')
  const linha = (e) => linhas.push(`| ${e.etapa} | ${e.codigo} | ${e.paredeS} | ${e.cpuS ?? '—'} | ${e.paralelismoMedio ?? '—'} | ${e.maiorProcessoMb ?? '—'} | ${e.menorMemoriaDisponivelMb ?? '—'} | ${e.maiorCarga1min ?? '—'} |`)
  for (const e of r.etapas ?? []) {
    linha(e)
    if (e.somaSequencialS != null) linhas.push(`| ↳ soma das mesmas etapas em sequência | | ${e.somaSequencialS} | | | | | |`)
  }
  for (const e of (r.etapas ?? []).filter((x) => x.testes)) {
    const t = e.testes
    linhas.push('', `## ${e.etapa}: ${t.total} testes · ${t.passaram} ok · ${t.falharam.length} falharam · ${t.pulados.length} pulados`)
    for (const f of t.falharam) linhas.push(`- FALHOU: ${f}`)
    for (const p of t.pulados) linhas.push(`- pulado: ${p}`)
  }
  const tr = r.transferencia ?? { estado: 'não executada' }
  linhas.push('', `## Transferência: ${tr.estado}`)
  if (tr.motivo) linhas.push(`- ${tr.motivo}`)
  if (tr.tamanhoMb != null) linhas.push(`- bundle completo: ${tr.tamanhoMb} MB · só o último commit: ${tr.tamanhoDeltaKb} KB · vazão: ${tr.vazaoMbps ?? '—'} Mbit/s`)
  for (const e of tr.etapas ?? []) linhas.push(`- ${e.etapa}: código ${e.codigo}, ${e.paredeS} s`)
  linhas.push('', `Temporário removido: ${r.temporarioRemovido ? 'sim' : 'NÃO'}`)
  return linhas.join('\n') + '\n'
}
