import { createTodo } from '../tarefas/publico'

/** Item no Inbox criado por uma automação, pela API pública de tarefas (aiGenerated = 1, como sempre foi). */
export async function criarNoInbox(titulo: string, corpo: string, origem: 'agent' | 'rule', prioridade: number): Promise<void> {
  await createTodo(titulo, corpo, 'inbox', origem, prioridade, null, null, 1)
}
