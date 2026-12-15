#!/usr/bin/env node
/**
 * Medição de uma máquina para a Fase 6C (Compute), PERFIL rickOS: quanto custa preparar, validar e transferir um commit
 * do rickOS. É referência de infraestrutura e de carga pequena; tarefas de outros projetos (e cargas sintéticas longas)
 * se medem com medir-tarefas.mjs. Sem dependências além de Node e git; não precisa do rickOS rodando.
 *
 *   node medir-maquina.mjs --commit <sha completo> --origem <url|caminho> [opções]
 *
 *   --commit <sha>             OBRIGATÓRIO: o mesmo commit publicado nas duas máquinas (nunca "main")
 *   --origem <url|caminho>     OBRIGATÓRIO: de onde clonar (a URL do repositório público, ou um caminho local = "modo
 *                              local", a linha de base). Sem padrão embutido: o script não carrega endereços.
 *   --relatorio <pasta>        onde gravar o relatório sanitizado; padrão ./rickos-medicao (fica depois da limpeza)
 *   --motores nativo,sqljs     motores da suíte; padrão os dois
 *   --sem-aquecido             pula a segunda rodada (cache do npm e node_modules já prontos)
 *   --sem-suite                pula a suíte (só instalação, typecheck e build)
 *   --suites-concorrentes      também mede as suítes dos dois motores AO MESMO TEMPO
 *   --carga-de-fundo <spec>    cenário "máquina em uso": carga sintética durante tudo, ex.: cpu:4,io:2,mem:2048
 *                              (N processos de CPU, N escritores com fsync, um processo segurando MB). Só processos
 *                              criados pelo script; nada de fora é tocado.
 *   --sem-sonda                desliga a sonda de responsividade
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
 * Medidas: ver nucleo.mjs (parede, CPU, maior processo, pico da árvore, memória disponível × pressão × swap, carga,
 * responsividade). As vagas do pesado.ts ficam na pasta temporária: a suíte nunca espera por sessões de fora; a
 * espera pela vaga e a execução aparecem separadas. Os typechecks rodam sem o cache incremental do tsc (limpo antes),
 * mais uma medida com ele. Contagem de testes: rodapé do runner (agrupadores "describe" à parte), conferido item a item.
 */
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { argumentos, ambienteCurto, arred, cabecalhoDaMaquina, criarSessao, descreverMaquina, emParalelo, gravarRelatorio, iniciarCargaDeFundo, lerTap, medir as medirNucleo, referenciaDaSonda, secaoDeTestes, tabelaDeEtapas } from './nucleo.mjs'

const VERSAO_DO_SCRIPT = 2
const { opt, flag } = argumentos()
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

const { TMP, sanitizar, limpar, aoLimpar } = criarSessao({
  prefixo: 'rickos-medicao-',
  manter: flag('--manter'),
  trocasExtras: [...(alvoSsh ? [[alvoSsh, '<destino>']] : []), ...(modoLocal ? [[path.resolve(origem), '<origem-local>']] : [])]
})
const HOME_FALSO = path.join(TMP, 'home')
const CACHE_NPM = path.join(TMP, 'npm-cache')
const REPO = path.join(TMP, 'repo')
for (const d of [HOME_FALSO, CACHE_NPM]) fs.mkdirSync(d, { recursive: true })
function ambiente(extra = {}) {
  return ambienteCurto({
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
  })
}
let sonda = null
const medir = (nome, cmd, args, o = {}) => medirNucleo(nome, cmd, args, { cwd: REPO, env: ambiente(), referencia: sonda, sanitizar, ...o })

