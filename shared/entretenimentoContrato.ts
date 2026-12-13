import { canal, definirContrato, retorno, v } from './contratos/rpc'
import { PASSOS, type DetalheObra, type EventoHistorico, type FiltroHistorico, type Franquia, type FranquiaInput, type Lancamento, type LancamentoInput, type ObraInput, type ObraResumo, type PaginaHistorico, type Progresso, type ResultadoProgresso } from './entretenimento'
import type { Estatisticas } from './entretenimentoHistorico'
import type { AcaoLinha, EdicaoLinha, PreviaImportacao } from './entretenimentoImportacao'
import type { EscopoRadar, EstadoRadar, NovidadeRadar, PlanoRadar } from './entretenimentoRadar'

/**
 * Contrato público `ent:*` do Entretenimento: única definição dos canais (servidor: server/entretenimento/rpc.ts;
 * cliente: window.api.ent). Nenhum canal chama IA, exceto `verificar` (Radar, sempre por clique).
 */

/** Tamanhos máximos na fronteira (o domínio tem limites próprios e mais finos: capa 5 MiB, CSV 2 MiB). */
const BASE64_CAPA = Math.ceil((5 * 1024 * 1024 * 4) / 3) + 16
const CSV = 2 * 1024 * 1024

const leitura = { sensibilidade: 'pessoal', efeitos: [], aprovacaoHumana: false, duracaoTipicaMs: 300, conteudo: 'proprio' } as const
/** Devolve o que veio da web/IA (Radar) ou de um arquivo importado, sem revisão do usuário: não confiável. */
const leituraExterna = { ...leitura, conteudo: 'externo' } as const
const escrita = (reversivel: 'sim' | 'parcial' | 'nao', extra: { aprovacaoHumana?: boolean; efeitos?: ('banco' | 'arquivo' | 'rede' | 'ia')[]; duracaoTipicaMs?: number } = {}) =>
  ({ sensibilidade: 'pessoal', efeitos: extra.efeitos ?? ['banco'], reversivel, aprovacaoHumana: extra.aprovacaoHumana ?? false, duracaoTipicaMs: extra.duracaoTipicaMs ?? 300, conteudo: 'proprio' }) as const

const filtro = v.opcional(v.objeto<FiltroHistorico>())
const obraInput = v.objeto<ObraInput>({ titulo: 'string', tipo: 'string' })
const escopo = v.objeto<EscopoRadar>({ tipo: 'string' })
const alvoCapa = v.um(['obra', 'franquia'] as const)

