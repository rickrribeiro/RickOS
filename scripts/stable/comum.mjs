// Utilitários dos scripts de release/promoção (Node puro: rodam sem tsx e sem o checkout).
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'

export class ErroRelease extends Error {
  constructor(msg, codigo = 1) {
    super(msg)
    this.codigo = codigo
  }
}

/** Interrompe com erro (lança: os `finally` de limpeza rodam). */
export function sair(msg, codigo = 1) {
  throw new ErroRelease(msg, codigo)
}

/** Roda o corpo do script e converte erros em mensagem + código de saída. */
export function executar(corpo) {
  Promise.resolve()
    .then(corpo)
    .then(
      (codigo) => process.exit(codigo ?? 0),
      (e) => {
        console.error(`[release] ${e instanceof ErroRelease ? e.message : e?.stack ?? e}`)
        process.exit(e instanceof ErroRelease ? e.codigo : 1)
      }
    )
}

export function argumentos(argv = process.argv.slice(2)) {
  const opts = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) opts._.push(a)
    else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) opts[a.slice(2)] = argv[++i]
    else opts[a.slice(2)] = true
  }
  return opts
}

export function rodar(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: opts.capturar ? ['ignore', 'pipe', 'inherit'] : 'inherit', encoding: 'utf8', ...opts })
  if (r.status !== 0) sair(`falhou: ${cmd} ${args.join(' ')} (código ${r.status})`)
  return (r.stdout ?? '').trim()
}

export function lerJson(arq) {
  return JSON.parse(fs.readFileSync(arq, 'utf8'))
}

/** build-info.json válido de um release, ou erro. */
export function infoDoRelease(dir) {
  let b
  try {
    b = lerJson(path.join(dir, 'build-info.json'))
  } catch {
    sair(`${dir} não é um release (build-info.json ausente ou inválido)`)
  }
  if (b.formato !== 1 || b.origem !== 'release' || typeof b.schema !== 'number') sair(`${dir}: build-info.json com formato inesperado`)
  for (const f of ['dist-server/main.js', 'dist-server/backup.js', 'dist/index.html']) if (!fs.existsSync(path.join(dir, f))) sair(`${dir}: release incompleto (falta ${f})`)
  return b
}

/** Versão de schema do banco (cabeçalho SQLite, user_version no offset 60) sem abrir o banco; null se não existe. */
export function schemaDoBanco(dataDir) {
  const arq = path.join(dataDir, 'timetracker.db')
  if (!fs.existsSync(arq)) return null
  const fd = fs.openSync(arq, 'r')
  try {
    const b = Buffer.alloc(100)
    if (fs.readSync(fd, b, 0, 100, 0) < 100 || b.subarray(0, 16).toString('latin1') !== 'SQLite format 3\0') sair('o banco do Stable não tem um cabeçalho SQLite válido; não promova')
    return b.readUInt32BE(60)
  } finally {
    fs.closeSync(fd)
  }
}

/** Nível em que a lista central de migrações foi congelada; releases anteriores a esta conferência não o gravam. */
export const VERSAO_LEGADA_PADRAO = 53

/**
 * Migrações por módulo registradas no banco (`rickos_migracoes`), lidas em modo somente leitura. Abaixo do nível
 * legado não há registro por definição (nível = legado + aplicadas), e o arquivo nem é aberto.
 */
export function migracoesDoBanco(arq, versaoLegada = VERSAO_LEGADA_PADRAO) {
  if (!fs.existsSync(arq)) return []
  const b = Buffer.alloc(100)
  const fd = fs.openSync(arq, 'r')
  try {
    fs.readSync(fd, b, 0, 100, 0)
  } finally {
    fs.closeSync(fd)
  }
  if (b.readUInt32BE(60) <= versaoLegada) return []
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  const db = new DatabaseSync(arq, { readOnly: true })
  try {
    const tem = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'rickos_migracoes'").get()
    return tem ? db.prepare('SELECT chave, checksum FROM rickos_migracoes ORDER BY ordem').all().map((r) => ({ chave: String(r.chave), checksum: String(r.checksum) })) : []
  } finally {
    db.close()
  }
}

