/**
 * Diferencial do Time Tracker (Fase 5, complemento B): roteiro representativo das operações do domínio (tags,
 * tarefas cronometradas, início com parada das ativas, edição, exclusão, vínculos com projeto, configuração do dia)
 * e das leituras (listas, ativa, intervalos, estatísticas, horas de estudo), sobre banco sintético novo com relógio,
 * fuso e IDs fixos. O dump do arquivo + o hash das leituras têm de ser IGUAIS à referência (gerada antes de mover o
 * código para server/timetracker/) nos dois motores. Regerar só com mudança intencional: RICKOS_GRAVAR_REFERENCIA=1.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { it } from 'node:test'
import { compararComReferencia, dumpDoArquivo, fixarRelogioEIds, leiturasNoDump } from '../../__tests__/fixtures/diferencial'

process.env.TZ = 'UTC' // estatísticas agrupam por dia LOCAL: o fuso da máquina não pode mudar o resultado
const REFERENCIA = path.join(__dirname, 'fixtures', 'diferencial.json')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-tt-diferencial-'))
process.env.RICKOS_DATA_DIR = dir
fixarRelogioEIds('2026-03-10T15:00:00.000Z')

/** Funções do domínio, de onde estiverem (o roteiro não muda quando o código muda de arquivo). */
async function tt() {
  return { ...(await import('../../database/queries')), ...(await import('../repo')), ...(await import('../../projetos/repo')) }
}

it('Time Tracker: mesmo roteiro → mesmo arquivo gravado e mesmas leituras', async () => {
  const q = await tt()
  const sql = await import('../../database/sql')
  const leituras: unknown[] = []
  const ler = async (nome: string, f: () => Promise<unknown>): Promise<void> => void leituras.push([nome, await f()])

  // tags
  const foco = await q.createTag('Foco', '#336699', 1)
  const pausa = await q.createTag('Pausa', '#999999', 0)
  const apagar = await q.createTag('Temporária', '#ff0000', 1)
  await q.updateTag(pausa.id, 'Pausa curta', '#888888', 0)
  // vínculos com projeto e estudo
  const projeto = await q.createProject('Projeto Sintético', null, null, '#123456')
  await q.setTagProject(foco.id, projeto.id)
  const no = await sql.tx((c) => {
    const topico = c.run("INSERT INTO study_topics (name, createdAt) VALUES ('Tópico sintético', '2026-03-01T00:00:00.000Z')").lastInsertRowid
    return c.run("INSERT INTO study_nodes (topicId, title, createdAt) VALUES (?, 'Nó sintético', '2026-03-01T00:00:00.000Z')", [topico]).lastInsertRowid
  })

  // tarefas: como os canais as fazem (tasks:start para as ativas e cria; tasks:add cria fechada)
  const iniciar = async (titulo: string, tag: number | null, sec: number | null, inicio: string, estudo: number | null = null, proj: number | null = null) => {
    await q.stopAllActiveTasks(inicio)
    return q.createTask(titulo, tag, sec, inicio, null, estudo, proj)
  }
  const t1 = await iniciar('Escrever', foco.id, pausa.id, '2026-03-09T08:00:00.000Z')
  const t2 = await iniciar('Estudar', foco.id, null, '2026-03-09T10:15:00.000Z', no) // para t1
  await q.stopTask(t2.id, '2026-03-09T11:40:00.000Z')
  await q.createTask('Reunião registrada depois', pausa.id, null, '2026-03-09T13:00:00.000Z', '2026-03-09T13:45:00.000Z', null)
  await q.createTask('Na fronteira do dia', foco.id, null, '2026-03-09T23:30:00.000Z', '2026-03-10T00:30:00.000Z')
  const t3 = await iniciar('Revisar', apagar.id, null, '2026-03-10T09:00:00.000Z', null, projeto.id)
  await q.updateTask(t1.id, 'Escrever relatório', foco.id, null, '2026-03-09T08:05:00.000Z', '2026-03-09T10:15:00.000Z')
  await q.setTaskProject(t1.id, projeto.id)
  const descartada = await q.createTask('Descartada', null, null, '2026-03-08T09:00:00.000Z', '2026-03-08T09:10:00.000Z')
  await q.deleteTask(descartada.id)
  await q.updateDayConfig('2026-03-08', 0)
  await q.updateDayConfig('2026-03-09', 1)
  await q.updateDayConfig('2026-03-08', 1) // substitui

  await ler('ativa', () => q.getActiveTask())
  await ler('vinculoDaTag', () => q.projectForTag(foco.id))
  await ler('vinculoSemTag', () => q.projectForTag(null))
  await q.stopAllActiveTasks('2026-03-10T10:30:00.000Z')
  await ler('semAtiva', () => q.getActiveTask())
  await q.deleteTag(apagar.id) // t3 volta para a tag 1
  await ler('tags', () => q.getAllTags())
  await ler('todas', () => q.getAllTasks())
  await ler('intervalo', () => q.getTasksForRange('2026-03-09T00:00:00.000Z', '2026-03-10T00:00:00.000Z'))
  await ler('diario', () => q.getDailyStats('2026-03-08T00:00:00.000Z', '2026-03-10T23:59:59.999Z'))
  await ler('porTag', () => q.getTagStats('2026-03-08T00:00:00.000Z', '2026-03-10T23:59:59.999Z'))
  await ler('horasDeEstudo', () => q.getStudyHoursByTopic())

  const dump = await dumpDoArquivo(path.join(dir, 'timetracker.db'))
  leiturasNoDump(dump, '__leituras', leituras)
  compararComReferencia(dump, REFERENCIA)
})