export const contratoEnt = definirContrato('ent', {
  // leituras
  listar: canal({ tipo: 'consulta', args: [], retorno: retorno<ObraResumo[]>(), agente: leitura, descricao: 'Todas as obras (resumo).' }),
  obter: canal({ tipo: 'consulta', args: [v.id()], retorno: retorno<DetalheObra>(), agente: leitura, descricao: 'Detalhe de uma obra.' }),
  franquias: canal({ tipo: 'consulta', args: [], retorno: retorno<Franquia[]>(), agente: leitura, descricao: 'Todas as franquias.' }),
  historico: canal({ tipo: 'consulta', args: [filtro], retorno: retorno<EventoHistorico[]>(), agente: leitura, descricao: 'Eventos de progresso.' }),
  paginaHistorico: canal({ tipo: 'consulta', args: [filtro], retorno: retorno<PaginaHistorico>(), agente: leitura, descricao: 'Página do histórico (cursor) com os mesmos filtros.' }),
  estatisticas: canal({ tipo: 'consulta', args: [filtro], retorno: retorno<Estatisticas>(), agente: leitura, descricao: 'Estatísticas do filtro, só de consumo registrado.' }),

  // obras
  criar: canal({ tipo: 'comando', args: [obraInput, v.reqId()], retorno: retorno<ObraResumo>(), agente: escrita('sim'), descricao: 'Cadastra uma obra. `reqId`: mesmo id = mesma gravação.' }),
  atualizar: canal({ tipo: 'comando', args: [v.id(), v.objeto<Partial<Omit<ObraInput, 'tipo' | 'progresso'>>>()], retorno: retorno<ObraResumo>(), agente: escrita('sim'), descricao: 'Edita dados da obra (não o progresso).' }),
  excluir: canal({ tipo: 'comando', args: [v.id()], retorno: retorno<void>(), agente: escrita('nao', { aprovacaoHumana: true, efeitos: ['banco', 'arquivo'] }), descricao: 'Exclui a obra, seu histórico e a capa.' }),

  // progresso e ciclos
  progresso: canal({ tipo: 'comando', args: [v.id(), v.objeto<Partial<Progresso>>(), v.opcional(v.objeto<{ correcao?: boolean }>({ correcao: 'boolean' })), v.reqId()], retorno: retorno<ResultadoProgresso>(), agente: escrita('parcial'), descricao: 'Define o progresso; `correcao` não conta como consumo.' }),
  avancar: canal({ tipo: 'comando', args: [v.id(), v.um(PASSOS), v.reqId()], retorno: retorno<ResultadoProgresso>(), agente: escrita('parcial'), descricao: '+1 episódio/capítulo/página…; devolve token para desfazer.' }),
  desfazer: canal({ tipo: 'comando', args: [v.texto(200)], retorno: retorno<ObraResumo>(), agente: escrita('nao'), descricao: 'Desfaz o último avanço pelo token.' }),
  novoCiclo: canal({ tipo: 'comando', args: [v.id(), v.reqId()], retorno: retorno<ObraResumo>(), agente: escrita('parcial'), descricao: 'Começa a rever/reler a obra.' }),
  editarCiclo: canal({ tipo: 'comando', args: [v.id(), v.objeto<{ iniciadoEm?: string; terminadoEm?: string }>({ iniciadoEm: 'string', terminadoEm: 'string' })], retorno: retorno<ObraResumo>(), agente: escrita('sim'), descricao: 'Corrige as datas conhecidas de um ciclo (ISO); não é consumo.' }),

  // franquias
  criarFranquia: canal({ tipo: 'comando', args: [v.objeto<FranquiaInput>({ titulo: 'string' }), v.reqId()], retorno: retorno<Franquia>(), agente: escrita('sim'), descricao: 'Cria uma franquia.' }),
  atualizarFranquia: canal({ tipo: 'comando', args: [v.id(), v.objeto<Partial<FranquiaInput>>()], retorno: retorno<Franquia>(), agente: escrita('sim'), descricao: 'Edita uma franquia.' }),
  excluirFranquia: canal({ tipo: 'comando', args: [v.id()], retorno: retorno<void>(), agente: escrita('nao', { aprovacaoHumana: true, efeitos: ['banco', 'arquivo'] }), descricao: 'Exclui a franquia (as obras ficam, sem franquia).' }),

  // capas (enviadas pelo usuário; nunca geradas nem baixadas sozinhas)
  definirCapa: canal({ tipo: 'comando', args: [alvoCapa, v.id(), v.texto(BASE64_CAPA)], retorno: retorno<string>(), agente: escrita('sim', { efeitos: ['banco', 'arquivo'], duracaoTipicaMs: 1000 }), descricao: 'Grava a capa (base64, já reduzida no cliente); devolve o nome do arquivo.' }),
  removerCapa: canal({ tipo: 'comando', args: [alvoCapa, v.id()], retorno: retorno<void>(), agente: escrita('nao', { efeitos: ['banco', 'arquivo'] }), descricao: 'Remove a capa.' }),

  // Radar: só `verificar` chama IA (Gemini), sempre por clique
  radarEstado: canal({ tipo: 'consulta', args: [], retorno: retorno<EstadoRadar>(), agente: leituraExterna, descricao: 'Estado do Radar (local).' }),
  radarPlano: canal({ tipo: 'consulta', args: [escopo], retorno: retorno<PlanoRadar>(), agente: leitura, descricao: 'O que uma verificação consultaria (local, sem IA).' }),
  verificar: canal({ tipo: 'comando', args: [escopo, v.reqId()], retorno: retorno<PlanoRadar & { execucao: string }>(), agente: escrita('parcial', { aprovacaoHumana: true, efeitos: ['banco', 'rede', 'ia'], duracaoTipicaMs: 60_000 }), descricao: 'Consulta o Gemini por novidades das obras do escopo.' }),
  novidades: canal({ tipo: 'consulta', args: [v.opcional(v.objeto<{ dispensadas?: boolean }>({ dispensadas: 'boolean' }))], retorno: retorno<NovidadeRadar[]>(), agente: leituraExterna, descricao: 'Novidades encontradas pelo Radar.' }),
  marcarNovidade: canal({ tipo: 'comando', args: [v.id(), v.um(['nova', 'vista', 'dispensada'] as const)], retorno: retorno<void>(), agente: escrita('sim'), descricao: 'Marca uma novidade.' }),
  adicionarRelacionada: canal({ tipo: 'comando', args: [v.id(), obraInput, v.reqId()], retorno: retorno<ObraResumo>(), agente: escrita('sim'), descricao: 'Cadastra uma obra sugerida pelo Radar.' }),

  // importação CSV: a prévia só lê; importar grava após confirmação, numa transação, com backup antes
  importarPrevia: canal({ tipo: 'consulta', args: [v.texto(CSV), v.opcional(v.objeto<Record<number, EdicaoLinha>>()), v.opcional(v.objeto<Record<number, AcaoLinha>>())], retorno: retorno<PreviaImportacao>(), agente: { ...leituraExterna, duracaoTipicaMs: 2000 }, descricao: 'Prévia da importação (não grava).' }),
  importar: canal({
    tipo: 'comando',
    args: [v.texto(CSV), v.objeto<Record<number, EdicaoLinha>>(), v.objeto<Record<number, AcaoLinha>>(), v.reqId()],
    retorno: retorno<{ criadas: number; atualizadas: number; ignoradas: number; franquiasCriadas: number; backup: string | null }>(),
    agente: escrita('parcial', { aprovacaoHumana: true, efeitos: ['banco', 'arquivo'], duracaoTipicaMs: 5000 }),
    descricao: 'Importa o CSV confirmado (transação única; backup do banco antes).'
  }),

  // lançamentos conhecidos (manuais)
  registrarLancamento: canal({ tipo: 'comando', args: [v.id(), v.objeto<LancamentoInput>()], retorno: retorno<Lancamento>(), agente: escrita('sim'), descricao: 'Registra um lançamento conhecido.' }),
  excluirLancamento: canal({ tipo: 'comando', args: [v.id()], retorno: retorno<void>(), agente: escrita('nao'), descricao: 'Exclui um lançamento.' })
})

/** Evento SSE do módulo (servidor → clientes). */
export interface EntAtualizado {
  kind: string
  obraId: number | null
}
