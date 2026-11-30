/**
 * L8 — integrações de Links com Estudos e com o Inbox geral. Sem duplicar registros: o link continua único; aqui
 * só há associações. Remover uma associação nunca exclui o link. Tarefas só por ação explícita do usuário.
 * (Projetos já usam `link_projects` desde a L1: seletor no editor, filtro, lote e seção na página do projeto.)
 */
import { createTodo } from '../database/queries'
import { tt } from '../i18n'
import type { EstudoResumo } from '../../shared/links/tipos'
import { agora, all, exec, idValido, idsValidos, ler, linhaOuFalhar, one, texto, tx } from './repo'

export async function listarEstudos(): Promise<EstudoResumo[]> {
  return ler((db) => all<EstudoResumo>(db, "SELECT id, name FROM study_topics ORDER BY CASE status WHEN 'completed' THEN 1 ELSE 0 END, name COLLATE NOCASE"))
}

export async function estudosDoLink(linkId: unknown): Promise<number[]> {
  const lid = idValido(linkId)
  return ler((db) => all<{ topicId: number }>(db, 'SELECT topicId FROM link_study WHERE linkId = ?', [lid]).map((r) => r.topicId))
}

/** Define os tópicos de Estudos de um link (substitui o conjunto). */
export async function definirEstudos(linkId: unknown, topicIds: unknown): Promise<number[]> {
  const lid = idValido(linkId)
  const ids = Array.isArray(topicIds) && topicIds.length === 0 ? [] : idsValidos(topicIds, 200)
  await tx((db) => {
    linhaOuFalhar(db, lid)
    exec(db, 'DELETE FROM link_study WHERE linkId = ?', [lid])
    for (const t of ids) if (one(db, 'SELECT id FROM study_topics WHERE id = ?', [t])) exec(db, 'INSERT INTO link_study (linkId, topicId, createdAt) VALUES (?, ?, ?)', [lid, t, agora()])
  })
  return estudosDoLink(lid)
}

/** Vincula vários links a um tópico (lote). Devolve quantos vínculos novos. */
export async function vincularEstudo(linkIds: unknown, topicId: unknown): Promise<number> {
  const ids = idsValidos(linkIds, 5000)
  const tid = idValido(topicId)
  return tx((db) => {
    if (!one(db, 'SELECT id FROM study_topics WHERE id = ?', [tid])) throw new Error(tt('links.erro.naoEncontrado'))
    let n = 0
    for (const lid of ids) {
      if (!one(db, 'SELECT id FROM links WHERE id = ?', [lid]) || one(db, 'SELECT 1 AS x FROM link_study WHERE linkId = ? AND topicId = ?', [lid, tid])) continue
      exec(db, 'INSERT INTO link_study (linkId, topicId, createdAt) VALUES (?, ?, ?)', [lid, tid, agora()])
      n++
    }
    return n
  })
}

export async function desvincularEstudo(linkId: unknown, topicId: unknown): Promise<void> {
  const lid = idValido(linkId)
  const tid = idValido(topicId)
  await tx((db) => exec(db, 'DELETE FROM link_study WHERE linkId = ? AND topicId = ?', [lid, tid]))
}

/**
 * "Criar tarefa no Inbox" a partir de um link: título e descrição revisados pelo usuário; a nota da tarefa leva o
 * endereço do link e a associação fica em `link_todos` (referência preservada nos dois sentidos).
 */
export async function criarTarefa(linkId: unknown, titulo: unknown, descricao: unknown): Promise<{ todoId: number }> {
  const lid = idValido(linkId)
  const title = texto(titulo, 300)
  if (!title) throw new Error(tt('links.erro.dadosInvalidos'))
  const desc = texto(descricao, 4000)
  const l = await ler((db) => linhaOuFalhar(db, lid))
  const todo = await createTodo(title, [desc, `🔗 ${l.url}`].filter(Boolean).join('\n\n'), 'inbox', 'links')
  await tx((db) => exec(db, 'INSERT OR IGNORE INTO link_todos (linkId, todoId, createdAt) VALUES (?, ?, ?)', [lid, todo.id, agora()]))
  return { todoId: todo.id }
}

export async function tarefasDoLink(linkId: unknown): Promise<Array<{ id: number; title: string; status: string }>> {
  const lid = idValido(linkId)
  return ler((db) => all(db, 'SELECT t.id, t.title, t.status FROM link_todos lt JOIN todos t ON t.id = lt.todoId WHERE lt.linkId = ? ORDER BY t.id DESC', [lid]))
}
