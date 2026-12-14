import { canal, definirContrato, retorno, v } from './contratos/rpc'
import { STATUS_DE_TAREFA, type Todo, type TodoListFilters, type TodoListResult } from './tarefas'

/**
 * Contrato público de TODO e Inbox: `todos:*` (implementação: server/tarefas/rpc.ts; cliente: window.api.todos).
 * Nomes, ordem dos argumentos e retornos são os dos canais legados. Em `create` os argumentos do fim são opcionais
 * (o domínio aplica os padrões de sempre); em `update`, recorrência e tipo AUSENTES mantêm o valor e `null` limpa.
 * Status: `create` exige um dos de STATUS_DE_TAREFA (registro novo); `update` aceita o texto gravado (uma linha
 * antiga com status fora da lista continua editável e pode ser corrigida pela própria edição).
 * Títulos e notas podem vir de links, de IA e de agendamentos: leitura marcada como conteúdo externo.
 * Nenhum canal chama IA, rede ou arquivo (o OCR do Inbox é `inbox:ocr`, fora deste contrato).
 */

const TITULO = 2_000
const NOTAS = 100_000
const CURTO = 64
const DATA = 32
const RECORRENCIA = 1_000
const leitura = { sensibilidade: 'pessoal', efeitos: [], aprovacaoHumana: false, duracaoTipicaMs: 100, conteudo: 'externo' } as const
const escrita = { sensibilidade: 'pessoal', efeitos: ['banco'], reversivel: 'sim', aprovacaoHumana: false, duracaoTipicaMs: 100, conteudo: 'externo' } as const
const exclusao = { ...escrita, reversivel: 'nao', aprovacaoHumana: true } as const

const FILTROS = v.objeto<TodoListFilters>({ search: 'string', status: 'string', projectId: 'number', type: 'string', recurring: 'string', showUpcomingRecurring: 'boolean', today: 'string', doneLimit: 'number' })

export const contratoTodos = definirContrato('todos', {
  getAll: canal({ tipo: 'consulta', args: [v.opcional(v.texto(CURTO))], retorno: retorno<Todo[]>(), agente: leitura, descricao: 'Tarefas (todas ou de um status), prioridade maior e mais recentes primeiro.' }),
  list: canal({ tipo: 'consulta', args: [v.opcional(FILTROS)], retorno: retorno<TodoListResult>(), agente: leitura, descricao: 'Página TODO: filtros, abertas e concluídas paginadas (sem o Inbox).' }),
  create: canal({
    tipo: 'comando',
    args: [
      v.texto(TITULO),
      v.anulavel(v.texto(NOTAS)),
      v.um(STATUS_DE_TAREFA),
      v.texto(CURTO),
      v.opcional(v.inteiro()),
      v.manterOuLimpar(v.texto(DATA)),
      v.manterOuLimpar(v.id()),
      v.opcional(v.inteiro(0, 1)),
      v.manterOuLimpar(v.texto(RECORRENCIA)),
      v.opcional(v.texto(CURTO))
    ],
    retorno: retorno<Todo>(),
    agente: escrita,
    descricao: 'Cria uma tarefa (título, notas, status, origem; prioridade, vencimento, projeto, gerada por IA, recorrência e tipo opcionais). Sem projeto, "[Projeto] título" ou "#projeto" vincula.'
  }),
  update: canal({
    tipo: 'comando',
    args: [v.id(), v.texto(TITULO), v.anulavel(v.texto(NOTAS)), v.texto(CURTO), v.inteiro(), v.anulavel(v.texto(DATA)), v.anulavel(v.id()), v.manterOuLimpar(v.texto(RECORRENCIA)), v.manterOuLimpar(v.texto(CURTO))],
    retorno: retorno<Todo>(),
    agente: escrita,
    descricao: 'Edita uma tarefa. Entrar em done grava doneAt e cria a próxima de uma recorrente; recorrência/tipo ausentes ficam como estão.'
  }),
  delete: canal({ tipo: 'comando', args: [v.id()], retorno: retorno<void>(), agente: exclusao, descricao: 'Exclui a tarefa.' })
})
