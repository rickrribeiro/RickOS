/**
 * Diferencial do núcleo de Estudos que ainda morava no hub (Fase 5, Onda 4): tópicos, roteiro (nós: criar, editar,
 * reordenar, mover, excluir), anotações, flashcards (criar, editar, revisar, excluir), tentativas de quiz, contagem
 * de revisões por dia e exportação/importação de um tópico, sobre banco sintético novo com relógio, fuso e IDs
 * fixos. Referência gerada ANTES de mover o código; regerar só com mudança intencional: RICKOS_GRAVAR_REFERENCIA=1.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { it } from 'node:test'
import { compararComReferencia, dumpDoArquivo, dumpEmbutido, fixarRelogioEIds, leiturasNoDump } from '../../__tests__/fixtures/diferencial'

process.env.TZ = 'UTC'
const REFERENCIA = path.join(__dirname, 'fixtures', 'diferencial-topicos.json')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-estudos-diferencial-'))
process.env.RICKOS_DATA_DIR = dir
fixarRelogioEIds('2026-06-15T08:00:00.000Z')

/** Funções do domínio, de onde estiverem (o roteiro não muda quando o código muda de arquivo). */
async function est() {
  return { ...(await import('../../database/queries')), ...(await import('../topicos')) }
}

it('Estudos (tópicos, roteiro, notas, flashcards): mesmo roteiro → mesmo arquivo gravado e mesmas leituras', async () => {
  const q = await est()
  const leituras: unknown[] = []
  const ler = async (nome: string, f: () => Promise<unknown>): Promise<void> => void leituras.push([nome, await f()])

  const ts = await q.createStudyTopic('Tópico Sintético', 'linguagens', 'ativo', '2026-12-31', 2, '#224466')
  const outro = await q.createStudyTopic('Outro Tópico', null, 'planejado', null, 0, '#000000')
  await q.updateStudyTopic(outro.id, 'Outro Tópico 2', 'exatas', 'pausado', '2027-01-01', 1, '#111111')

  const raiz = await q.createStudyNode(ts.id, null, 'Fundamentos', 'base', 4)
  const filho1 = await q.createStudyNode(ts.id, raiz.id, 'Tipos', null, 1.5)
  const filho2 = await q.createStudyNode(ts.id, raiz.id, 'Funções', 'descrição', null)
  const filho3 = await q.createStudyNode(ts.id, raiz.id, 'Módulos', null, 2)
  const solto = await q.createStudyNode(ts.id, null, 'Avançado', null, null)
  await q.updateStudyNode(filho1.id, 'Tipos básicos', 'editado', 'concluido', 2.25)
  await q.reorderStudyNode(filho3.id, raiz.id, 0)
  await q.moveStudyNode(filho2.id, 'down')
  await q.moveStudyNode(filho2.id, 'up')
  await q.reorderStudyNode(solto.id, raiz.id, 1)
  await q.deleteStudyNode((await q.createStudyNode(ts.id, null, 'apagar', null, null)).id)

  await q.saveStudyNote(ts.id, null, '# Nota do tópico')
  await q.saveStudyNote(ts.id, filho1.id, 'nota do nó')
  await q.saveStudyNote(ts.id, filho1.id, 'nota do nó (editada)')

  const c1 = await q.createStudyFlashcard(ts.id, filho1.id, 'frente 1', 'verso 1')
  const c2 = await q.createStudyFlashcard(ts.id, null, 'frente 2', 'verso 2')
  await q.updateStudyFlashcard(c2.id, 'frente 2b', 'verso 2b')
  await q.reviewStudyFlashcard(c1.id, 2.6, 1, 1, '2026-06-16T08:00:00.000Z', '2026-06-15T08:00:00.000Z', 'good')
  await q.reviewStudyFlashcard(c1.id, 2.46, 6, 2, '2026-06-22T08:00:00.000Z', '2026-06-16T08:00:00.000Z', 'hard')
  await q.reviewStudyFlashcard(c2.id, 2.5, 0, 0, '2026-06-15T08:10:00.000Z', '2026-06-15T08:00:00.000Z')
  await q.deleteStudyFlashcard((await q.createStudyFlashcard(outro.id, null, 'apagar', 'x')).id)
  await q.createStudyQuizAttempt(ts.id, 7, 10, 125_000)
  await q.createStudyQuizAttempt(ts.id, 10, 10, null)

  await ler('topicos', () => q.getStudyTopics())
  await ler('nos', () => q.getStudyNodes(ts.id))
  await ler('todosOsNos', () => q.getAllStudyNodes())
  await ler('todasAsNotas', () => q.getAllStudyNotes())
  await ler('notaDoTopico', () => q.getStudyNote(ts.id, null))
  await ler('notaDoNo', () => q.getStudyNote(ts.id, filho1.id))
  await ler('cartoes', () => q.getStudyFlashcards())
  await ler('cartoesDoTopico', () => q.getStudyFlashcards(ts.id))
  await ler('vencidos', () => q.getDueFlashcards('2026-06-20T00:00:00.000Z'))
  await ler('revisoesPorDia', () => q.getStudyReviewCountsByDay('2026-06-01T00:00:00.000Z', '2026-07-01T00:00:00.000Z'))
  await ler('quiz', () => q.getStudyQuizAttempts(ts.id))
  const pacote = (await q.getStudyBundle(ts.id))!
  leituras.push(['pacote', pacote])
  leituras.push(['dumpAntesDaImportacao', await dumpEmbutido(path.join(dir, 'timetracker.db'))])

  await ler('importado', () => q.importStudyBundle(pacote))
  await q.deleteStudyTopic(outro.id)
  await ler('topicosDepois', () => q.getStudyTopics())

  const dump = await dumpDoArquivo(path.join(dir, 'timetracker.db'))
  leiturasNoDump(dump, '__leituras', leituras)
  compararComReferencia(dump, REFERENCIA)
})