// ── etapas ────────────────────────────────────────────────────────────────────────────────────────────────────────
const relatorio = { versaoDoScript: VERSAO_DO_SCRIPT, iniciadoEm: new Date().toISOString(), etapas: [], avisos: [] }
const versao = (c, a) => {
  const r = spawnSync(c, a, { encoding: 'utf8', env: ambiente() })
  return r.status === 0 ? r.stdout.trim().split('\n')[0] : 'indisponível'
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

async function suite(rotulo, motor) {
  const tap = path.join(TMP, `suite-${rotulo}-${motor}.tap`)
  const r = await medir(`suite ${motor} (${rotulo})`, process.execPath, [
    '--import', 'tsx', 'scripts/pesado.ts', '--descricao', `medicao ${motor}`, '--',
    'tsx', '--test', '--test-reporter=tap', `--test-reporter-destination=${tap}`, '--test-reporter=dot', '--test-reporter-destination=stdout',
    '--import', './server/__tests__/isolamento.ts', ...globsDaSuite()
  ], { env: ambiente({ RICKOS_MOTOR_BANCO: motor, PATH: `${path.join(REPO, 'node_modules', '.bin')}${path.delimiter}${process.env.PATH}` }) })
  return { ...r, testes: lerTap(tap, sanitizar) }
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
  const conc = await emParalelo(`typecheck ×2 + build:web CONCORRENTES (${rotulo})`, [tscS, tscW, build])
  etapas.push({ ...conc, somaSequencialS: arred(seq.reduce((a, e) => a + e.paredeS, 0)) })
  // o caso comum numa worktree que já compilou antes: com o cache incremental
  etapas.push(await medir(`typecheck servidor INCREMENTAL (${rotulo})`, 'tsc', ['-p', 'tsconfig.node.json', '--noEmit'], { env: comBin }))
  if (!flag('--sem-suite')) {
    for (const m of motores) etapas.push(await suite(rotulo, m))
    if (flag('--suites-concorrentes') && motores.length > 1) {
      etapas.push(await emParalelo(`suítes ${motores.join(' + ')} CONCORRENTES (${rotulo})`, motores.map((m) => () => suite(`${rotulo}-concorrente`, m))))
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
  relatorio.maquina = { ...descreverMaquina(relatorio.avisos, TMP), npm: versao(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['-v']) }
  if (!flag('--sem-sonda')) relatorio.sonda = sonda = referenciaDaSonda()
  const fundo = iniciarCargaDeFundo(opt('--carga-de-fundo'), path.join(TMP, 'tmp'))
  aoLimpar(fundo.parar)
  relatorio.cargaDeFundo = fundo.descricao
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
  gravarRelatorio(pastaRelatorio, 'medicao', relatorio, sanitizar, resumo)
  process.exitCode = falha ? 1 : 0
}

function resumo(r) {
  const linhas = [`# Medição rickOS (${r.maquina?.plataforma ?? '?'} ${r.maquina?.arquitetura ?? ''})`, '']
  linhas.push(`- Commit: \`${r.commit ?? '?'}\` · lockfile sha256 \`${(r.lockfileSha256 ?? '?').slice(0, 16)}…\` · origem: ${r.origem} · npm ${r.maquina?.npm} · arquivos de teste: ${r.arquivosDeTeste ?? '?'}`)
  linhas.push(...cabecalhoDaMaquina(r), '', ...tabelaDeEtapas(r.etapas ?? []))
  linhas.push('', 'Leitura: "disponível"/"livre" baixos com pressão normal e sem swap é cache em uso; pressão em aviso/crítico ou swap subindo é falta real de memória. Sonda: quantas vezes mais lento um trabalho fixo (CPU) e a partida de um processo ficaram, comparado com o início.')
  const comTestes = (r.etapas ?? []).flatMap((e) => [e, ...(e.partes ?? [])]).filter((x) => x.testes)
  for (const e of comTestes) linhas.push(...secaoDeTestes(e))
  const tr = r.transferencia ?? { estado: 'não executada' }
  linhas.push('', `## Transferência: ${tr.estado}`)
  if (tr.motivo) linhas.push(`- ${tr.motivo}`)
  if (tr.tamanhoMb != null) linhas.push(`- bundle completo: ${tr.tamanhoMb} MB · só o último commit: ${tr.tamanhoDeltaKb} KB · vazão: ${tr.vazaoMbps ?? '—'} Mbit/s`)
  for (const e of tr.etapas ?? []) linhas.push(`- ${e.etapa}: código ${e.codigo}, ${e.paredeS} s`)
  linhas.push('', `Temporário removido: ${r.temporarioRemovido ? 'sim' : 'NÃO'}`)
  return linhas.join('\n') + '\n'
}
