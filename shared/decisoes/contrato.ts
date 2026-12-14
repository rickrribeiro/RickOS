import { canal, definirContrato, retorno, v } from '../contratos/rpc'
import type { EstadoDaSessao, Motor, OrigemDaSessao } from './modelo'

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
  /** Estado observado (eventos); o exibido deriva também de decisões e validações (estadoExibido). */
  estadoObservado: EstadoDaSessao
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
  })
})
