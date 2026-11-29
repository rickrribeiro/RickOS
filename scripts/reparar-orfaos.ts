/**
 * Reparação dos órfãos de integridade referencial — CLI (ver server/database/reparo/orfaos.ts).
 *
 *   npx tsx scripts/reparar-orfaos.ts --banco <arquivo.db> --saida <pasta>            # simulação (padrão)
 *   npx tsx scripts/reparar-orfaos.ts --banco <arquivo.db> --saida <pasta> --aplicar --plano <sha>
 *
 * - Simulação: deriva o plano do banco ATUAL, grava o arquivo de recuperação (0600, pasta 0700) e o
 *   relatório, executa tudo numa transação e faz ROLLBACK. O arquivo do banco não é tocado.
 * - Aplicar: exige `--plano <sha>` igual ao da simulação aprovada (o banco não mudou desde então), recusa
 *   se algum processo vivo detém `<banco>.lock` (app aberto), copia o banco para `<banco>.pre-orfaos-<data>.db`,
 *   confere o arquivo de recuperação, grava de forma atômica e reabre o arquivo para conferir.
 * - Banco real (diretório de dados padrão): além disso exige `--autorizo-banco-real <caminho canônico>`.
 * - Idempotente: sem violações, não faz nada e diz isso.
 * Nada de conteúdo vai para a saída padrão nem para o relatório: só tabelas, IDs de linha e contagens.
 */
import crypto from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'
import initSqlJs from 'sql.js'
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
const trava = `${banco}.lock`
if (aplicar && fs.existsSync(trava)) {
  const pid = Number((JSON.parse(fs.readFileSync(trava, 'utf8')) as { pid?: unknown }).pid)
  let vivo = false
  try {
    process.kill(pid, 0)
    vivo = true
  } catch (e) {
    vivo = (e as NodeJS.ErrnoException).code === 'EPERM'
  }
  if (vivo) falhar(`o processo ${pid} detém ${path.basename(trava)}: pare o app antes de aplicar`)
}

const main = async (): Promise<void> => {
  const SQL = await initSqlJs({ locateFile: () => path.join(path.dirname(require.resolve('sql.js')), 'sql-wasm.wasm') })
  const bytes = fs.readFileSync(banco)
  const origem = { arquivo: path.basename(banco), sha256: sha(bytes) }
  const db = new SQL.Database(bytes)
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
    const copia = `${banco}.pre-orfaos-${carimbo()}.db`
    fs.copyFileSync(banco, copia, fs.constants.COPYFILE_EXCL)
    if (sha(fs.readFileSync(copia)) !== origem.sha256) falhar('a cópia de segurança não confere; nada gravado')
    if (sha(fs.readFileSync(banco)) !== origem.sha256) falhar('o banco mudou durante a execução; nada gravado')
    const tmp = `${banco}.tmp-orfaos-${process.pid}`
    fs.writeFileSync(tmp, Buffer.from(db.export()), { mode: 0o600 })
    fs.renameSync(tmp, banco)
    const db2 = new SQL.Database(fs.readFileSync(banco))
    db2.run('PRAGMA foreign_keys = ON')
    relatorio.verificacaoFinal = { integridade: String(db2.exec('PRAGMA integrity_check')[0].values[0][0]), violacoes: violacoes(db2).length, copiaDeSeguranca: path.basename(copia), sha256Depois: sha(fs.readFileSync(banco)) }
  }
  fs.writeFileSync(nome('relatorio.json'), JSON.stringify(relatorio, null, 2), { mode: 0o600 })
  console.log(JSON.stringify({ modo: relatorio.modo, planoSha: p.sha, violacoes: p.violacoes, registros: p.registros.length, excluir: relatorio.excluir, anular: relatorio.anular, violacoesDepois: r.violacoesDepois, efeitosInesperados: r.efeitosInesperados.length, aplicado: r.aplicado, verificacaoFinal: relatorio.verificacaoFinal ?? null }, null, 2))
}
void main()
