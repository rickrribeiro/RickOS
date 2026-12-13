/**
 * Reparação dos órfãos de integridade referencial — CLI (ver server/database/reparo/orfaos.ts).
 *
 *   npx tsx scripts/reparar-orfaos.ts --banco <arquivo.db> --saida <pasta>            # simulação (padrão)
 *   npx tsx scripts/reparar-orfaos.ts --banco <arquivo.db> --saida <pasta> --aplicar --plano <sha>
 *
 * - Simulação: deriva o plano do banco ATUAL, grava o arquivo de recuperação (0600, pasta 0700) e o
 *   relatório, executa tudo numa transação e faz ROLLBACK. O arquivo do banco não é tocado.
 * - Aplicar: exige `--plano <sha>` igual ao da simulação aprovada (o sha cobre o conjunto, as ações e o
 *   CONTEÚDO dos registros afetados); adquire a trava de escritor `<banco>.lock` (recusa se outro processo vivo a detém) ou se há servidor/app
 *   do rickOS vivo apontando para este diretório de dados; copia o banco para `<banco>.pre-orfaos-<data>.db`;
 *   grava o novo conteúdo num temporário (fsync) e o verifica ANTES de substituir; confere a origem logo antes
 *   da troca (alteração concorrente → recusa); troca por rename; verifica de novo e, se falhar, volta a cópia.
 * - Banco real (diretório de dados padrão): além disso exige `--autorizo-banco-real <caminho canônico>`.
 * - WAL: com escritas confirmadas só no `<banco>-wal` (app aberto ou encerrado sem checkpoint), recusa nos dois
 *   modos: o arquivo principal sozinho não é o estado atual. Encerre o rickOS normalmente e rode de novo.
 * - Idempotente: sem violações, não faz nada e diz isso.
 * Nada de conteúdo vai para a saída padrão nem para o relatório: só tabelas, IDs de linha e contagens.
 */
import { execFileSync } from 'child_process'
import crypto from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'
import * as nativo from '../server/database/nativo'
import { adquirirTrava } from '../server/database/trava'
import { executar, grupos, montarRecuperacao, planejar, verificarRecuperacao, violacoes, type Recuperacao } from '../server/database/reparo/orfaos'

const arg = (n: string): string | null => {
  const i = process.argv.indexOf(n)
  return i > 0 ? (process.argv[i + 1] ?? null) : null
}
const flag = (n: string): boolean => process.argv.includes(n)
const falhar = (m: string): never => {
  console.error(`[reparar-orfaos] ${m}`)
  process.exit(2)
}
const sha = (b: Uint8Array | string): string => crypto.createHash('sha256').update(b).digest('hex')
const carimbo = (): string => new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-')

const bancoArg = arg('--banco') ?? falhar('informe --banco <arquivo.db>')
const saida = arg('--saida') ?? falhar('informe --saida <pasta> (fora do git)')
const aplicar = flag('--aplicar')
const banco = fs.realpathSync(bancoArg)
const padrao = process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support', 'time-tracker', 'timetracker.db') : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'time-tracker', 'timetracker.db')
const real = fs.existsSync(padrao) && fs.realpathSync(padrao) === banco
if (aplicar && real && arg('--autorizo-banco-real') !== banco) falhar(`banco real: aplicar exige --autorizo-banco-real "${banco}"`)
// Mesma trava de escritor do servidor (server/database/trava.ts): adquirida ANTES de ler o banco e mantida até o
// fim (liberada na saída). Outro processo vivo com a trava → recusa; trava órfã é retomada com segurança.
if (aplicar) {
  try {
    adquirirTrava(banco)
  } catch (e) {
    falhar(`${(e as Error).message.replace(/^\[rickOS\] /, '')} Pare o app antes de aplicar.`)
  }
}

/**
 * Processos que podem escrever neste banco. O sql.js mantém o banco em memória e grava o arquivo inteiro a
 * cada save sem mantê-lo aberto, então `lsof` não basta: procuramos servidores e apps do rickOS vivos cujo
 * diretório de dados (RICKOS_DATA_DIR, ou o padrão) é o deste banco, além de qualquer coisa escutando na porta
 * padrão quando o banco é o real.
 */
function escritoresVivos(): string[] {
  const dir = path.dirname(banco)
  const achados: string[] = []
  let ps = ''
  try {
    ps = execFileSync('ps', ['-axww', '-o', 'pid=,command='], { encoding: 'utf8' })
  } catch {
    return ['não foi possível listar processos (ps); confira manualmente']
  }
  for (const l of ps.split('\n')) {
    const m = l.trim().match(/^(\d+)\s+(.*)$/)
    if (!m || Number(m[1]) === process.pid) continue
    if (!/server\/main\.ts|dist-server\/main|TimeTracker\.app|time-tracker.*(electron|dist-electron)|electron-vite/i.test(m[2])) continue
    let env = ''
    try {
      env = execFileSync('ps', ['eww', '-p', m[1], '-o', 'command='], { encoding: 'utf8' })
    } catch {
      continue // terminou entre as duas leituras
    }
    const d = env.match(/RICKOS_DATA_DIR=(\S+)/)?.[1]
    const alvo = d ? (fs.existsSync(d) ? fs.realpathSync(d) : d) : path.dirname(fs.existsSync(padrao) ? fs.realpathSync(padrao) : padrao)
    if (alvo === dir) achados.push(`pid ${m[1]}: ${m[2].slice(0, 80)}`)
  }
  if (real) {
    try {
      execFileSync('lsof', ['-nP', '-iTCP:4318', '-sTCP:LISTEN'], { encoding: 'utf8' })
      achados.push('algo escuta em :4318 (servidor do rickOS)')
    } catch {
      /* nada escutando */
    }
  }
  return achados
}

