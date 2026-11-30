/**
 * Entretenimento: domínio puro (sem banco, sem Node, sem i18n), usado pelo servidor e pelo front.
 * Regras de progresso, ciclos de consumo, "em dia", Radar e deduplicação. Ver docs/entretenimento.md.
 */

// ── Vocabulário ──────────────────────────────────────────────────────────────

export const TIPOS_OBRA = ['anime', 'serie', 'filme', 'manga', 'livro'] as const
export type TipoObra = (typeof TIPOS_OBRA)[number]

/** Status pessoal: a minha relação com a obra. */
export const STATUS_PESSOAL = ['quero', 'andamento', 'pausado', 'concluido', 'abandonado'] as const
export type StatusPessoal = (typeof STATUS_PESSOAL)[number]

/** Status externo: a situação da obra no mundo (independente de mim). */
export const STATUS_EXTERNO = ['lancando', 'aguardando', 'anunciada', 'finalizada', 'cancelada', 'desconhecido'] as const
export type StatusExterno = (typeof STATUS_EXTERNO)[number]

/** Como um ciclo terminou (null = ativo). */
export const RESULTADOS_CICLO = ['concluido', 'abandonado', 'interrompido'] as const
export type ResultadoCiclo = (typeof RESULTADOS_CICLO)[number]

export const TIPOS_EVENTO = [
  'progresso', // episódio/capítulo/página/% mudou
  'temporada_concluida',
  'filme_assistido',
  'correcao', // ajuste manual de progresso (não conta como consumo)
  'ciclo_iniciado',
  'ciclo_concluido',
  'ciclo_abandonado',
  'ciclo_interrompido',
  'ciclo_datas', // datas de um ciclo corrigidas pelo usuário (não é consumo)
  'status' // mudança de status pessoal
] as const
export type TipoEvento = (typeof TIPOS_EVENTO)[number]

/** Tipo de lançamento conhecido (informação externa). */
export const TIPOS_LANCAMENTO = ['episodio', 'temporada', 'capitulo', 'volume', 'filme', 'especial', 'spinoff', 'continuacao', 'cancelamento', 'outro'] as const
export type TipoLancamento = (typeof TIPOS_LANCAMENTO)[number]

/** Lançado = já disponível; anunciado = confirmado oficialmente, ainda não disponível. */
export const SITUACOES_LANCAMENTO = ['lancado', 'anunciado'] as const
export type SituacaoLancamento = (typeof SITUACOES_LANCAMENTO)[number]

export const PRECISOES_DATA = ['dia', 'mes', 'trimestre', 'ano', 'desconhecida'] as const
export type PrecisaoData = (typeof PRECISOES_DATA)[number]

export const ESTADOS_NOVIDADE = ['nova', 'vista', 'dispensada', 'adicionada'] as const
export type EstadoNovidade = (typeof ESTADOS_NOVIDADE)[number]

export const TIPOS_CONSULTA_IA = ['radar', 'enriquecer', 'continuar', 'franquia', 'ordem', 'recomendacoes', 'importacao'] as const
export type TipoConsultaIa = (typeof TIPOS_CONSULTA_IA)[number]

/** Desfecho da consulta para UMA obra: distingue "nada novo" de "não deu para saber" e de erro. */
export const DESFECHOS_CONSULTA = ['novidades', 'sem_novidades', 'inconclusivo', 'erro'] as const
export type DesfechoConsulta = (typeof DESFECHOS_CONSULTA)[number]

export const ehVideo = (t: TipoObra): boolean => t === 'anime' || t === 'serie' || t === 'filme'
export const ehSeriado = (t: TipoObra): boolean => t === 'anime' || t === 'serie'
export const ehLeitura = (t: TipoObra): boolean => t === 'manga' || t === 'livro'

// ── Entidades (formato da API) ───────────────────────────────────────────────

export interface IdsExternos {
  anilist?: number
  mal?: number
  tmdb?: number
  tvmaze?: number
  imdb?: string
  mangadex?: string
  openlibrary?: string
}

