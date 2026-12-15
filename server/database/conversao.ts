/**
 * Conversão do banco do motor sql.js para o motor nativo (node:sqlite, WAL) e a reversão (rollback de motor).
 * Usado pela CLI `scripts/motor-banco.ts` e pelos testes; nunca roda sozinho. Ver docs/operacao/persistencia.md.
 *
 * Conversão (passos 1–10): integridade antes → cópia de segurança verificada → abertura nativa (a abertura normal
 * do rickOS: migrações transacionais, cópia pré-conversão, WAL) → compatibilidade de schema → WAL e durabilidade
 * → tabelas/índices/dados preservados → operações representativas (escrita confirmada e desfeita, leitura de
 * todas as tabelas) → fechamento (checkpoint) → reabertura → integridade depois e impressão igual à de antes.
 *
 * Reversão: ninguém escrevendo (trava) → integridade → schema aceito pelo release de destino → checkpoint
 * COMPLETO confirmado → journal_mode=DELETE confirmado → fechamento sem -wal, cabeçalho de journal clássico →
 * verificação independente (sql.js, se instalado; node:sqlite somente leitura) com a mesma impressão de antes.
 * Nenhum passo apaga -wal/-shm à mão; qualquer falha para antes de perder dados e diz o estado em que ficou.
 *
 * A "impressão" é user_version + o SQL do schema + contagem e sha256 do conteúdo de cada tabela (linhas em ordem de
 * rowid). Só contagens e hashes saem nos relatórios: nenhum conteúdo.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { setConfig } from '../config'
import type { BancoSql } from './bancoSql'
import * as dbm from './db'
import * as nativo from './nativo'
import { adquirirTrava, estadoDaTrava, liberarTrava } from './trava'
import * as sql from './sql'

export interface Impressao {
  versao: number
  schemaSha: string
  objetos: string[]
  tabelas: Record<string, { linhas: number; sha: string }>
}

export interface Passo {
  n: number
  nome: string
  ok: boolean
  detalhe?: string
}

export class ErroDeConversao extends Error {
  constructor(
    mensagem: string,
    readonly passos: Passo[]
  ) {
    super(`[rickOS] ${mensagem}`)
    this.name = 'ErroDeConversao'
  }
}

/** Impressão lógica de um banco aberto (qualquer motor). */
export function impressao(b: BancoSql): Impressao {
  const linhas = (q: string): unknown[][] => b.exec(q)[0]?.values ?? []
  const schema = linhas("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name")
  const tabelas: Impressao['tabelas'] = {}
  for (const [tipo, nome] of schema) {
    if (tipo !== 'table') continue
    const h = crypto.createHash('sha256')
    let n = 0
    for (const r of linhas(`SELECT * FROM "${String(nome).replace(/"/g, '""')}" ORDER BY rowid`)) {
      h.update(JSON.stringify(r, (_k, v) => (v instanceof Uint8Array ? `blob:${Buffer.from(v).toString('base64')}` : v)))
      h.update('\n')
      n++
    }
    tabelas[String(nome)] = { linhas: n, sha: h.digest('hex') }
  }
  return {
    versao: Number(linhas('PRAGMA user_version')[0]?.[0] ?? 0),
    schemaSha: crypto.createHash('sha256').update(JSON.stringify(schema)).digest('hex'),
    objetos: schema.map(([t, n]) => `${t}:${n}`),
    tabelas
  }
}

/** Impressão de um ARQUIVO por uma conexão própria somente leitura (vê o WAL, se houver). */
export function impressaoDoArquivo(arq: string): Impressao & { integridade: string } {
  const d = nativo.abrir(arq, { fk: false, somenteLeitura: true })
  try {
    const b = nativo.bancoSql(d)
    return { ...impressao(b), integridade: String(b.exec('PRAGMA integrity_check')[0]?.values[0]?.[0]) }
  } finally {
    d.close()
  }
}

/** Diferenças entre duas impressões (tabelas que mudaram, objetos que sumiram). Vazio = iguais. */
export function diferencas(a: Impressao, b: Impressao): string[] {
  const out: string[] = []
  if (a.versao !== b.versao) out.push(`user_version ${a.versao} → ${b.versao}`)
  for (const o of a.objetos) if (!b.objetos.includes(o)) out.push(`objeto ausente: ${o}`)
  for (const [t, v] of Object.entries(a.tabelas)) {
    const w = b.tabelas[t]
    if (!w) continue
    if (w.linhas !== v.linhas) out.push(`${t}: ${v.linhas} → ${w.linhas} linhas`)
    else if (w.sha !== v.sha) out.push(`${t}: conteúdo diferente`)
  }
  return out
}

