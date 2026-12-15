/**
 * Infraestrutura dos testes diferenciais de persistência (persistencia-diferencial.test.ts e os roteiros por
 * domínio da Fase 5): relógio e IDs fixados e o dump canônico do ARQUIVO gravado, lido por um leitor independente do
 * motor da aplicação. A mesma sequência de operações tem de produzir o mesmo dump nos dois motores e antes/depois de
 * um movimento de código.
 */
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import { after, before, mock } from 'node:test'
import { DatabaseSync } from 'node:sqlite'

export type Dump = Record<string, { linhas: number; sha256: string }>

/** Fixa Date (mock do node:test), crypto.randomUUID e Math.random durante o arquivo de teste. */
export function fixarRelogioEIds(agoraIso: string): void {
  let seq = 0
  const uuidOriginal = crypto.randomUUID
  const randomOriginal = Math.random
  before(() => {
    mock.timers.enable({ apis: ['Date'], now: Date.parse(agoraIso) })
    crypto.randomUUID = (() => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`) as typeof crypto.randomUUID
    let r = 0
    Math.random = () => ((r = (r * 9301 + 49297) % 233280) / 233280)
  })
  after(() => {
    mock.timers.reset()
    crypto.randomUUID = uuidOriginal
    Math.random = randomOriginal
  })
}

/** Dump canônico do arquivo gravado: por tabela, nº de linhas e sha256 das linhas em ordem de rowid. */
export async function dumpDoArquivo(arquivo: string): Promise<Dump> {
  // leitor independente do motor da aplicação: uma conexão SQLite nova, somente leitura, que vê o que está no disco
  // (arquivo principal + WAL, se houver) — como o sqlite3 ou outra ferramenta veria
  const db = new DatabaseSync(arquivo, { readOnly: true })
  const val = (sql: string): unknown => Object.values(db.prepare(sql).get() as object)[0]
  try {
    // carimbos do relógio do SQLite (DEFAULT CURRENT_TIMESTAMP etc.) não são fixáveis: viram um marcador. O dia é o
    // do relógio SIMULADO (o sql.js, em WASM, lê o Date do JS; o SQLite nativo lê o relógio do sistema) e também o
    // do relógio real (carimbos gravados pelo motor nativo)
    const dias = [new Date().toISOString().slice(0, 10), String(val("SELECT date('now')"))]
    const normal = (v: unknown): unknown => (typeof v === 'string' && dias.some((d) => v.startsWith(d)) ? '<agora-sqlite>' : v instanceof Uint8Array ? `blob:${Buffer.from(v).toString('base64')}` : v)
    // migrações por módulo (docs/operacao/migracoes-por-modulo.md) sobem o nível e enchem o registro: são do
    // schema, não das operações; o diferencial compara o nível legado e deixa o registro de fora
    const tabelas = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name <> 'rickos_migracoes' ORDER BY name").all().map((r) => String(r.name))
    const temRegistro = !!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'rickos_migracoes'").get()
    const deModulo = temRegistro ? Number(val('SELECT COUNT(*) FROM rickos_migracoes')) : 0
    const out: Dump = {}
    out['__user_version'] = { linhas: Number(val('PRAGMA user_version')) - deModulo, sha256: '' }
    for (const t of tabelas) {
      const st = db.prepare(`SELECT * FROM "${t}" ORDER BY rowid`)
      const colunas = st.columns().map((c) => c.name)
      st.setReturnArrays(true)
      const valores = st.all() as unknown as unknown[][]
      // study_topics.uid vem de randomblob() do próprio SQLite (não fixável): só a presença é comparada
      const valor = (c: string, v: unknown): unknown => (t === 'study_topics' && c === 'uid' ? (v ? '<uid>' : v) : normal(v))
      const linhas = valores.map((v) => JSON.stringify(Object.fromEntries(colunas.map((c, i) => [c, valor(c, v[i])]))))
      out[t] = { linhas: linhas.length, sha256: crypto.createHash('sha256').update(linhas.join('\n')).digest('hex') }
    }
    return out
  } finally {
    db.close()
  }
}

/**
 * Dump para embutir nas leituras: só tabelas com linhas e sem o registro de migrações por módulo. Tabela nova de
 * outro módulo (vazia no roteiro) não muda o resultado, como já acontece na comparação de cima.
 */
export async function dumpEmbutido(arquivo: string): Promise<Dump> {
  const d = await dumpDoArquivo(arquivo)
  return Object.fromEntries(Object.entries(d).filter(([t, v]) => v.linhas > 0 && t !== 'rickos_migracoes'))
}

/** Compara com a referência (ou a grava, com RICKOS_GRAVAR_REFERENCIA=1). Tabela nova e vazia não é diferença. */
export function compararComReferencia(atual: Dump, referencia: string): void {
  if (process.env.RICKOS_GRAVAR_REFERENCIA === '1') {
    fs.writeFileSync(referencia, JSON.stringify(atual, null, 2) + '\n')
    return
  }
  const ref = JSON.parse(fs.readFileSync(referencia, 'utf8')) as Dump
  const novaVazia = (t: string): boolean => !(t in ref) && atual[t]?.linhas === 0
  const diferentes = Object.keys({ ...ref, ...atual }).filter((t) => !novaVazia(t) && JSON.stringify(ref[t]) !== JSON.stringify(atual[t]))
  assert.deepEqual(diferentes, [], `tabelas com conteúdo diferente da referência: ${diferentes.join(', ')}`)
}

/** Resultado de leituras entra no dump como uma "tabela" virtual (hash das respostas em ordem). */
export function leiturasNoDump(dump: Dump, nome: string, respostas: unknown[]): void {
  const linhas = respostas.map((r) => JSON.stringify(r))
  dump[nome] = { linhas: linhas.length, sha256: crypto.createHash('sha256').update(linhas.join('\n')).digest('hex') }
}