export interface Progresso {
  temporada: number | null
  /** Último episódio assistido NA temporada. */
  episodio: number | null
  /** Numeração absoluta (animes longos), quando o usuário usa. */
  episodioAbsoluto: number | null
  temporadaConcluida: boolean
  /** Rótulo como digitado: "1044", "1044.5", "Extra 3". */
  capitulo: string | null
  /** Número comparável derivado do rótulo (null = especial, não comparável). */
  capituloNum: number | null
  pagina: number | null
  totalPaginas: number | null
  /** 0–100 (livros por porcentagem). */
  percentual: number | null
  /** Filme assistido. */
  assistido: boolean
  /** "Já vi, mas não sei onde parei." */
  desconhecido: boolean
  /** Livros: unidade principal de progresso escolhida (null = a que estiver preenchida). */
  unidade: UnidadeLivro | null
}

export const UNIDADES_LIVRO = ['pagina', 'capitulo', 'percentual'] as const
export type UnidadeLivro = (typeof UNIDADES_LIVRO)[number]

export const PROGRESSO_VAZIO: Progresso = {
  temporada: null,
  episodio: null,
  episodioAbsoluto: null,
  temporadaConcluida: false,
  capitulo: null,
  capituloNum: null,
  pagina: null,
  totalPaginas: null,
  percentual: null,
  assistido: false,
  desconhecido: false,
  unidade: null
}

export interface Franquia {
  id: number
  titulo: string
  titulosAlternativos: string[]
  notas: string | null
  favorito: boolean
  /** Capa própria (arquivo local); sem ela, a UI usa a capa de uma obra da franquia. */
  capa: string | null
  criadoEm: string
  atualizadoEm: string
}

export interface Ciclo {
  id: number
  obraId: number
  numero: number
  iniciadoEm: string
  terminadoEm: string | null
  resultado: ResultadoCiclo | null
  progresso: Progresso
  /**
   * Ciclo registrado pelo cadastro/importação e com datas nunca corrigidas: início e fim são a data
   * do REGISTRO, não do consumo (a conclusão é conhecida; a data, não). A UI mostra "data não informada".
   */
  datasDoRegistro?: boolean
}

export interface Lancamento {
  id: number
  obraId: number
  tipo: TipoLancamento
  situacao: SituacaoLancamento
  titulo: string | null
  temporada: number | null
  episodio: number | null
  episodioAbsoluto: number | null
  capituloNum: number | null
  data: string | null
  precisao: PrecisaoData
  fontes: string[]
  origem: 'manual' | 'ia'
  chave: string
  criadoEm: string
  atualizadoEm: string
}

export interface Obra {
  id: number
  franquiaId: number | null
  tipo: TipoObra
  titulo: string
  titulosAlternativos: string[]
  ano: number | null
  generos: string[]
  autor: string | null
  status: StatusPessoal
  statusExterno: StatusExterno
  nota: number | null
  favorito: boolean
  /** 0 = normal, 1 = alta, 2 = máxima. */
  prioridade: number
  monitorar: boolean
  /** Quer ser avisado de continuações (vem da planilha). */
  interesseContinuacao: boolean
  linkContinuar: string | null
  notas: string | null
  capa: string | null
  idsExternos: IdsExternos
  radarVerificadoEm: string | null
  radarDesfecho: DesfechoConsulta | null
  criadoEm: string
  atualizadoEm: string
}

/** Obra na listagem: com o ciclo ativo (ou o último), o último lançamento e a última atividade. */
export interface ObraResumo extends Obra {
  franquiaTitulo: string | null
  ciclo: Ciclo | null
  ciclos: number
  ultimoLancado: Lancamento | null
  proximoAnunciado: Lancamento | null
  /** Qualquer evento (inclui status e correções). */
  ultimaAtividadeEm: string | null
  /** Último consumo registrado (progresso, temporada, filme): base do "ficou para trás". */
  ultimoConsumoEm: string | null
  emDia: EmDia
  novidades: number
}

