import { definirModuloFront } from '../../modulos/tipos'
import { criarTodosApi } from './api'

/** TODO e Inbox no front: `window.api.todos`. */
export const manifesto = definirModuloFront({
  id: 'tarefas',
  paginas: [],
  apis: [{ nome: 'todos', criar: criarTodosApi }]
})