const cabecalhoJournal = (arq: string): [number, number] => {
  const b = Buffer.alloc(20)
  const fd = fs.openSync(arq, 'r')
  try {
    fs.readSync(fd, b, 0, 20, 0)
  } finally {
    fs.closeSync(fd)
  }
  return [b[18], b[19]] // 1,1 = journal clássico (rollback); 2,2 = WAL
}
const walPendente = (arq: string): boolean => fs.existsSync(`${arq}-wal`) && fs.statSync(`${arq}-wal`).size > 0

function exigirSemEscritor(arq: string): void {
  const t = estadoDaTrava(arq)
  if (t.situacao === 'ativa' || t.situacao === 'indeterminada') throw new Error(`[rickOS] outro processo detém a trava de escrita deste banco (${t.situacao}); encerre o rickOS antes. Nada foi alterado.`)
}

/** Só testes: falha simulada no passo N (para provar o estado em que cada falha deixa o banco). */
const falhaSimulada = (n: number, passo: number | undefined): void => {
  if (passo === n) throw new Error(`falha simulada no passo ${n}`)
}

export interface RelatorioConversao {
  passos: Passo[]
  copiaDeSeguranca: string
  antes: Impressao
  depois: Impressao
  pragmas: Record<string, unknown> | null
}

/**
 * Converte o banco de `dataDir` para o motor nativo e verifica. O processo não pode ter outro banco aberto.
 * Em falha, lança ErroDeConversao com os passos já feitos; o banco fica íntegro (antes do passo 3, intocado) e a
 * cópia de segurança (passo 2) é a volta garantida.
 */
