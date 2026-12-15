import { canal, definirContrato, retorno, v } from '../contratos/rpc'
import type { Alternativa, EstadoDaDecisao, EstadoDaIntegracao, EstadoDaValidacao, EstadoDaSessao, Motor, OrigemDaSessao, RespostaHumana, TipoDeDecisao } from './modelo'

/**
 * Contrato público do módulo `decisoes` (Central de Decisões; implementação: server/decisoes/rpc.ts; cliente:
 * src/modules/decisoes/api.ts e a CLI scripts/decisoes/rickos-decisoes.mjs).
 *
 * Credenciais (server/seguranca.ts, ROTAS_POR_FINALIDADE): `evento`, `hook` e `resultado` aceitam o token de
 * OBSERVAÇÃO; `solicitar`, `consultar` e `cancelar`, o token de AGENTE; o resto só a pessoa (chave de acesso ou
 * sessão do navegador). Os canais de entrada de agentes são `local` (403 fora deste computador).
 */

export interface SessaoObservada {
  id: number
  motor: Motor
  sessao: string
  origem: OrigemDaSessao
  fonte: string
  /** Estado observado (eventos). */
  estadoObservado: EstadoDaSessao
  /** Exibido: o observado, com "aguardando decisão" e "validando" derivados (shared/decisoes/modelo.ts: estadoExibido). */
  estado: EstadoDaSessao
  estadoEm: string | null
  subagentesAtivos: number
  projetoId: number | null
  /** Caminho só para cliente local; remoto recebe só o nome da pasta. */
  workspace: string | null
  tarefa: string | null
  conversaId: string | null
  delegacaoId: number | null
  ultimoEventoTipo: string | null
  ultimoEventoEm: string | null
  eventos: number
  criadaEm: string
  atualizadaEm: string
}

export interface RespostaDoRegistro {
  aceito: boolean
  /** Evento que o adaptador não conhece (ou sem sessão): ignorado sem erro. */
  ignorado?: boolean
  duplicado: boolean
  atrasado: boolean
}

export interface ConfiguracaoDaCentral {
  /** central.json (URL, instância, caminhos dos tokens). */
  config: string
  /** Como chamar a CLI de decisões. */
  cli: string
  /** Trechos de hooks de PROJETO para colar (Claude: .claude/settings.local.json; Codex: .codex/hooks.json). */
  trechoClaude: string
  trechoCodex: string
}

/** Arquivo de hooks de projeto: com a Central, sem, versionado pelo repositório (recusado) ou JSON inválido (intocado). */
export type EstadoDoArquivoDeHook = 'instalado' | 'ausente' | 'versionado' | 'invalido'

/** Hooks da Central na pasta de um projeto (Projetos → Código). */
export interface HooksDoProjeto {
  /** Pasta do projeto; null se ele não tem pasta local válida. */
  pasta: string | null
  centralAtiva: boolean
  /** `.claude/settings.local.json` */
  claude: EstadoDoArquivoDeHook
  /** `.codex/hooks.json` */
  codex: EstadoDoArquivoDeHook
}

/** Decisão como a interface a mostra. Todo texto vindo do agente é exibido como TEXTO PURO. */
export interface DecisaoParaInterface {
  id: string
  tipo: TipoDeDecisao
  pergunta: string
  contexto: string | null
  alternativas: Alternativa[]
  recomendacao: string | null
  consequencias: string | null
  bloqueante: boolean
  /** Origem, sempre visível: motor + sessão. */
  motor: Motor
  sessao: string
  sessaoEstado: string | null
  /** A sessão é uma conversa do Prompt Runner: dá para entregar a resposta. */
  controlavel: boolean
  projetoId: number | null
  tarefa: string | null
  artefato: string | null
  estado: EstadoDaDecisao
  solicitadaPor: string
  criadaEm: string
  resposta: RespostaHumana | null
  respondidaPor: string | null
  respondidaEm: string | null
  consultadaEm: string | null
  entregueEm: string | null
  retomadaEm: string | null
  canceladaEm: string | null
  encerradaEm: string | null
}

