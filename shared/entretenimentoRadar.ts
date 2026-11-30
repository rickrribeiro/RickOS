/** Radar de novidades: tipos da API (server/entretenimento/radar.ts ↔ front). */
import type { DesfechoConsulta, PrecisaoData, SituacaoLancamento, TipoLancamento, TipoObra } from './entretenimento'

/** O que consultar: tudo que é monitorado, uma franquia, uma obra ou uma lista (ex.: as inconclusivas). */
export type EscopoRadar = { tipo: 'todas' } | { tipo: 'franquia'; id: number } | { tipo: 'obra'; id: number } | { tipo: 'obras'; ids: number[] }

export interface PlanoRadar {
  obras: number
  chamadas: number
  modelo: string
}

export interface ConsultaRadar {
  id: number
  /** Mesma execução = mesmo clique (pode ter mais de um lote). */
  execucao: string
  status: 'rodando' | 'ok' | 'parcial' | 'erro'
  inicio: string
  fim: string | null
  modelo: string | null
  obras: number
  desfechos: Record<number, DesfechoConsulta>
  erro: string | null
  duracaoMs: number | null
  tokensEntrada: number | null
  tokensSaida: number | null
  tokensRaciocinio: number | null
  /** Pesquisas que o provedor informou (não é a contagem de cobrança). */
  pesquisas: number | null
  custoInferenciaUsd: number | null
  /** Teto estimado da pesquisa, sem descontar a franquia gratuita. */
  custoPesquisaMaxUsd: number | null
  fontes: { uri: string; titulo: string }[]
  /** HTML das "Search Suggestions" do Google, exibido junto do resultado (termos do grounding). */
  sugestoesHtml: string | null
  novidades: number
  versao: string
  /** Mensagem do provedor quando a consulta falhou (diagnóstico). */
  detalhe: string | null
}

export interface EstadoRadar {
  /** Modelo em uso (Configurações → IA ou o padrão do catálogo). */
  modelo: string
  monitoradas: number
  rodando: { inicio: string; obras: number; chamadas: number; feitas: number } | null
  /** Consultas da última execução (um ou mais lotes). */
  ultima: ConsultaRadar[]
  historico: ConsultaRadar[]
}

export interface NovidadeRadar {
  id: number
  obraId: number
  obraTitulo: string
  obraTipo: TipoObra
  franquiaTitulo: string | null
  capa: string | null
  tipo: TipoLancamento
  situacao: SituacaoLancamento
  titulo: string
  temporada: number | null
  episodio: number | null
  episodioAbsoluto: number | null
  capituloNum: number | null
  data: string | null
  precisao: PrecisaoData
  fontes: string[]
  status: 'nova' | 'vista' | 'dispensada' | 'adicionada'
  /** Obra relacionada sugerida (só é cadastrada com confirmação). */
  relacionada: { titulo: string; tipo: Exclude<TipoObra, 'livro'>; franquiaId: number | null } | null
  /** Ainda não consumida (recalculado com o progresso atual, sem nova consulta). */
  acionavel: boolean
  em: string
}