/**
 * O release abre este conjunto de migrações aplicadas? Confere o CONJUNTO, não só o nível (dois builds com
 * migrações diferentes podem ter o mesmo nível): toda aplicada é conhecida pelo release, com o mesmo checksum, e
 * tem as dependências aplicadas. O aplicado não precisa ser prefixo da ordem do release (módulos evoluem
 * independentes). Devolve a lista de problemas (vazia = compatível).
 */
export function problemasDoConjunto(aplicadas, info) {
  if (!aplicadas.length) return []
  if (!Array.isArray(info.migracoes)) return [`o release não traz a lista de migrações por módulo (build anterior à conferência) e o banco tem ${aplicadas.length}: não dá para conferir`]
  const doRelease = new Map(info.migracoes.map((m) => [m.chave, m]))
  const feitas = new Set(aplicadas.map((a) => a.chave))
  const problemas = []
  for (const a of aplicadas) {
    const m = doRelease.get(a.chave)
    if (!m) problemas.push(`${a.chave}: aplicada no banco e desconhecida do release`)
    else if (m.checksum !== a.checksum) problemas.push(`${a.chave}: alterada (checksum do banco difere do release)`)
    else for (const d of m.deps ?? []) if (!feitas.has(d)) problemas.push(`${a.chave}: aplicada sem a dependência ${d}`)
  }
  return problemas
}

/** Há um processo vivo segurando a trava do banco do Stable? */
export function servidorAtivo(dataDir) {
  const trava = path.join(fs.realpathSync(dataDir), 'timetracker.db.lock')
  if (!fs.existsSync(trava)) return null
  try {
    const { pid } = lerJson(trava)
    process.kill(pid, 0)
    return pid
  } catch (e) {
    return e.code === 'EPERM' ? -1 : null
  }
}

export function lerInstalacao(inst) {
  const cfgArq = path.join(inst, 'stable.json')
  if (!fs.existsSync(cfgArq)) sair(`${cfgArq} ausente (ver docs/operacao/stable.md)`)
  const c = lerJson(cfgArq)
  if (!c.dataDir || !path.isAbsolute(c.dataDir)) sair('stable.json: dataDir absoluto é obrigatório')
  if (!c.port) sair('stable.json: port é obrigatório')
  return c
}

// ── Runtime Node do Stable (mesma regra do bin/rickos-stable) ──────────────────

/** Versão e ABI de um executável Node, ou null se não executa. */
export function versaoDoNode(exe) {
  const r = spawnSync(exe, ['-p', 'process.versions.node + " " + process.versions.modules'], { encoding: 'utf8' })
  if (r.status !== 0 || !r.stdout) return null
  const [versao, modules] = r.stdout.trim().split(' ')
  return { versao, modules }
}

/** Motivo pelo qual `exe` não pode rodar o release `info` (build-info.json), ou null se pode. */
export function problemaDoNode(exe, info) {
  if (!exe || !fs.existsSync(exe)) return `${exe || '(vazio)'}: não existe`
  const v = versaoDoNode(exe)
  if (!v) return `${exe}: não executou`
  const [maj, min] = v.versao.split('.').map(Number)
  if (maj !== 24 || min < 15) return `${exe}: Node ${v.versao} fora da faixa >=24.15.0 <25`
  if (info?.modules && v.modules !== info.modules) return `${exe}: ABI ${v.modules}, o release foi construído com ABI ${info.modules}`
  return null
}

/**
 * Node que a instalação usa (sem adivinhar): RICKOS_NODE ou o link <inst>/node, compatível com o release.
 * Promoção e rollback não caem para o PATH: o Node do Stable é sempre uma escolha explícita.
 */
