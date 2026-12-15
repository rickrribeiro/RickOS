import { canal, definirContrato, retorno, v } from './contratos/rpc'
import type { DailyStats, StudyTopicHours, Tag, TagStats, Task, TaskWithTag } from './timetracker'

/**
 * Contratos públicos do Time Tracker: `tags:*`, `tasks:*`, `stats:*` e `dayConfig:*` (implementação:
 * server/timetracker/rpc.ts; cliente: window.api.tags/tasks/stats/dayConfig). Nomes, ordem dos argumentos e retornos
 * são os dos canais legados. Nenhum canal chama IA, rede ou arquivo.
 *
 * Validação por tipo de operação: criar uma tag exige produtividade 0–3 (o que a interface oferece); EDITAR aceita
 * qualquer inteiro já gravado, para uma linha antiga continuar editável (e corrigível pela própria edição). Datas e
 * horários são ISO do cliente; a fronteira só limita o tamanho.
 */

const NOME = 500
const COR = 64
const TITULO = 2_000
const DATA = 64
const leitura = { sensibilidade: 'pessoal', efeitos: [], aprovacaoHumana: false, duracaoTipicaMs: 100, conteudo: 'proprio' } as const
const escrita = { sensibilidade: 'pessoal', efeitos: ['banco'], reversivel: 'sim', aprovacaoHumana: false, duracaoTipicaMs: 100, conteudo: 'proprio' } as const
const exclusao = { ...escrita, reversivel: 'nao', aprovacaoHumana: true } as const
const tagOuNada = v.anulavel(v.id())

export const contratoTags = definirContrato('tags', {
  getAll: canal({ tipo: 'consulta', args: [], retorno: retorno<Tag[]>(), agente: leitura, descricao: 'Tags do timer, em ordem de criação.' }),
  create: canal({ tipo: 'comando', args: [v.texto(NOME), v.texto(COR), v.inteiro(0, 3)], retorno: retorno<Tag>(), agente: escrita, descricao: 'Cria uma tag (nome, cor, produtividade 0–3).' }),
  update: canal({ tipo: 'comando', args: [v.id(), v.texto(NOME), v.texto(COR), v.inteiro()], retorno: retorno<Tag>(), agente: escrita, descricao: 'Edita uma tag.' }),
  delete: canal({ tipo: 'comando', args: [v.id()], retorno: retorno<void>(), agente: exclusao, descricao: 'Exclui a tag; as tarefas dela passam para a tag 1.' })
})

export const contratoTasks = definirContrato('tasks', {
  getAll: canal({ tipo: 'consulta', args: [], retorno: retorno<TaskWithTag[]>(), agente: leitura, descricao: 'Todas as tarefas cronometradas, com tag, estudo e projeto.' }),
  getForRange: canal({ tipo: 'consulta', args: [v.texto(DATA), v.texto(DATA)], retorno: retorno<TaskWithTag[]>(), agente: leitura, descricao: 'Tarefas que começam no intervalo [início, fim).' }),
  getActive: canal({ tipo: 'consulta', args: [], retorno: retorno<TaskWithTag | null>(), agente: leitura, descricao: 'A tarefa rodando agora (a mais recente sem fim) ou null.' }),
  start: canal({
    tipo: 'comando',
    args: [v.texto(TITULO), tagOuNada, tagOuNada, v.texto(DATA), v.opcional(v.id()), v.opcional(v.id())],
    retorno: retorno<Task>(),
    agente: escrita,
    descricao: 'Para as tarefas rodando e inicia uma nova (título, tag, tag secundária, início; nó de estudo e projeto opcionais).'
  }),
  setProject: canal({ tipo: 'comando', args: [v.id(), v.anulavel(v.id())], retorno: retorno<void>(), agente: escrita, descricao: 'Vincula a tarefa a um projeto (null desvincula).' }),
  stop: canal({ tipo: 'comando', args: [v.id(), v.opcional(v.texto(DATA))], retorno: retorno<void>(), agente: escrita, descricao: 'Para a tarefa (fim informado ou agora).' }),
  toggleAutonomousAI: canal({
    tipo: 'comando',
    args: [v.id()],
    retorno: retorno<Task | null>(),
    agente: escrita,
    descricao: 'Alterna o modo da tarefa rodando (trabalho ativo ⇄ IA rodando): encerra o intervalo e abre outro igual com o modo invertido, no mesmo instante. Null se o id já não é a tarefa rodando (nada muda).'
  }),
  update: canal({
    tipo: 'comando',
    args: [v.id(), v.texto(TITULO), tagOuNada, tagOuNada, v.texto(DATA), v.anulavel(v.texto(DATA)), v.opcional(v.booleano())],
    retorno: retorno<Task>(),
    agente: escrita,
    descricao: 'Edita título, tags, horários e, se informado, o modo (IA rodando ou trabalho ativo); nó de estudo e projeto ficam.'
  }),
  delete: canal({ tipo: 'comando', args: [v.id()], retorno: retorno<void>(), agente: exclusao, descricao: 'Exclui a tarefa.' }),
  add: canal({
    tipo: 'comando',
    args: [v.texto(TITULO), tagOuNada, tagOuNada, v.texto(DATA), v.anulavel(v.texto(DATA)), v.opcional(v.id()), v.opcional(v.booleano())],
    retorno: retorno<Task>(),
    agente: escrita,
    descricao: 'Registra uma tarefa com horários informados (sem parar as que rodam); modo opcional (padrão: trabalho ativo).'
  }),
  stopAll: canal({ tipo: 'comando', args: [v.texto(DATA)], retorno: retorno<void>(), agente: escrita, descricao: 'Para todas as tarefas rodando.' }),
  studyHours: canal({ tipo: 'consulta', args: [], retorno: retorno<StudyTopicHours[]>(), agente: leitura, descricao: 'Minutos focados por tópico de estudo.' })
})

export const contratoStats = definirContrato('stats', {
  daily: canal({ tipo: 'consulta', args: [v.texto(DATA), v.texto(DATA)], retorno: retorno<DailyStats[]>(), agente: leitura, descricao: 'Minutos por dia local (total e por produtividade) e se é dia útil.' }),
  byTag: canal({ tipo: 'consulta', args: [v.texto(DATA), v.texto(DATA)], retorno: retorno<TagStats[]>(), agente: leitura, descricao: 'Minutos por tag no intervalo.' })
})

export const contratoDayConfig = definirContrato('dayConfig', {
  update: canal({ tipo: 'comando', args: [v.texto(32), v.inteiro(0, 1)], retorno: retorno<void>(), agente: escrita, descricao: 'Marca o dia (YYYY-MM-DD) como útil (1) ou não (0).' })
})
