import type { Agent, ArquivoExportado, PromptExecution, Skill } from './agentes'
import { canal, definirContrato, retorno, v } from './contratos/rpc'

/**
 * Contratos públicos do módulo `agentes`: `skills:*`, `agents:*` e `executions:*` (implementação:
 * server/agentes/rpc.ts; cliente: window.api.skills / agents / executions). Nomes, ordem dos argumentos e retornos
 * são os dos canais legados. Nenhum canal chama IA, rede ou arquivo.
 *
 * Agentes e skills são TEXTO DE PROMPT, muitas vezes importado de arquivo: quem lê trata como dado (`externo`), e
 * criar/editar/importar/excluir exige o usuário (muda o que a IA executa depois). O histórico guarda respostas de IA.
 */

const ID = 200
const LISTA_JSON = 20_000
const PROMPT = 1_000_000
const leitura = { sensibilidade: 'pessoal', efeitos: [], aprovacaoHumana: false, duracaoTipicaMs: 100, conteudo: 'externo' } as const
const definicao = { sensibilidade: 'pessoal', efeitos: ['banco'], reversivel: 'sim', aprovacaoHumana: true, duracaoTipicaMs: 100, conteudo: 'externo' } as const
const marcacao = { sensibilidade: 'pessoal', efeitos: ['banco'], reversivel: 'sim', aprovacaoHumana: false, duracaoTipicaMs: 100, conteudo: 'proprio' } as const
const exclusao = { ...marcacao, reversivel: 'nao', aprovacaoHumana: true } as const
const historico = { sensibilidade: 'pessoal', efeitos: ['banco'], reversivel: 'sim', aprovacaoHumana: false, duracaoTipicaMs: 100, conteudo: 'externo' } as const
const texto = v.anulavel(v.texto(2_000))

export const contratoSkills = definirContrato('skills', {
  getAll: canal({ tipo: 'consulta', args: [], retorno: retorno<Skill[]>(), agente: leitura, descricao: 'Skills, favoritas primeiro e depois as editadas por último.' }),
  create: canal({ tipo: 'comando', args: [v.texto(500), texto, texto, v.texto(LISTA_JSON), v.texto(PROMPT)], retorno: retorno<Skill>(), agente: definicao, descricao: 'Cria uma skill (nome, descrição, categoria, tags JSON, conteúdo).' }),
  update: canal({ tipo: 'comando', args: [v.texto(ID), v.texto(500), texto, texto, v.texto(LISTA_JSON), v.texto(PROMPT)], retorno: retorno<Skill>(), agente: definicao, descricao: 'Edita uma skill.' }),
  delete: canal({ tipo: 'comando', args: [v.texto(ID)], retorno: retorno<void>(), agente: exclusao, descricao: 'Exclui a skill.' }),
  toggleFavorite: canal({ tipo: 'comando', args: [v.texto(ID)], retorno: retorno<void>(), agente: marcacao, descricao: 'Alterna favorita.' }),
  exportFile: canal({ tipo: 'consulta', args: [v.texto(ID)], retorno: retorno<ArquivoExportado | null>(), agente: leitura, descricao: 'Arquivo <nome>.skill.json com a skill (null se não existe).' }),
  importData: canal({ tipo: 'comando', args: [v.anulavel(v.objeto<Partial<Skill>>())], retorno: retorno<Skill | null>(), agente: definicao, descricao: 'Importa uma skill de arquivo; sem nome → null; id repetido ganha id novo.' })
})

export const contratoAgents = definirContrato('agents', {
  getAll: canal({ tipo: 'consulta', args: [], retorno: retorno<Agent[]>(), agente: leitura, descricao: 'Agentes, favoritos primeiro e depois os editados por último.' }),
  create: canal({
    tipo: 'comando',
    args: [v.texto(500), texto, texto, v.texto(PROMPT), v.texto(LISTA_JSON), v.texto(LISTA_JSON), v.anulavel(v.id())],
    retorno: retorno<Agent>(),
    agente: definicao,
    descricao: 'Cria um agente (nome, descrição, papel, prompt de sistema, skills padrão JSON, tags JSON, projeto ou null).'
  }),
  update: canal({
    tipo: 'comando',
    args: [v.texto(ID), v.texto(500), texto, texto, v.texto(PROMPT), v.texto(LISTA_JSON), v.texto(LISTA_JSON), v.anulavel(v.id())],
    retorno: retorno<Agent>(),
    agente: definicao,
    descricao: 'Edita um agente.'
  }),
  delete: canal({ tipo: 'comando', args: [v.texto(ID)], retorno: retorno<void>(), agente: exclusao, descricao: 'Exclui o agente.' }),
  toggleFavorite: canal({ tipo: 'comando', args: [v.texto(ID)], retorno: retorno<void>(), agente: marcacao, descricao: 'Alterna favorito.' }),
  exportFile: canal({ tipo: 'consulta', args: [v.texto(ID)], retorno: retorno<ArquivoExportado | null>(), agente: leitura, descricao: 'Arquivo <nome>.agent.json com o agente (null se não existe).' }),
  importData: canal({ tipo: 'comando', args: [v.anulavel(v.objeto<Partial<Agent>>())], retorno: retorno<Agent | null>(), agente: definicao, descricao: 'Importa um agente de arquivo; projeto inexistente neste banco vira null.' })
})

export const contratoExecutions = definirContrato('executions', {
  getAll: canal({ tipo: 'consulta', args: [], retorno: retorno<PromptExecution[]>(), agente: leitura, descricao: 'Histórico de execuções, mais recentes primeiro.' }),
  create: canal({
    tipo: 'comando',
    args: [v.anulavel(v.texto(ID)), v.texto(LISTA_JSON), v.texto(PROMPT), v.texto(PROMPT * 4), v.anulavel(v.texto(PROMPT * 8))],
    retorno: retorno<PromptExecution>(),
    agente: historico,
    descricao: 'Registra uma execução e soma 1 ao uso de cada skill citada.'
  }),
  delete: canal({ tipo: 'comando', args: [v.texto(ID)], retorno: retorno<void>(), agente: exclusao, descricao: 'Exclui a execução do histórico.' })
})
