import { canal, definirContrato, retorno, v } from './contratos/rpc'
import { TIPOS_DE_META, type Goal, type Habit, type HabitCompletion, type HabitEntry } from './habitos'

/**
 * Contratos públicos de Hábitos e Metas: `habits:*` e `goals:*` (implementação: server/habitos/rpc.ts; cliente:
 * window.api.habits / window.api.goals). Nomes, ordem dos argumentos e retornos são os dos canais legados (os
 * clientes existentes não mudam). Nenhum canal chama IA, rede ou arquivo.
 */

const DATA = 32 // YYYY-MM-DD / YYYY-MM; o formato é do cliente (dia local), a fronteira só limita o tamanho
const leitura = { sensibilidade: 'pessoal', efeitos: [], aprovacaoHumana: false, duracaoTipicaMs: 100, conteudo: 'proprio' } as const
const escrita = { sensibilidade: 'pessoal', efeitos: ['banco'], reversivel: 'sim', aprovacaoHumana: false, duracaoTipicaMs: 100, conteudo: 'proprio' } as const
const exclusao = { ...escrita, reversivel: 'nao', aprovacaoHumana: true } as const

export const contratoHabits = definirContrato('habits', {
  getAll: canal({ tipo: 'consulta', args: [], retorno: retorno<Habit[]>(), agente: leitura, descricao: 'Todos os hábitos, em ordem de criação.' }),
  getEntries: canal({ tipo: 'consulta', args: [v.texto(DATA)], retorno: retorno<HabitEntry[]>(), agente: leitura, descricao: 'Marcações de um dia (concluídas ou não).' }),
  getEntriesRange: canal({ tipo: 'consulta', args: [v.texto(DATA), v.texto(DATA)], retorno: retorno<HabitEntry[]>(), agente: leitura, descricao: 'Marcações CONCLUÍDAS entre duas datas, inclusive.' }),
  completionsForDate: canal({ tipo: 'consulta', args: [v.texto(DATA)], retorno: retorno<HabitCompletion[]>(), agente: leitura, descricao: 'Conclusões com horário de um dia, em ordem (timeline).' }),
  create: canal({ tipo: 'comando', args: [v.texto(500), v.texto(DATA), v.numero()], retorno: retorno<Habit>(), agente: escrita, descricao: 'Cria um hábito (nome, frequência, meta).' }),
  update: canal({ tipo: 'comando', args: [v.id(), v.texto(500), v.texto(DATA), v.numero(), v.inteiro(0, 1)], retorno: retorno<Habit>(), agente: escrita, descricao: 'Edita um hábito (inclui ativar/desativar).' }),
  delete: canal({ tipo: 'comando', args: [v.id()], retorno: retorno<void>(), agente: exclusao, descricao: 'Exclui o hábito e todas as marcações dele.' }),
  toggleEntry: canal({ tipo: 'comando', args: [v.id(), v.texto(DATA), v.inteiro(0, 1)], retorno: retorno<void>(), agente: escrita, descricao: 'Marca (1) ou desmarca (0) o hábito no dia.' })
})

export const contratoGoals = definirContrato('goals', {
  getForMonth: canal({ tipo: 'consulta', args: [v.texto(DATA)], retorno: retorno<Goal[]>(), agente: leitura, descricao: 'Metas do mês (YYYY-MM): pendentes primeiro.' }),
  create: canal({
    tipo: 'comando',
    args: [v.texto(DATA), v.texto(500), v.um(TIPOS_DE_META), v.anulavel(v.inteiro()), v.numero(), v.anulavel(v.texto(100))],
    retorno: retorno<Goal>(),
    agente: escrita,
    descricao: 'Cria uma meta do mês (refId: projeto ou tópico de estudo, conforme o tipo).'
  }),
  update: canal({ tipo: 'comando', args: [v.id(), v.texto(500), v.numero(), v.numero(), v.anulavel(v.texto(100)), v.inteiro(0, 1)], retorno: retorno<Goal>(), agente: escrita, descricao: 'Edita uma meta (título, alvo, progresso, unidade, concluída).' }),
  delete: canal({ tipo: 'comando', args: [v.id()], retorno: retorno<void>(), agente: exclusao, descricao: 'Exclui a meta.' })
})