export interface Evento {
  id: number
  obraId: number
  cicloId: number | null
  em: string
  tipo: TipoEvento
  antes: Partial<Progresso> | { status: StatusPessoal } | null
  depois: Partial<Progresso> | { status: StatusPessoal } | null
  nota: string | null
}

// ── Entradas e saídas da API (ent:*) ─────────────────────────────────────────

export interface FranquiaInput {
  titulo: string
  titulosAlternativos?: string[]
  notas?: string | null
  favorito?: boolean
}

export interface ObraInput {
  tipo: TipoObra
  titulo: string
  status?: StatusPessoal
  franquiaId?: number | null
  titulosAlternativos?: string[]
  ano?: number | null
  generos?: string[]
  autor?: string | null
  statusExterno?: StatusExterno
  nota?: number | null
  favorito?: boolean
  prioridade?: number
  monitorar?: boolean
  interesseContinuacao?: boolean
  linkContinuar?: string | null
  notas?: string | null
  idsExternos?: IdsExternos
  /** Progresso inicial (ex.: importação, "já estou no ep. 5"). */
  progresso?: Partial<Progresso>
}

export interface LancamentoInput {
  tipo: TipoLancamento
  situacao: SituacaoLancamento
  titulo?: string | null
  temporada?: number | null
  episodio?: number | null
  episodioAbsoluto?: number | null
  capituloNum?: number | null
  data?: string | null
  precisao?: string | null
  fontes?: string[]
}

export interface DetalheObra {
  obra: ObraResumo
  ciclos: Ciclo[]
  eventos: Evento[]
  lancamentos: Lancamento[]
}

export interface FiltroHistorico {
  /** Início do período: instante ISO (o cliente manda a meia-noite LOCAL) ou só a data (UTC). */
  de?: string | null
  /** Fim do período, exclusivo quando instante; data = o dia inteiro (UTC). */
  ate?: string | null
  tipoObra?: TipoObra | null
  obraId?: number | null
  franquiaId?: number | null
  /** Todas as atividades (correções, status, cadastro…). Padrão: só consumo (TIPOS_HISTORICO_CONSUMO). */
  incluirAjustes?: boolean
  /** Página seguinte: eventos antes deste (ordem: mais recentes primeiro). */
  cursor?: { em: string; id: number } | null
  limite?: number
}

export interface EventoHistorico extends Evento {
  obraTitulo: string
  obraTipo: TipoObra
  franquiaId: number | null
  cicloNumero: number | null
  /** Registrado pelo cadastro (progresso informado ao cadastrar): nunca conta como consumo. */
  cadastro: boolean
}

export interface PaginaHistorico {
  eventos: EventoHistorico[]
  /** Cursor da próxima página (null = acabou). */
  proximo: { em: string; id: number } | null
}

/** Resultado de uma mudança de progresso: a obra atualizada e o token para desfazer (curto prazo). */
export interface ResultadoProgresso {
  obra: ObraResumo
  desfazer: string | null
}

// ── Capítulos ────────────────────────────────────────────────────────────────

/**
 * Número comparável de um rótulo de capítulo. Aceita "12", "12.5", "12,5", "Cap. 12", "Ch 12", "#12".
 * Rótulos especiais ("Extra 3", "Oneshot") devolvem null: são guardados, mas não comparados.
 */
