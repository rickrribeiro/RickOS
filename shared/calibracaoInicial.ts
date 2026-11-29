/**
 * Calibração inicial do Estudo guiado (antes do currículo). Tipos compartilhados e o PORTÃO sem IA:
 * ele decide a recomendação, nunca o acesso — calibrar e gerar direto ficam sempre disponíveis.
 * O nível vem de uma escolha estruturada opcional (nada de adivinhar por palavras do texto).
 */

/** Nível declarado no assunto específico (escolha do estudante; `null` = não informado). */
export type NivelEspecifico = 'nenhum' | 'basico' | 'intermediario' | 'avancado'

/** Estado factual da calibração guardado no perfil (metadado do sistema, não pedido do estudante). */
export type StatusCalibracao = 'suficiente' | 'interpretado' | 'pulada' | 'indisponivel' | 'nao-necessaria'

export interface AreaPontoDePartida {
  area: string
  situacao: 'declarado' | 'experiencia' | 'hipotese' | 'ausente' | 'amostra-textual' | 'evidencia-anterior'
  base: string
  consequenciaPedagogica: string
}

/** Observação de calibração gravada no perfil: amostra/declaração limitada, NUNCA domínio. */
export interface EvidenciaCalibracao {
  origem: 'calibracao-inicial'
  sessaoUid: string
  sondaId: string
  area: string
  observacao: string
  trechoLiteral: string
  natureza: 'declaracao' | 'amostra-textual'
  forca: 'fraca' | 'moderada'
  /** Modalidade da resposta (sempre texto nesta versão: não avalia fala, escuta nem execução). */
  modalidade: 'texto'
  limites: string
  impactoNoCurriculo: string
  data: string
}

/**
 * Resposta do estudante a uma incerteza de PLANEJAMENTO registrada pela calibração (contexto,
 * aplicação, escopo). É declaração — nunca evidência de conhecimento — e entra no perfil sem IA.
 */
export interface EsclarecimentoBriefing {
  origem: 'calibracao-inicial'
  incertezaId: string
  sessaoUid: string | null
  /** A incerteza como a calibração a descreveu (a "pergunta"). */
  pergunta: string
  /** O que muda no plano conforme a resposta (da calibração). */
  impactoNoCurriculo: string
  resposta: string
  data: string
}

export interface CalibracaoDoPerfil {
  status: StatusCalibracao
  sessaoUid: string | null
  /** AAAA-MM-DD. */
  data: string
  /** Por que terminou assim (fato do sistema: "todas as sondas puladas", "portão: ensino direto"…). */
  motivo: string
  pontoDePartida: { resumo: string; porArea: AreaPontoDePartida[] } | null
  incertezasResiduais: { id: string; descricao: string; impactoNoCurriculo: string }[]
  /** Limite permanente: calibração não é domínio de critério nem dispensa unidades. */
  limite: string
}

export const LIMITE_CALIBRACAO = 'Calibração inicial: informa o ponto de partida; não demonstra domínio de critérios nem dispensa unidades.'

export type RecomendacaoPortao = 'ensino-direto' | 'calibrar' | 'informar-nivel' | 'ja-calibrado'

export interface ResultadoPortao {
  recomendacao: RecomendacaoPortao
  /** Base da decisão (chave i18n `mp.cal.motivo.<motivo>`). */
  motivo: 'nenhum' | 'basico' | 'avancado' | 'nao-informado' | 'conflito' | 'calibrado'
}

/**
 * Portão determinístico. Experiência adjacente NÃO obriga calibração: quem declara não conhecer ou
 * ter base básica/enferrujada começa pelo ensino (a experiência contextualiza as aulas). Nível não
 * informado ≠ "não sabe": recomenda informar o nível ou começar de forma conservadora.
 */
export function portaoCalibracao(p: { nivelEspecifico?: NivelEspecifico | null; conhecimentoEspecifico?: string; calibracao?: CalibracaoDoPerfil | null }): ResultadoPortao {
  if (p.calibracao) return { recomendacao: 'ja-calibrado', motivo: 'calibrado' }
  const texto = (p.conhecimentoEspecifico ?? '').trim()
  switch (p.nivelEspecifico ?? null) {
    case 'nenhum':
      // declarou não conhecer, mas descreveu conhecimento específico: incerteza que muda o recorte
      return texto ? { recomendacao: 'calibrar', motivo: 'conflito' } : { recomendacao: 'ensino-direto', motivo: 'nenhum' }
    case 'basico':
      return { recomendacao: 'ensino-direto', motivo: 'basico' }
    case 'intermediario':
    case 'avancado':
      return { recomendacao: 'calibrar', motivo: 'avancado' }
    default:
      return { recomendacao: 'informar-nivel', motivo: 'nao-informado' }
  }
}

/**
 * A formação começa pelo ENSINO (o diagnóstico geral inicial vira opcional e sai do "Continuar")?
 * Sim para quem declarou nenhum/básico e para quem já passou pela calibração (inclusive pulada):
 * o diagnóstico geral não repete a calibração.
 */
export function inicioPorEnsino(p: { nivelEspecifico?: NivelEspecifico | null; calibracao?: CalibracaoDoPerfil | null }): boolean {
  if (p.calibracao) return true
  return p.nivelEspecifico === 'nenhum' || p.nivelEspecifico === 'basico'
}

// ── Visão pública da sessão (o guia privado das sondas NUNCA aparece aqui) ─────────────────────

export interface SondaPublica {
  id: string
  incertezaId: string
  formato: 'pergunta' | 'tarefa-curta'
  enunciadoMarkdown: string
  tempoEstimadoMin: number
}

export interface SaidaCalibracaoPublica {
  operacao: 'planejar' | 'interpretar'
  status: 'suficiente' | 'sondar' | 'interpretado'
  pontoDePartida: { resumo: string; porArea: AreaPontoDePartida[] }
  incertezas: { id: string; descricao: string; impactoNoCurriculo: string }[]
  sondas: SondaPublica[]
  evidencias: { area: string; observacao: string; sondaId: string; trechoLiteral: string; natureza: 'declaracao' | 'amostra-textual'; forca: 'fraca' | 'moderada'; limites: string; impactoNoCurriculo: string }[]
  hipotesesDeTrabalho: string[]
  ausencias: string[]
}

export interface RespostaSondaV2 {
  sondaId: string
  status: 'respondida' | 'pulada' | 'indisponivel'
  resposta: string | null
}

export type FaseCalibracao = 'planejando' | 'sondando' | 'interpretando' | 'proposta' | 'falhou' | 'obsoleta'

export interface EstadoCalibracaoV2 {
  portao: ResultadoPortao
  calibracao: CalibracaoDoPerfil | null
  sessao: null | {
    uid: string
    fase: FaseCalibracao
    erro: string | null
    plano: SaidaCalibracaoPublica | null
    respostas: RespostaSondaV2[]
    proposta: { origem: 'planejar' | 'interpretar' | 'sistema'; status: string; saida: SaidaCalibracaoPublica; avisos: string[] } | null
  }
}