const main = async (): Promise<void> => {
  if (aplicar) {
    const vivos = escritoresVivos()
    if (vivos.length) falhar(`há processos que podem escrever neste banco; pare-os antes de aplicar: ${vivos.join(' · ')}`)
  }
  const wal = `${banco}-wal`
  if (fs.existsSync(wal) && fs.statSync(wal).size > 0)
    falhar('há escritas confirmadas só no WAL (rickOS aberto ou encerrado sem checkpoint): encerre o rickOS normalmente e rode de novo; nada foi lido nem alterado')
  const bytes = fs.readFileSync(banco)
  const origem = { arquivo: path.basename(banco), sha256: sha(bytes) }
  // trabalho numa cópia privada (pasta 0700 temporária): o banco original só é trocado no fim, já verificado
  const trabalho = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-orfaos-'))
  process.on('exit', () => fs.rmSync(trabalho, { recursive: true, force: true }))
  const arqTrabalho = path.join(trabalho, 'trabalho.db')
  fs.writeFileSync(arqTrabalho, bytes, { mode: 0o600 })
  const conexao = nativo.abrir(arqTrabalho, { fk: true })
  conexao.exec('PRAGMA journal_mode = DELETE') // a cópia de trabalho fica autocontida (sem -wal) para ser exportada
  const db = nativo.bancoSql(conexao)
  const integ = String(db.exec('PRAGMA integrity_check')[0].values[0][0])
  if (integ !== 'ok') falhar(`integrity_check: ${integ}`)
  db.run('PRAGMA foreign_keys = ON')

  fs.mkdirSync(saida, { recursive: true, mode: 0o700 })
  fs.chmodSync(saida, 0o700)
  const nome = (s: string): string => path.join(saida, s)

  const p = planejar(db)
  const gs = grupos(db, p)
  if (p.violacoes === 0) {
    console.log(JSON.stringify({ banco: origem, violacoes: 0, resultado: 'nada a fazer (idempotente)' }, null, 2))
    return
  }
  const relatorio: Record<string, unknown> = {
    modo: aplicar ? 'aplicar' : 'simulacao',
    banco: { ...origem, real },
    integridade: integ,
    planoSha: p.sha,
    planoShaEstrutural: p.shaEstrutural,
    violacoes: p.violacoes,
    registrosDistintos: p.registros.length,
    registrosVioladores: p.registros.filter((r) => r.origem === 'violacao').length,
    registrosEmCascata: p.registros.filter((r) => r.origem === 'cascata').length,
    excluir: p.registros.filter((r) => r.acao.tipo === 'excluir').length,
    anular: p.registros.filter((r) => r.acao.tipo === 'anular').length,
    paisAusentes: p.paisAusentes,
    grupos: gs,
    bloqueios: p.bloqueios,
    registros: p.registros.map((r) => ({ tabela: r.tabela, rowid: r.rowid, acao: r.acao.tipo === 'anular' ? `anular ${r.acao.colunas.join(',')}` : 'excluir', origem: r.origem, via: r.via ?? null, violadas: r.violadas.map((v) => `${v.coluna}→${v.pai} ${v.onDelete}`) }))
  }
  if (p.bloqueios.length) {
    fs.writeFileSync(nome('relatorio.json'), JSON.stringify(relatorio, null, 2), { mode: 0o600 })
    falhar(`${p.bloqueios.length} bloqueio(s) exigem decisão humana; nada foi alterado (ver relatorio.json)`)
  }
  if (aplicar && arg('--plano') !== p.sha) falhar(`--plano não confere com o plano atual (${p.sha}); refaça e aprove a simulação`)

  // arquivo de recuperação ANTES de qualquer alteração; conferido relendo do disco
  const rec = montarRecuperacao(db, p, origem, new Date().toISOString())
  const arqRec = nome(`recuperacao-${p.sha.slice(0, 12)}.json`)
  if (!fs.existsSync(arqRec)) fs.writeFileSync(arqRec, JSON.stringify(rec, null, 2), { mode: 0o600 })
  const lido = JSON.parse(fs.readFileSync(arqRec, 'utf8')) as Recuperacao
  const errosRec = verificarRecuperacao(lido, p)
  if (errosRec.length) falhar(`arquivo de recuperação inválido: ${errosRec.join('; ')}`)
  fs.writeFileSync(`${arqRec}.sha256`, `${sha(fs.readFileSync(arqRec))}  ${path.basename(arqRec)}\n`, { mode: 0o600 })

  const r = executar(db, p, aplicar)
  relatorio.execucao = r
  relatorio.recuperacao = { arquivo: path.basename(arqRec), sha256: sha(fs.readFileSync(arqRec)), registros: lido.registros.length, registrosSha256: lido.registrosSha256 }
  if (r.violacoesDepois !== 0 || r.efeitosInesperados.length) {
    fs.writeFileSync(nome('relatorio.json'), JSON.stringify(relatorio, null, 2), { mode: 0o600 })
    falhar(`conferência falhou (violações depois: ${r.violacoesDepois}; efeitos inesperados: ${r.efeitosInesperados.length}); ROLLBACK, nada gravado`)
  }
  if (aplicar) {
    const mesmoArquivo = (): boolean => sha(fs.readFileSync(banco)) === origem.sha256
    // 1. cópia de segurança conferida
    const copia = `${banco}.pre-orfaos-${carimbo()}.db`
    fs.copyFileSync(banco, copia, fs.constants.COPYFILE_EXCL)
    fs.chmodSync(copia, 0o600)
    if (sha(fs.readFileSync(copia)) !== origem.sha256) falhar('a cópia de segurança não confere; nada gravado')
    // 2. novo conteúdo num temporário, com fsync, e verificado ANTES de substituir o original
    conexao.close()
    const novo = fs.readFileSync(arqTrabalho)
    const tmp = `${banco}.tmp-orfaos-${process.pid}`
    const fd = fs.openSync(tmp, 'w', 0o600)
    try {
      fs.writeSync(fd, novo)
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
    }
    const conferir = (bytes: Buffer): { integridade: string; violacoes: number } => {
      const arq = path.join(trabalho, `conferir-${crypto.randomBytes(4).toString('hex')}.db`)
      fs.writeFileSync(arq, bytes, { mode: 0o600 })
      const d = nativo.abrir(arq, { fk: true, somenteLeitura: true })
      try {
        const b = nativo.bancoSql(d)
        return { integridade: String(b.exec('PRAGMA integrity_check')[0].values[0][0]), violacoes: violacoes(b).length }
      } finally {
        d.close()
      }
    }
    const doTmp = fs.readFileSync(tmp)
    const vt = conferir(doTmp)
    const falhaInjetada = process.env.RICKOS_TESTE_FALHA_REPARO // só nos testes: exercita a recuperação
    if (sha(doTmp) !== sha(novo) || vt.integridade !== 'ok' || vt.violacoes !== 0 || falhaInjetada === 'temporario') {
      fs.rmSync(tmp, { force: true })
      falhar(`o arquivo novo não passou na verificação (integridade ${vt.integridade}, violações ${vt.violacoes}); o original não foi tocado`)
    }
    // 3. alteração concorrente? confere a origem imediatamente antes de substituir
    if (!mesmoArquivo() || escritoresVivos().length) {
      fs.rmSync(tmp, { force: true })
      falhar('o banco mudou (ou um escritor apareceu) durante a execução; nada gravado')
    }
    fs.renameSync(tmp, banco)
    try {
      const dir = fs.openSync(path.dirname(banco), 'r')
      fs.fsyncSync(dir)
      fs.closeSync(dir)
    } catch {
      /* fsync de diretório indisponível */
    }
    // 4. verificação final; se falhar, volta a cópia de segurança (atômico) e avisa
    const final = fs.readFileSync(banco)
    const vf = conferir(final)
    if (sha(final) !== sha(novo) || vf.integridade !== 'ok' || vf.violacoes !== 0 || falhaInjetada === 'final') {
      const volta = `${banco}.tmp-volta-${process.pid}`
      fs.copyFileSync(copia, volta)
      fs.renameSync(volta, banco)
      falhar(`verificação final falhou; o banco foi restaurado da cópia ${path.basename(copia)} (sha ${sha(fs.readFileSync(banco)) === origem.sha256 ? 'confere' : 'NÃO confere: restaure manualmente'})`)
    }
    relatorio.verificacaoFinal = { ...vf, copiaDeSeguranca: path.basename(copia), sha256Depois: sha(final) }
  }
  fs.writeFileSync(nome('relatorio.json'), JSON.stringify(relatorio, null, 2), { mode: 0o600 })
  console.log(JSON.stringify({ modo: relatorio.modo, planoSha: p.sha, planoShaEstrutural: p.shaEstrutural, violacoes: p.violacoes, registros: p.registros.length, excluir: relatorio.excluir, anular: relatorio.anular, violacoesDepois: r.violacoesDepois, efeitosInesperados: r.efeitosInesperados.length, aplicado: r.aplicado, verificacaoFinal: relatorio.verificacaoFinal ?? null }, null, 2))
}
void main()
