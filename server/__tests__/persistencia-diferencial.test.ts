/**
 * Teste diferencial da camada de persistência: a MESMA sequência roteirizada de operações (pelas funções públicas
 * dos módulos), sobre um banco sintético novo, com relógio e geração de IDs fixados, tem de produzir o MESMO dump
 * do arquivo gravado em disco. A referência (fixtures/persistencia-diferencial.json) foi gerada com a
 * implementação anterior à consolidação dos helpers SQL; qualquer mudança de comportamento aparece aqui.
 *
 * O dump é lido do ARQUIVO (não da memória): também prova que toda escrita confirmada já estava persistida.
 * Regerar a referência (só quando a mudança de dados for intencional): RICKOS_GRAVAR_REFERENCIA=1.
 */
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, it, mock } from 'node:test'
import { DatabaseSync } from 'node:sqlite'

const REFERENCIA = path.join(__dirname, 'fixtures', 'persistencia-diferencial.json')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-diferencial-'))
process.env.RICKOS_DATA_DIR = dir

// relógio e IDs fixos
const AGORA = Date.parse('2026-01-15T12:00:00.000Z')
let seq = 0
const uuidOriginal = crypto.randomUUID
const randomOriginal = Math.random

before(() => {
  mock.timers.enable({ apis: ['Date'], now: AGORA })
  crypto.randomUUID = (() => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`) as typeof crypto.randomUUID
  let r = 0
  Math.random = () => ((r = (r * 9301 + 49297) % 233280) / 233280)
})
after(() => {
  mock.timers.reset()
  crypto.randomUUID = uuidOriginal
  Math.random = randomOriginal
})

async function roteiro(): Promise<void> {
  const q = { ...(await import('../database/queries')), ...(await import('../tarefas/repo')) }
  const tTrabalho = await q.createTag('Trabalho', '#336699', 1)
  const tLazer = await q.createTag('Lazer', '#993366', 0)
  await q.updateTag(tLazer.id, 'Lazer e descanso', '#993366', 0)
  const tarefa = await q.createTask('Escrever relatório', tTrabalho.id, null, '2026-01-15T09:00:00.000Z')
  await q.stopTask(tarefa.id, '2026-01-15T10:30:00.000Z')
  const outra = await q.createTask('Tarefa descartada', null, null, '2026-01-15T11:00:00.000Z')
  await q.deleteTask(outra.id)
  const todo = await q.createTodo('Comprar pão', 'integral', 'todo', 'manual', 1, '2026-01-16')
  await q.updateTodo(todo.id, 'Comprar pão e café', 'integral', 'doing', 2, '2026-01-17', null)
  const lixo = await q.createTodo('Apagar depois', null, 'todo', 'manual')
  await q.deleteTodo(lixo.id)
  const habitos = await import('../habitos/repo')
  const habito = await habitos.createHabit('Ler 20 páginas', 'daily', 1)
  await habitos.toggleHabitEntry(habito.id, '2026-01-15', 1)
  await q.setSetting('teste.diferencial', 'sim')
  await q.createProject('Projeto Exemplo', 'Projeto sintético', null, '#123456')

  const chats = await import('../chats/repo')
  await chats.saveLabel(null, 'Importante', '#ff0000')
  await chats.saveTemplate(null, 'Saudação', 'Olá! Tudo bem?')

  const mem = await import('../memory/repo')
  const m1 = await mem.createMemory('me', { content: 'Prefiro reuniões pela manhã.' })
  const m2 = await mem.createMemory('me', { content: 'Estudo japonês às terças.', tags: ['estudo'] })
  await mem.setPinned('me', m1.id, true)
  await mem.addRelation('me', m1.id, m2.id, 'RELATED_TO')

  const links = await import('../links/repo')
  const l1 = await links.criar({ url: 'https://example.com/artigo', title: 'Artigo sintético', tags: ['Leitura'] })
  await links.criar({ url: 'https://example.org/video', title: 'Vídeo sintético' })
  await links.arquivar(l1.id, true)

  const ent = await import('../entretenimento/repo')
  const obra = await ent.criarObra({ titulo: 'Série Exemplo', tipo: 'serie', status: 'andamento' })
  await ent.atualizarObra(obra.id, { nota: 4 })

  const est = await import('../estudos/repo')
  const topico = await est.createTopic({ name: 'Tópico sintético' })
  await est.createCard({ topicId: topico.id, nodeId: null, front: 'Pergunta?', back: 'Resposta.' })

  const ai = await import('../aiconv/repo')
  const conv = await ai.createConversation({ title: 'Conversa sintética' })
  await ai.createTurn(conv.id, 'Explique o teste diferencial.')
}

/** Dump canônico do arquivo gravado: por tabela, nº de linhas e sha256 das linhas em ordem de rowid. */
async function dumpDoArquivo(arquivo: string): Promise<Record<string, { linhas: number; sha256: string }>> {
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
    const out: Record<string, { linhas: number; sha256: string }> = {}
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

it('mesma sequência de operações → mesmo dump do arquivo gravado (referência anterior à consolidação)', async () => {
  await roteiro()
  const atual = await dumpDoArquivo(path.join(dir, 'timetracker.db'))
  if (process.env.RICKOS_GRAVAR_REFERENCIA === '1') {
    fs.writeFileSync(REFERENCIA, JSON.stringify(atual, null, 2) + '\n')
    return
  }
  const ref = JSON.parse(fs.readFileSync(REFERENCIA, 'utf8')) as typeof atual
  // tabela nova e vazia (criada por migração de módulo, sem operação do roteiro que a use) não é mudança de comportamento
  const novaVazia = (t: string): boolean => !(t in ref) && atual[t]?.linhas === 0
  const diferentes = Object.keys({ ...ref, ...atual }).filter((t) => !novaVazia(t) && JSON.stringify(ref[t]) !== JSON.stringify(atual[t]))
  assert.deepEqual(diferentes, [], `tabelas com conteúdo diferente da referência: ${diferentes.join(', ')}`)
})