export function nodeDaInstalacao(inst, info) {
  const exe = process.env.RICKOS_NODE || path.join(inst, 'node')
  if (!process.env.RICKOS_NODE && !fs.existsSync(exe)) sair(`${exe} ausente: fixe o Node do Stable com --node <caminho> (ver docs/operacao/stable.md, "Runtime Node")`)
  const p = problemaDoNode(exe, info)
  if (p) sair(`Node do Stable incompatível com o release: ${p}. Fixe outro com --node <caminho>`)
  return exe
}

/** Valida `exe` contra o release e aponta <inst>/node para ele (troca atômica do link). */
export function fixarNode(inst, exe, info) {
  const abs = path.resolve(exe)
  const p = problemaDoNode(abs, info)
  if (p) sair(`--node recusado: ${p}`)
  apontar(path.join(inst, 'node'), abs)
  return abs
}

/** Ambiente do processo do Stable: só o necessário. */
export function ambienteStable(c, extra = {}) {
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, RICKOS_ENV: 'stable', RICKOS_DATA_DIR: c.dataDir, RICKOS_PORT: String(c.port), RICKOS_HOST: c.host ?? '127.0.0.1', ...extra }
  if (c.tokenArquivo) env.RICKOS_TOKEN = fs.readFileSync(c.tokenArquivo, 'utf8').trim()
  return env
}

/** Troca atômica de link simbólico (rename por cima). */
export function apontar(link, alvo) {
  const tmp = `${link}.tmp-${process.pid}`
  fs.rmSync(tmp, { force: true })
  fs.symlinkSync(alvo, tmp)
  fs.renameSync(tmp, link)
}

export function alvoDe(link) {
  try {
    return fs.readlinkSync(link)
  } catch {
    return null
  }
}

export function registrar(inst, linha) {
  fs.appendFileSync(path.join(inst, 'historico.log'), `${new Date().toISOString()} ${linha}\n`, { mode: 0o600 })
}

function saude(porta) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: porta, path: '/api/health', timeout: 2000 }, (res) => {
      let d = ''
      res.on('data', (c) => (d += c))
      res.on('end', () => {
        try {
          resolve(JSON.parse(d))
        } catch {
          resolve(null)
        }
      })
    })
    req.on('error', () => resolve(null))
    req.on('timeout', () => req.destroy())
  })
}

/**
 * Sobe o release (como o lançador faria), espera o /api/health e confere ambiente, persistência e schema;
 * depois encerra pelo PID que ele mesmo subiu. Devolve { ok, motivo, codigoSaida }.
 */
export async function verificarSubindo(releaseDir, c, schemaEsperado, extraEnv = {}, limiteMs = 60_000, node = process.execPath) {
  const filho = spawn(node, ['dist-server/main.js'], { cwd: releaseDir, env: ambienteStable(c, extraEnv), stdio: ['ignore', 'inherit', 'inherit'] })
  let saiu = null
  filho.on('exit', (code) => (saiu = code ?? 1))
  const fim = Date.now() + limiteMs
  let h = null
  while (Date.now() < fim && saiu === null) {
    h = await saude(c.port)
    if (h) break
    await new Promise((r) => setTimeout(r, 500))
  }
  let motivo = null
  if (saiu !== null) motivo = `o servidor saiu durante a subida (código ${saiu})`
  else if (!h) motivo = 'o /api/health não respondeu a tempo'
  else if (h.ambiente !== 'stable') motivo = `ambiente ${h.ambiente} (esperado stable)`
  else if (h.persistencia !== 'ok') motivo = 'persistência interrompida'
  else if (h.schema !== schemaEsperado) motivo = `schema ${h.schema} (esperado ${schemaEsperado})`
  let codigoSaida = saiu
  if (saiu === null) {
    filho.kill('SIGTERM')
    codigoSaida = await new Promise((r) => {
      const t = setTimeout(() => {
        filho.kill('SIGKILL')
        r(137)
      }, 15_000)
      filho.on('exit', (code) => {
        clearTimeout(t)
        r(code ?? 1)
      })
    })
    if (!motivo && codigoSaida !== 0) motivo = `o servidor não encerrou de forma limpa (código ${codigoSaida})`
  }
  return { ok: !motivo, motivo, codigoSaida }
}