/** Resultado relatado: validação e integração do COMMIT. */
export interface ResultadoParaInterface {
  id: string
  motor: Motor
  sessao: string
  tarefa: string | null
  resultado: string
  refResultado: string | null
  validacao: EstadoDaValidacao | null
  validacaoEm: string | null
  integracao: EstadoDaIntegracao | null
  integracaoEm: string | null
  alvo: string | null
  integrado: string | null
  relatadoEm: string
  criadoEm: string
}

/** O que o agente recebe ao consultar: a decisão humana, rotulada como tal. */
export interface RespostaParaAgente {
  id: string
  estado: EstadoDaDecisao
  natureza: 'decisao-humana-registrada'
  naoAutoriza: string
  resposta: { alternativa: number | null; rotulo: string | null; texto: string | null; respondidaEm: string } | null
}

const ID = 64
const TICKET = 128
const pedidoDeAgente = { sensibilidade: 'pessoal', efeitos: ['banco'], reversivel: 'sim', aprovacaoHumana: false, duracaoTipicaMs: 50, conteudo: 'externo' } as const
const decisaoDaPessoa = { sensibilidade: 'pessoal', efeitos: ['banco'], reversivel: 'nao', aprovacaoHumana: true, duracaoTipicaMs: 50, conteudo: 'proprio' } as const

const entrada = { sensibilidade: 'pessoal', efeitos: ['banco'], reversivel: 'sim', aprovacaoHumana: false, duracaoTipicaMs: 50, conteudo: 'externo' } as const
const leitura = { sensibilidade: 'pessoal', efeitos: [], aprovacaoHumana: false, duracaoTipicaMs: 50, conteudo: 'externo' } as const