export function numeroDoCapitulo(rotulo: string | null | undefined): number | null {
  const s = String(rotulo ?? '').trim()
  if (!s) return null
  const m = s.match(/^(?:cap(?:[ií]tulo)?|ch(?:apter)?|#)?\.?\s*(\d+(?:[.,]\d+)?)$/i)
  if (!m) return null
  const n = Number(m[1].replace(',', '.'))
  return Number.isFinite(n) && n >= 0 ? n : null
}

// ── Normalização do progresso ────────────────────────────────────────────────

const inteiro = (v: unknown, max = 100_000): number | null => {
  if (v == null || v === '') return null
  const n = Number(v)
  if (!Number.isFinite(n)) return null
  const i = Math.floor(n)
  return i < 0 ? null : Math.min(i, max)
}

/** Valida e limpa o progresso para o tipo; campos que não fazem sentido no tipo são zerados. */
export function normalizarProgresso(tipo: TipoObra, entrada: Partial<Progresso> | null | undefined): Progresso {
  const e = entrada ?? {}
  const p: Progresso = { ...PROGRESSO_VAZIO, desconhecido: !!e.desconhecido }
  if (ehSeriado(tipo)) {
    p.temporada = inteiro(e.temporada, 999)
    p.episodio = inteiro(e.episodio)
    p.episodioAbsoluto = inteiro(e.episodioAbsoluto)
    p.temporadaConcluida = !!e.temporadaConcluida
  } else if (tipo === 'filme') {
    p.assistido = !!e.assistido
  } else {
    const cap = e.capitulo == null ? '' : String(e.capitulo).trim().slice(0, 40)
    p.capitulo = cap || null
    p.capituloNum = numeroDoCapitulo(cap)
    if (tipo === 'livro') {
      p.unidade = (UNIDADES_LIVRO as readonly string[]).includes(String(e.unidade)) ? (e.unidade as UnidadeLivro) : null
      p.totalPaginas = inteiro(e.totalPaginas, 100_000)
      const pag = inteiro(e.pagina, 100_000)
      p.pagina = pag != null && p.totalPaginas != null ? Math.min(pag, p.totalPaginas) : pag
      const pct = e.percentual == null || e.percentual === ('' as never) ? null : Number(e.percentual)
      p.percentual = pct != null && Number.isFinite(pct) ? Math.min(100, Math.max(0, Math.round(pct * 10) / 10)) : null
    }
  }
  // progresso concreto derruba o "desconhecido"
  if (temProgresso(tipo, p)) p.desconhecido = false
  return p
}

/** O ciclo tem algum marcador concreto? */
export function temProgresso(tipo: TipoObra, p: Progresso): boolean {
  if (ehSeriado(tipo)) return p.episodio != null || p.episodioAbsoluto != null || p.temporadaConcluida || (p.temporada ?? 0) > 1
  if (tipo === 'filme') return p.assistido
  if (tipo === 'manga') return p.capitulo != null
  return p.capitulo != null || p.pagina != null || p.percentual != null
}

/** Campos que mudaram (para o evento: antes/depois só com o que mudou). */
export function diffProgresso(a: Progresso, b: Progresso): { antes: Partial<Progresso>; depois: Partial<Progresso> } | null {
  const antes: Partial<Progresso> = {}
  const depois: Partial<Progresso> = {}
  for (const k of Object.keys(PROGRESSO_VAZIO) as (keyof Progresso)[]) {
    if (k === 'capituloNum') continue // derivado de `capitulo`
    if (a[k] !== b[k]) {
      ;(antes as Record<string, unknown>)[k] = a[k]
      ;(depois as Record<string, unknown>)[k] = b[k]
    }
  }
  return Object.keys(depois).length ? { antes, depois } : null
}

// ── Ações rápidas ────────────────────────────────────────────────────────────

export const PASSOS = ['episodio', 'capitulo', 'temporada', 'concluirTemporada', 'assistido', 'pagina'] as const
export type Passo = (typeof PASSOS)[number]

/** Passos de um clique que fazem sentido no tipo (o primeiro é o principal). */
export function passosDoTipo(tipo: TipoObra): Passo[] {
  if (ehSeriado(tipo)) return ['episodio', 'concluirTemporada', 'temporada']
  if (tipo === 'filme') return ['assistido']
  if (tipo === 'manga') return ['capitulo']
  return ['capitulo', 'pagina']
}

/**
 * +1 com um clique. Episódio: +1 na temporada (e no absoluto, se usado); começa na temporada 1.
 * Capítulo: próximo inteiro ("1044.5" → "1045"; especial sem número → não avança).
 * Nova temporada: temporada+1, episódio 0. Concluir temporada: marca a temporada, não a obra.
 */
export function avancar(tipo: TipoObra, atual: Progresso, passo: Passo): Progresso {
  if (!passosDoTipo(tipo).includes(passo)) throw new Error(`Passo "${passo}" não vale para ${tipo}.`)
  const p: Progresso = { ...atual, desconhecido: false }
  switch (passo) {
    case 'episodio':
      if (p.temporadaConcluida) {
        // depois de concluir a temporada, o próximo episódio é o 1º da seguinte
        p.temporada = (p.temporada ?? 1) + 1
        p.episodio = 1
        p.temporadaConcluida = false
      } else {
        p.temporada = p.temporada ?? 1
        p.episodio = (p.episodio ?? 0) + 1
      }
      if (p.episodioAbsoluto != null) p.episodioAbsoluto += 1
      break
    case 'concluirTemporada':
      p.temporada = p.temporada ?? 1
      p.temporadaConcluida = true
      break
    case 'temporada':
      p.temporada = (p.temporada ?? 0) + 1
      p.episodio = 0
      p.temporadaConcluida = false
      break
    case 'assistido':
      p.assistido = true
      break
    case 'capitulo': {
      const n = numeroDoCapitulo(p.capitulo)
      if (p.capitulo != null && n == null) throw new Error('Capítulo especial: atualize manualmente.')
      const prox = n == null ? 1 : Math.floor(n) + 1
      p.capitulo = String(prox)
      p.capituloNum = prox
      break
    }
    case 'pagina':
      p.pagina = (p.pagina ?? 0) + 1
      if (p.totalPaginas != null) p.pagina = Math.min(p.pagina, p.totalPaginas)
      break
  }
  return normalizarProgresso(tipo, p)
}

// ── Livros ───────────────────────────────────────────────────────────────────

/** Unidade em uso: a escolhida; senão a que estiver preenchida (capítulo, página, %). */
export function unidadeDoLivro(p: Progresso): UnidadeLivro {
  if (p.unidade) return p.unidade
  if (p.capitulo != null) return 'capitulo'
  if (p.percentual != null && p.pagina == null) return 'percentual'
  return 'pagina'
}

/** % lido: o informado (unidade %), ou página/total quando o total é conhecido. Nunca inventa. */
export function percentualLido(p: Progresso): number | null {
  const u = unidadeDoLivro(p)
  if (u === 'percentual') return p.percentual
  if (u === 'pagina' && p.pagina != null && p.totalPaginas) return Math.min(100, Math.round((p.pagina / p.totalPaginas) * 100))
  return null
}

/** Campos que configuram o progresso, sem ser consumo (mudar só eles = ajuste). */
const CAMPOS_DE_AJUSTE: (keyof Progresso)[] = ['unidade', 'totalPaginas']
export const soAjuste = (depois: Partial<Progresso>): boolean => Object.keys(depois).every((k) => CAMPOS_DE_AJUSTE.includes(k as keyof Progresso))

/**
 * Progresso ao concluir a obra, quando dá para saber: filme → assistido; livro por página com
 * total conhecido → última página; livro por % → 100. Senão null (fica como está).
 */
export function progressoAoConcluir(tipo: TipoObra, p: Progresso): Progresso | null {
  if (tipo === 'filme') return p.assistido ? null : { ...p, assistido: true, desconhecido: false }
  if (tipo !== 'livro') return null
  const u = unidadeDoLivro(p)
  if (u === 'pagina' && p.totalPaginas && (p.pagina ?? 0) < p.totalPaginas) return normalizarProgresso(tipo, { ...p, pagina: p.totalPaginas })
  if (u === 'percentual' && (p.percentual ?? 0) < 100) return normalizarProgresso(tipo, { ...p, percentual: 100 })
  return null
}

/** Progresso inicial de um ciclo novo (reler): livro mantém unidade e total de páginas; o resto zera. */
export function progressoDoNovoCiclo(tipo: TipoObra, anterior: Progresso | null | undefined): Progresso {
  if (tipo !== 'livro' || !anterior) return PROGRESSO_VAZIO
  return normalizarProgresso(tipo, { unidade: anterior.unidade, totalPaginas: anterior.totalPaginas })
}

/** Tipo do evento de um passo rápido. */
export function eventoDoPasso(passo: Passo): TipoEvento {
  return passo === 'concluirTemporada' ? 'temporada_concluida' : passo === 'assistido' ? 'filme_assistido' : 'progresso'
}

// ── "Em dia" (derivado) ──────────────────────────────────────────────────────

export type EmDia = 'em_dia' | 'atrasado' | 'desconhecido' | 'nao_se_aplica'

/** Marco externo comparável: o último lançamento JÁ LANÇADO conhecido. */
export type Marco = Pick<Lancamento, 'tipo' | 'temporada' | 'episodio' | 'episodioAbsoluto' | 'capituloNum'>

/**
 * Estou em dia com o que já saiu? Compara o progresso com o último lançamento lançado conhecido.
 * Não é "concluí": uma série em lançamento pode estar em dia e continuar em andamento.
 * Sem informação externa ou sem progresso conhecido → 'desconhecido' (nunca chuta).
 */
export function emDia(tipo: TipoObra, p: Progresso | null, marco: Marco | null): EmDia {
  if (tipo === 'livro') return 'nao_se_aplica'
  if (tipo === 'filme') return p?.assistido ? 'em_dia' : marco ? 'atrasado' : 'desconhecido'
  if (!p || p.desconhecido || !marco) return 'desconhecido'
  if (tipo === 'manga') {
    if (marco.capituloNum == null || p.capituloNum == null) return 'desconhecido'
    return p.capituloNum >= marco.capituloNum ? 'em_dia' : 'atrasado'
  }
  // anime/série: absoluto quando os dois têm
  if (marco.episodioAbsoluto != null && p.episodioAbsoluto != null) return p.episodioAbsoluto >= marco.episodioAbsoluto ? 'em_dia' : 'atrasado'
  if (marco.temporada == null) return 'desconhecido'
  const tp = p.temporada ?? (p.episodio != null ? 1 : null)
  if (tp == null) return 'desconhecido'
  if (tp > marco.temporada) return 'em_dia'
  if (tp < marco.temporada) return 'atrasado'
  // mesma temporada
  if (p.temporadaConcluida) return 'em_dia'
  if (marco.episodio == null) return 'desconhecido' // só sei que a temporada saiu, não quantos episódios
  if (p.episodio == null) return 'desconhecido'
  return p.episodio >= marco.episodio ? 'em_dia' : 'atrasado'
}

/** Ordena lançamentos lançados para achar o mais recente (temporada/episódio/capítulo, depois data). */
export function compararLancamentos(a: Marco & { data?: string | null }, b: Marco & { data?: string | null }): number {
  const ka = [a.episodioAbsoluto ?? -1, a.temporada ?? -1, a.episodio ?? -1, a.capituloNum ?? -1]
  const kb = [b.episodioAbsoluto ?? -1, b.temporada ?? -1, b.episodio ?? -1, b.capituloNum ?? -1]
  for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i]
  return String(a.data ?? '').localeCompare(String(b.data ?? ''))
}

// ── Status e ciclos ──────────────────────────────────────────────────────────

export interface TransicaoCiclo {
  /** Abrir um ciclo novo (não há ciclo ativo). */
  abrir: boolean
  /** Fechar o ciclo ativo com este resultado. */
  fechar: ResultadoCiclo | null
}

/**
 * O que acontece com os ciclos quando o status pessoal muda.
 *  - em andamento / pausado sem ciclo ativo → abre (pausado implica que começou);
 *  - concluído → fecha o ativo como concluído (sem ativo: abre e fecha, ex. filme já visto ao cadastrar);
 *  - abandonado → fecha o ativo como abandonado (sem ativo: nada);
 *  - quero → nada (o histórico fica).
 */
export function transicaoDeStatus(novo: StatusPessoal, temCicloAtivo: boolean): TransicaoCiclo {
  switch (novo) {
    case 'andamento':
    case 'pausado':
      return { abrir: !temCicloAtivo, fechar: null }
    case 'concluido':
      return { abrir: !temCicloAtivo, fechar: 'concluido' }
    case 'abandonado':
      return { abrir: false, fechar: temCicloAtivo ? 'abandonado' : null }
    default:
      return { abrir: false, fechar: null }
  }
}

/** Mexer no progresso de uma obra "quero"/"concluída"/"abandonada" a coloca em andamento? */
export function statusAoProgredir(atual: StatusPessoal): StatusPessoal {
  return atual === 'quero' || atual === 'pausado' ? 'andamento' : atual
}

// ── Radar, esquecidas, deduplicação ──────────────────────────────────────────

/** Elegível ao "Verificar novidades": audiovisual ou mangá, monitorado, e não abandonado (qualquer outro status vale). */
export function elegivelAoRadar(o: Pick<Obra, 'tipo' | 'status' | 'monitorar'>): boolean {
  return o.tipo !== 'livro' && o.status !== 'abandonado' && o.monitorar
}

export const DIAS_ESQUECIDA = 45
/** Prazos oferecidos na Visão geral (preferência `ent_dias_esquecida`). */
export const PRAZOS_ESQUECIDA = [15, 30, 45, 60, 90] as const

/**
 * "Ficou para trás": só obra EM ANDAMENTO sem consumo há `dias`. Nunca: concluída, abandonada,
 * pausada (intencional), não iniciada, em dia, nem temporada concluída sem evidência de episódio
 * pendente (aguardando continuação). Referência = último consumo registrado; sem nenhum, o início
 * do ciclo; sem ciclo, o cadastro. Edição de metadados, capa ou nota NÃO conta (não é consumo).
 */
export function esquecida(
  o: Pick<ObraResumo, 'status' | 'tipo' | 'emDia' | 'ciclo' | 'criadoEm' | 'ultimoConsumoEm'>,
  hoje: Date,
  dias = DIAS_ESQUECIDA
): boolean {
  return diasParado(o, hoje, dias) != null
}

/** Dias sem consumo de uma obra esquecida; null se ela não está esquecida. */
export function diasParado(o: Pick<ObraResumo, 'status' | 'tipo' | 'emDia' | 'ciclo' | 'criadoEm' | 'ultimoConsumoEm'>, hoje: Date, dias = DIAS_ESQUECIDA): number | null {
  if (o.status !== 'andamento' || o.emDia === 'em_dia') return null
  // terminou a temporada e nada indica episódio novo: está esperando, não esqueceu
  if (ehSeriado(o.tipo) && o.ciclo?.progresso.temporadaConcluida && o.emDia !== 'atrasado') return null
  const t = Date.parse(o.ultimoConsumoEm ?? (o.ciclo && !o.ciclo.terminadoEm ? o.ciclo.iniciadoEm : null) ?? o.criadoEm)
  if (!Number.isFinite(t)) return null
  const n = Math.floor((hoje.getTime() - t) / 86_400_000)
  return n >= dias ? n : null
}

// ── Consumo (Histórico e estatísticas) ───────────────────────────────────────

/** Nota gravada nos eventos criados pelo cadastro: o progresso informado ao cadastrar não é consumo. */
export const NOTA_CADASTRO = 'cadastro'
/** Nota para a futura importação da planilha (E06): mesmo tratamento do cadastro. */
export const NOTA_IMPORTACAO = 'importacao'
/** Eventos com estas notas são registro, nunca consumo (nem estatística, nem "último consumo"). */
export const NOTAS_DE_REGISTRO = [NOTA_CADASTRO, NOTA_IMPORTACAO] as const

/** Eventos que são consumo de verdade (quando não vêm do cadastro). Correção, status e ciclos não. */
export const TIPOS_CONSUMO: TipoEvento[] = ['progresso', 'temporada_concluida', 'filme_assistido']
/** O que o Histórico mostra no modo "só consumo": o consumo + início e conclusão de ciclos. */
export const TIPOS_HISTORICO_CONSUMO: TipoEvento[] = [...TIPOS_CONSUMO, 'ciclo_iniciado', 'ciclo_concluido']

/**
 * Próxima unidade a consumir, só quando dá para saber pelo próprio progresso (nunca diz que ela já
 * saiu). Temporada concluída, capítulo especial, progresso vazio/desconhecido → null.
 */
export function proximaUnidade(tipo: TipoObra, p: Progresso | null | undefined): { temporada: number; episodio: number } | { capitulo: number } | null {
  if (!p || p.desconhecido) return null
  if (ehSeriado(tipo)) {
    if (p.temporadaConcluida) return null
    if (p.episodio != null) return { temporada: p.temporada ?? 1, episodio: p.episodio + 1 }
    return p.temporada != null ? { temporada: p.temporada, episodio: 1 } : null
  }
  if (tipo === 'manga' || (tipo === 'livro' && p.unidade === 'capitulo')) return p.capituloNum != null ? { capitulo: Math.floor(p.capituloNum) + 1 } : null
  return null
}

/** Texto normalizado para comparar títulos (sem acento, caixa, pontuação). */
export function normalizarTitulo(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    // letras e números de qualquer escrita (títulos alternativos em japonês, coreano…)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/**
 * Chave de deduplicação de um lançamento/novidade: o MESMO fato encontrado duas vezes (ou por duas
 * consultas) gera a mesma chave. Usa os números quando há; senão o título normalizado.
 */
export function chaveLancamento(l: { tipo: TipoLancamento; temporada?: number | null; episodio?: number | null; episodioAbsoluto?: number | null; capituloNum?: number | null; titulo?: string | null }): string {
  const nums = [l.temporada, l.episodio, l.episodioAbsoluto, l.capituloNum].map((n) => (n == null ? '' : String(n)))
  const temNumero = nums.some(Boolean)
  return [l.tipo, ...nums, temNumero ? '' : normalizarTitulo(l.titulo ?? '')].join('|')
}

// ── Validação de datas ───────────────────────────────────────────────────────

/** Data parcial válida conforme a precisão ("2026", "2026-07", "2026-07-14"); null se inválida. */
export function dataComPrecisao(data: unknown, precisao: unknown): { data: string | null; precisao: PrecisaoData } {
  const p = (PRECISOES_DATA as readonly string[]).includes(String(precisao)) ? (precisao as PrecisaoData) : 'desconhecida'
  const s = typeof data === 'string' ? data.trim() : ''
  const m = s.match(/^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/)
  if (!m) return { data: null, precisao: 'desconhecida' }
  const [, y, mo, d] = m
  const ano = Number(y)
  if (ano < 1900 || ano > 2100) return { data: null, precisao: 'desconhecida' }
  if (mo && (Number(mo) < 1 || Number(mo) > 12)) return { data: null, precisao: 'desconhecida' }
  if (d) {
    const dt = new Date(`${y}-${mo}-${d}T00:00:00Z`)
    if (isNaN(dt.getTime()) || dt.getUTCDate() !== Number(d)) return { data: null, precisao: 'desconhecida' }
  }
  // a precisão nunca é maior que o que a data mostra
  const max: PrecisaoData = d ? 'dia' : mo ? 'mes' : 'ano'
  const ordem: PrecisaoData[] = ['ano', 'trimestre', 'mes', 'dia']
  const efetiva = p === 'desconhecida' ? max : ordem.indexOf(p) > ordem.indexOf(max) ? max : p
  return { data: s, precisao: efetiva }
}
