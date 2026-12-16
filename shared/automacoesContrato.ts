import type { EstadoDoJob } from './modulos/jobs'
import type { Rule, ScheduledJob } from './automacoes'
import { canal, definirContrato, retorno, v } from './contratos/rpc'

/**
 * Contratos públicos de `automacoes`: `rules:*` e `jobs:*` (implementação: server/automacoes/rpc.ts; cliente:
 * window.api.rules / jobs). Nomes, ordem dos argumentos e retornos são os dos canais legados. Os canais só gravam a
 * configuração; quem dispara notificações, itens no Inbox e a IA são os jobs do módulo, nunca o canal.
 *
 * Um agente agendado é um prompt que a IA roda sozinha todo dia: criá-lo, editá-lo ou excluí-lo exige o usuário.
 */

const leitura = { sensibilidade: 'pessoal', efeitos: [], aprovacaoHumana: false, duracaoTipicaMs: 100, conteudo: 'proprio' } as const
const regra = { sensibilidade: 'pessoal', efeitos: ['banco'], reversivel: 'sim', aprovacaoHumana: false, duracaoTipicaMs: 100, conteudo: 'proprio' } as const
const agendamento = { ...regra, aprovacaoHumana: true } as const
const exclusao = { ...regra, reversivel: 'nao', aprovacaoHumana: true } as const
const execucaoDeIa = { sensibilidade: 'pessoal', efeitos: ['banco', 'ia', 'processo'], reversivel: 'nao', aprovacaoHumana: true, duracaoTipicaMs: 100, conteudo: 'proprio' } as const
const JSON_PARAMS = 4_000

export const contratoRules = definirContrato('rules', {
  getAll: canal({ tipo: 'consulta', args: [], retorno: retorno<Rule[]>(), agente: leitura, descricao: 'Regras, em ordem de criação.' }),
  create: canal({ tipo: 'comando', args: [v.texto(100), v.texto(JSON_PARAMS)], retorno: retorno<Rule>(), agente: regra, descricao: 'Cria uma regra ligada (tipo, parâmetros JSON).' }),
  update: canal({ tipo: 'comando', args: [v.id(), v.inteiro(0, 1), v.texto(JSON_PARAMS)], retorno: retorno<void>(), agente: regra, descricao: 'Liga/desliga e muda os parâmetros.' }),
  delete: canal({ tipo: 'comando', args: [v.id()], retorno: retorno<void>(), agente: exclusao, descricao: 'Exclui a regra.' })
})

export const contratoJobs = definirContrato('jobs', {
  getAll: canal({ tipo: 'consulta', args: [], retorno: retorno<ScheduledJob[]>(), agente: leitura, descricao: 'Agentes agendados, em ordem de criação.' }),
  create: canal({ tipo: 'comando', args: [v.texto(500), v.texto(100_000), v.inteiro(0, 23)], retorno: retorno<ScheduledJob>(), agente: agendamento, descricao: 'Agenda um prompt para a IA rodar todo dia a partir da hora (ligado).' }),
  update: canal({ tipo: 'comando', args: [v.id(), v.texto(500), v.texto(100_000), v.inteiro(0, 23), v.inteiro(0, 1)], retorno: retorno<void>(), agente: agendamento, descricao: 'Edita o agendamento (inclui ligar/desligar).' }),
  delete: canal({ tipo: 'comando', args: [v.id()], retorno: retorno<void>(), agente: exclusao, descricao: 'Exclui o agendamento.' }),
  runNow: canal({
    tipo: 'comando',
    args: [v.id()],
    retorno: retorno<{ ok: true } | { ok: false; motivo: 'inexistente' | 'em-execucao' | 'ia-desligada' }>(),
    agente: execucaoDeIa,
    descricao: 'Nova tentativa pedida pelo usuário: roda o agendamento agora (chamada de IA paga), mesmo que hoje já tenha rodado; nunca ao lado de uma execução em curso. Responde ao reivindicar; o desfecho chega por jobs:updated.'
  }),
  saude: canal({ tipo: 'consulta', args: [], retorno: retorno<EstadoDoJob[]>(), agente: leitura, descricao: 'Jobs de segundo plano dos manifestos: última execução, desfecho, duração, falhas seguidas, próxima verificação.' })
})