export async function converterParaNativo(dataDir: string, o: { falharNoPasso?: number } = {}): Promise<RelatorioConversao> {
  await dbm.prepararMigracoesDeModulos()
  const passos: Passo[] = []
  const arq = path.join(dataDir, 'timetracker.db')
  const motorAntes = process.env.RICKOS_MOTOR_BANCO
  const passo = async <T>(n: number, nome: string, fn: () => T | Promise<T>): Promise<T> => {
    try {
      const r = await fn()
      falhaSimulada(n, o.falharNoPasso)
      passos.push({ n, nome, ok: true })
      return r
    } catch (e) {
      passos.push({ n, nome, ok: false, detalhe: e instanceof Error ? e.message : String(e) })
      throw new ErroDeConversao(`conversão parou no passo ${n} (${nome}): ${e instanceof Error ? e.message : String(e)}`, passos)
    }
  }
  try {
    const antes = await passo(1, 'integridade antes', () => {
      if (!fs.existsSync(arq)) throw new Error('não há banco nesta pasta')
      exigirSemEscritor(arq)
      const i = impressaoDoArquivo(arq)
      if (i.integridade !== 'ok') throw new Error(`integrity_check: ${i.integridade.slice(0, 200)}`)
      if (i.versao > dbm.versaoAlvo()) throw new Error(`schema v${i.versao} mais novo que o deste build (v${dbm.versaoAlvo()})`)
      return i
    })
    const copia = await passo(2, 'cópia de segurança verificada', () => {
      const destino = path.join(dataDir, `pre-conversao-nativo-manual-${dbm.carimboLocal()}-${crypto.randomBytes(3).toString('hex')}.db`)
      const d = nativo.abrir(arq, { fk: false, somenteLeitura: true })
      try {
        nativo.copiaConsistente(d, destino)
      } finally {
        d.close()
      }
      const c = impressaoDoArquivo(destino)
      const dif = diferencas(antes, c)
      if (c.integridade !== 'ok' || dif.length) throw new Error(`a cópia não confere (${c.integridade}; ${dif.join('; ')})`)
      return destino
    })
    await passo(3, 'abertura pelo motor nativo', async () => {
      process.env.RICKOS_MOTOR_BANCO = 'nativo'
      dbm.closeDb()
      dbm.recarregarDoArquivo()
      setConfig({ dataDir })
      await dbm.getDb()
    })
    await passo(4, 'compatibilidade de schema', async () => {
      const v = (await dbm.getDb()).exec('PRAGMA user_version')[0].values[0][0]
      if (v !== dbm.versaoAlvo()) throw new Error(`user_version ${String(v)} depois da abertura (esperado ${dbm.versaoAlvo()})`)
    })
    const pragmas = await passo(5, 'WAL e durabilidade', () => {
      const p = dbm.pragmasDoBanco()
      if (!p || p.journal_mode !== 'wal') throw new Error(`journal_mode ${String(p?.journal_mode)}`)
      if (p.synchronous !== 2 && p.synchronous !== 3 && nativo.perfilConfigurado() !== 'normal') throw new Error(`synchronous ${String(p.synchronous)}`)
      return p
    })
    await passo(6, 'tabelas, índices e dados preservados', async () => {
      const agora = impressao(await dbm.getDb())
      // com migração (schema antigo), só se exige que nada do que existia tenha sumido; sem migração, igualdade total
      const dif = diferencas(antes, agora).filter((d) => antes.versao === dbm.versaoAlvo() || /ausente/.test(d))
      if (dif.length) throw new Error(dif.join('; '))
    })
    await passo(7, 'operações representativas', async () => {
      const chave = `rickos_conversao_sonda_${crypto.randomBytes(4).toString('hex')}`
      await sql.tx((c) => c.run('INSERT INTO settings (key, value) VALUES (?, ?)', [chave, 'x']))
      if ((await sql.ler((c) => sql.one<{ value: string }>(c, 'SELECT value FROM settings WHERE key = ?', [chave])))?.value !== 'x') throw new Error('escrita confirmada não foi lida de volta')
      await sql.tx((c) => c.run('DELETE FROM settings WHERE key = ?', [chave]))
      await sql
        .tx((c) => {
          c.run('INSERT INTO settings (key, value) VALUES (?, ?)', [chave, 'desfeita'])
          throw new Error('desfazer')
        })
        .catch(() => undefined)
      if (await sql.ler((c) => sql.one(c, 'SELECT 1 FROM settings WHERE key = ?', [chave]))) throw new Error('transação desfeita deixou rastro')
      for (const t of Object.keys(antes.tabelas)) await sql.ler((c) => sql.one(c, `SELECT count(*) FROM "${t.replace(/"/g, '""')}"`))
    })
    await passo(8, 'fechamento (checkpoint)', () => {
      dbm.closeDb()
      if (walPendente(arq)) throw new Error('o -wal ficou com conteúdo depois do fechamento')
    })
    await passo(9, 'reabertura', async () => {
      dbm.recarregarDoArquivo()
      await dbm.getDb()
      if (dbm.pragmasDoBanco()?.journal_mode !== 'wal') throw new Error('reabriu fora do WAL')
      dbm.closeDb()
    })
    const depois = await passo(10, 'integridade depois', () => {
      const i = impressaoDoArquivo(arq)
      const dif = diferencas(antes, i).filter((d) => antes.versao === dbm.versaoAlvo() || /ausente/.test(d))
      if (i.integridade !== 'ok' || dif.length) throw new Error(`${i.integridade}; ${dif.join('; ')}`)
      const [w, r] = cabecalhoJournal(arq)
      if (w !== 2 || r !== 2) throw new Error(`cabeçalho do arquivo não está em WAL (${w},${r})`)
      return i
    })
    return { passos, copiaDeSeguranca: copia, antes, depois, pragmas }
  } finally {
    dbm.closeDb()
    if (motorAntes === undefined) delete process.env.RICKOS_MOTOR_BANCO
    else process.env.RICKOS_MOTOR_BANCO = motorAntes
  }
}

export interface RelatorioReversao {
  passos: Passo[]
  antes: Impressao
  verificacao: { motor: 'sql.js' | 'node:sqlite'; integridade: string; diferencas: string[] }
}

async function carregarSqlJs(): Promise<null | ((bytes: Uint8Array) => BancoSql & { close(): void })> {
  try {
    const initSqlJs = (await import('sql.js')).default
    const SQL = await initSqlJs({ locateFile: () => path.join(path.dirname(require.resolve('sql.js')), 'sql-wasm.wasm') })
    return (bytes) => new SQL.Database(bytes) as unknown as BancoSql & { close(): void }
  } catch {
    return null
  }
}

/**
 * Prepara o banco de `dataDir` para voltar a um release com o motor sql.js: checkpoint completo, journal clássico,
 * sem -wal. Exige que ninguém esteja escrevendo (o rickOS encerrado). `schemaMaximo` = o maior schema que o release
 * de destino abre. Em falha: antes do passo 5 nada mudou; do 5 em diante o banco é um arquivo íntegro e
 * autocontido (os dois motores o abrem) e repetir é seguro.
 */