export const contratoDecisoes = definirContrato('decisoes', {
  evento: canal({
    visibilidade: 'local',
    tipo: 'comando',
    args: [v.objeto<Record<string, unknown>>()],
    retorno: retorno<RespostaDoRegistro>(),
    agente: entrada,
    descricao: 'Registra um evento no envelope neutro v1 (deduplicado; atrasado não muda estado). Token de observação.'
  }),
  hook: canal({
    visibilidade: 'local',
    tipo: 'comando',
    args: [v.objeto<Record<string, unknown>>()],
    retorno: retorno<RespostaDoRegistro>(),
    agente: entrada,
    descricao: 'Payload de hook (Claude Code/Codex) já filtrado pelo script; o servidor filtra de novo e traduz. Token de observação.'
  }),
  sessoes: canal({ tipo: 'consulta', args: [], retorno: retorno<SessaoObservada[]>(), agente: leitura, descricao: 'Sessões observadas, mais recentes primeiro.' }),
  solicitar: canal({
    visibilidade: 'local',
    tipo: 'comando',
    args: [v.objeto<Record<string, unknown>>()],
    retorno: retorno<{ id: string; ticket: string; estado: EstadoDaDecisao }>(),
    agente: pedidoDeAgente,
    descricao: 'Agente registra um pedido de decisão (limites por campo; texto puro). Devolve o ticket uma vez. Token de agente.'
  }),
  consultar: canal({
    visibilidade: 'local',
    tipo: 'comando',
    args: [v.texto(ID), v.texto(TICKET)],
    retorno: retorno<RespostaParaAgente>(),
    agente: pedidoDeAgente,
    descricao: 'Agente consulta o próprio pedido (ticket); a primeira leitura da resposta marca "consultada". Token de agente.'
  }),
  cancelar: canal({
    visibilidade: 'local',
    tipo: 'comando',
    args: [v.texto(ID), v.texto(TICKET)],
    retorno: retorno<{ estado: EstadoDaDecisao }>(),
    agente: pedidoDeAgente,
    descricao: 'Agente cancela o próprio pedido pendente (ticket). Token de agente.'
  }),
  resultado: canal({
    visibilidade: 'local',
    tipo: 'comando',
    args: [v.objeto<Record<string, unknown>>()],
    retorno: retorno<{ id: string; atrasado: boolean }>(),
    agente: { sensibilidade: 'pessoal', efeitos: ['banco'], reversivel: 'sim', aprovacaoHumana: false, duracaoTipicaMs: 50, conteudo: 'externo' },
    descricao: 'Relato de resultado (validação/integração por commit). Token de observação; nada é aplicado.'
  }),
  resultados: canal({ tipo: 'consulta', args: [], retorno: retorno<ResultadoParaInterface[]>(), agente: leitura, descricao: 'Resultados relatados, mais recentes primeiro.' }),
  pendentes: canal({ tipo: 'consulta', args: [], retorno: retorno<DecisaoParaInterface[]>(), agente: leitura, descricao: 'Decisões pendentes, bloqueantes e mais antigas primeiro. Só a pessoa.' }),
  historico: canal({ tipo: 'consulta', args: [], retorno: retorno<DecisaoParaInterface[]>(), agente: leitura, descricao: 'Decisões respondidas, canceladas e encerradas. Só a pessoa.' }),
  responder: canal({
    tipo: 'comando',
    args: [v.texto(ID), v.objeto<Record<string, unknown>>()],
    retorno: retorno<DecisaoParaInterface>(),
    agente: decisaoDaPessoa,
    descricao: 'Uma pessoa responde (alternativa e/ou texto). Registro de decisão: não autoriza comando nem aprova ferramenta.'
  }),
  encerrar: canal({ tipo: 'comando', args: [v.texto(ID)], retorno: retorno<DecisaoParaInterface>(), agente: decisaoDaPessoa, descricao: 'Uma pessoa arquiva a decisão (vista, tratada ou sem resposta).' }),
  entregar: canal({
    tipo: 'comando',
    args: [v.texto(ID)],
    retorno: retorno<DecisaoParaInterface>(),
    agente: { ...decisaoDaPessoa, efeitos: ['banco', 'ia', 'processo'] },
    descricao: 'Entrega a resposta à conversa do Prompt Runner de origem, como mensagem da pessoa (regras de conv:send).'
  }),
  credenciais: canal({ tipo: 'consulta', args: [], retorno: retorno<{ ativas: boolean }>(), agente: leitura, descricao: 'Se os tokens de observação e de agente estão emitidos.' }),
  ativarCredenciais: canal({
    visibilidade: 'local',
    tipo: 'comando',
    args: [],
    retorno: retorno<ConfiguracaoDaCentral>(),
    agente: { sensibilidade: 'pessoal', efeitos: ['arquivo'], reversivel: 'sim', aprovacaoHumana: true, duracaoTipicaMs: 50, conteudo: 'proprio' },
    descricao: 'Emite os tokens de observação e de agente e devolve os trechos de hooks de projeto para colar. Não instala nada em configuração de agente.'
  }),
  revogarCredenciais: canal({
    visibilidade: 'local',
    tipo: 'comando',
    args: [],
    retorno: retorno<void>(),
    agente: { sensibilidade: 'pessoal', efeitos: ['arquivo'], reversivel: 'sim', aprovacaoHumana: true, duracaoTipicaMs: 50, conteudo: 'proprio' },
    descricao: 'Revoga os dois tokens; hooks e CLI já configurados param de ser aceitos.'
  }),
  hooksDoProjeto: canal({
    visibilidade: 'local',
    tipo: 'consulta',
    args: [v.id()],
    retorno: retorno<HooksDoProjeto>(),
    agente: leitura,
    descricao: 'Se os hooks da Central estão nos arquivos de projeto (Claude e Codex) da pasta do projeto.'
  }),
  configurarProjeto: canal({
    visibilidade: 'local',
    tipo: 'comando',
    args: [v.id()],
    retorno: retorno<HooksDoProjeto>(),
    agente: { sensibilidade: 'pessoal', efeitos: ['arquivo'], reversivel: 'sim', aprovacaoHumana: true, duracaoTipicaMs: 200, conteudo: 'proprio' },
    descricao: 'Ativa as credenciais se preciso e junta os hooks da Central aos arquivos de projeto (.claude/settings.local.json, .codex/hooks.json), fora do git.'
  }),
  removerDoProjeto: canal({
    visibilidade: 'local',
    tipo: 'comando',
    args: [v.id()],
    retorno: retorno<HooksDoProjeto>(),
    agente: { sensibilidade: 'pessoal', efeitos: ['arquivo'], reversivel: 'sim', aprovacaoHumana: true, duracaoTipicaMs: 100, conteudo: 'proprio' },
    descricao: 'Tira só as entradas da Central dos arquivos de hooks do projeto.'
  })
})
