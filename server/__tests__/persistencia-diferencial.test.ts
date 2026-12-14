/**
 * Teste diferencial da camada de persistência: a MESMA sequência roteirizada de operações (pelas funções públicas
 * dos módulos), sobre um banco sintético novo, com relógio e geração de IDs fixados, tem de produzir o MESMO dump
 * do arquivo gravado em disco. A referência (fixtures/persistencia-diferencial.json) foi gerada com a
 * implementação anterior à consolidação dos helpers SQL; qualquer mudança de comportamento aparece aqui.
 *
 * O dump é lido do ARQUIVO (não da memória): também prova que toda escrita confirmada já estava persistida.
 * Regerar a referência (só quando a mudança de dados for intencional): RICKOS_GRAVAR_REFERENCIA=1.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { it } from 'node:test'
import { compararComReferencia, dumpDoArquivo, fixarRelogioEIds } from './fixtures/diferencial'

const REFERENCIA = path.join(__dirname, 'fixtures', 'persistencia-diferencial.json')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-diferencial-'))
process.env.RICKOS_DATA_DIR = dir

// relógio e IDs fixos
fixarRelogioEIds('2026-01-15T12:00:00.000Z')

async function roteiro(): Promise<void> {
  const q = { ...(await import('../database/queries')), ...(await import('../tarefas/repo')), ...(await import('../timetracker/repo')), ...(await import('../projetos/repo')) }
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

it('mesma sequência de operações → mesmo dump do arquivo gravado (referência anterior à consolidação)', async () => {
  await roteiro()
  compararComReferencia(await dumpDoArquivo(path.join(dir, 'timetracker.db')), REFERENCIA)
})