export async function reverterParaSqlJs(dataDir: string, o: { schemaMaximo: number; falharNoPasso?: number }): Promise<RelatorioReversao> {
  await dbm.prepararMigracoesDeModulos()
  const passos: Passo[] = []
  const arq = path.join(dataDir, 'timetracker.db')
  let d: nativo.DatabaseSync | null = null
  let travado = false
  const passo = async <T>(n: number, nome: string, fn: () => T | Promise<T>): Promise<T> => {
    try {
      const r = await fn()
      falhaSimulada(n, o.falharNoPasso)
      passos.push({ n, nome, ok: true })
      return r
    } catch (e) {
      passos.push({ n, nome, ok: false, detalhe: e instanceof Error ? e.message : String(e) })
      throw new ErroDeConversao(`reversão parou no passo ${n} (${nome}): ${e instanceof Error ? e.message : String(e)}`, passos)
    }
  }
  try {
    await passo(1, 'nenhum escritor (trava)', () => {
      if (!fs.existsSync(arq)) throw new Error('não há banco nesta pasta')
      exigirSemEscritor(arq)
      adquirirTrava(arq)
      travado = true
    })
    const antes = await passo(2, 'integridade', () => {
      // só leitura até o schema ser aceito: uma reversão recusada não pode nem fazer checkpoint do WAL ao fechar
      const ro = nativo.abrir(arq, { fk: false, somenteLeitura: true })
      try {
        const b = nativo.bancoSql(ro)
        const qc = String(b.exec('PRAGMA integrity_check')[0]?.values[0]?.[0])
        if (qc !== 'ok') throw new Error(`integrity_check: ${qc.slice(0, 200)}`)
        return impressao(b)
      } finally {
        ro.close()
      }
    })
    await passo(3, 'schema aceito pelo release de destino', () => {
      if (antes.versao > o.schemaMaximo)
        throw new Error(
          `o banco está no schema v${antes.versao} e o destino abre até v${o.schemaMaximo}${antes.versao > dbm.VERSAO_LEGADA ? ` (há migração por módulo: acima de v${dbm.VERSAO_LEGADA} a reversão de motor não existe mais)` : ''}: restaure a cópia pré-migração (rollback.mjs --restaurar-banco)`
        )
    })
    await passo(4, 'checkpoint completo confirmado', () => {
      d = nativo.abrir(arq, { fk: false })
      const r = d!.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get() as { busy: number; log: number; checkpointed: number }
      if (r.busy !== 0 || (r.log !== -1 && r.log !== r.checkpointed)) throw new Error(`checkpoint incompleto (busy ${r.busy}, log ${r.log}, transferidos ${r.checkpointed}): há leitor ou escritor externo; nada foi alterado`)
    })
    await passo(5, 'journal clássico (DELETE) confirmado', () => {
      const m = Object.values(d!.prepare('PRAGMA journal_mode = DELETE').get() as object)[0]
      if (String(m).toLowerCase() !== 'delete') throw new Error(`journal_mode ficou ${String(m)}`)
    })
    await passo(6, 'fechamento sem -wal; cabeçalho clássico', () => {
      d!.close()
      d = null
      if (fs.existsSync(`${arq}-wal`)) throw new Error('o -wal continua existindo')
      const [w, r] = cabecalhoJournal(arq)
      if (w !== 1 || r !== 1) throw new Error(`cabeçalho (${w},${r}) não é o do journal clássico`)
    })
    const verificacao = await passo(7, 'verificação independente', async () => {
      const abrirSqlJs = await carregarSqlJs()
      if (abrirSqlJs) {
        const s = abrirSqlJs(fs.readFileSync(arq))
        try {
          return { motor: 'sql.js' as const, integridade: String(s.exec('PRAGMA integrity_check')[0]?.values[0]?.[0]), diferencas: diferencas(antes, impressao(s)) }
        } finally {
          s.close()
        }
      }
      const i = impressaoDoArquivo(arq)
      return { motor: 'node:sqlite' as const, integridade: i.integridade, diferencas: diferencas(antes, i) }
    })
    if (verificacao.integridade !== 'ok' || verificacao.diferencas.length)
      throw new ErroDeConversao(`verificação independente falhou (${verificacao.integridade}; ${verificacao.diferencas.join('; ')})`, passos)
    return { passos, antes, verificacao }
  } finally {
    if (d) (d as nativo.DatabaseSync).close()
    if (travado) liberarTrava(arq)
  }
}
