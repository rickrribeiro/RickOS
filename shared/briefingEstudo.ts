/**
 * Briefing de um estudo guiado a partir da Memória Pessoal (`estudos.briefing`).
 * Sugestões por campo, com origem; nada é aplicado sem o usuário selecionar.
 */

export type CampoBriefing = 'conhecimentoEspecifico' | 'conhecimentosAdjacentes' | 'experiencias' | 'restricoes' | 'objetivosRelacionados'

/** O que a memória diz — nunca "domínio demonstrado": domínio só vem das avaliações do estudo. */
export type ClasseBriefing = 'declarado' | 'experiencia' | 'hipotese'

export interface OrigemBriefing {
  id: number
  titulo: string
  categoria: string | null
  /** AAAA-MM-DD da última atualização da memória. */
  atualizadaEm: string
}

export interface SugestaoBriefing {
  /** Estável dentro de um resultado (para a UI selecionar/editar). */
  chave: string
  campo: CampoBriefing
  texto: string
  classe: ClasseBriefing
  origem: OrigemBriefing[]
  /** Pergunta ao usuário quando há conflito, desatualização ou hipótese. */
  confirmar: string | null
  /** Pré-seleção: só o que não precisa de confirmação. */
  selecionada: boolean
}

export interface PedidoBriefing {
  nome: string
  tipoEstudo: 'engenharia' | 'idioma' | 'outro'
  idiomaAlvo: string | null
  pedido: string
  objetivo: string
}

export interface ResultadoBriefing {
  /** false = integração desligada em Configurações → Memória (ou bloqueada pela política). */
  permitido: boolean
  modo: 'busca' | 'ia'
  sugestoes: SugestaoBriefing[]
  /** Memórias consideradas (após política) — para explicar resultados vazios. */
  consideradas: number
  aviso: string | null
}

export const CAMPOS_BRIEFING: CampoBriefing[] = ['conhecimentoEspecifico', 'conhecimentosAdjacentes', 'experiencias', 'restricoes', 'objetivosRelacionados']

/** Campos do formulário do estudo guiado que o briefing pode completar (texto como o usuário edita). */
export interface FormBriefing {
  objetivo: string
  jaSei: string
  /** Uma por linha. */
  adjacentes: string
  /** Uma por linha. */
  restricoes: string
}

const norm = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** Linha que vai para o perfil: deixa explícito o que é experiência ou hipótese (nunca domínio). */
export function linhaAprovada(s: Pick<SugestaoBriefing, 'campo' | 'texto' | 'classe'>): string {
  const t = s.texto.trim()
  if (s.classe === 'hipotese') return `(a confirmar) ${t}`
  if (s.campo === 'experiencias' || s.classe === 'experiencia') return `Experiência: ${t} (não indica domínio do assunto)`
  return t
}

/**
 * Aplica as sugestões APROVADAS ao formulário sem sobrescrever nada: só acrescenta linhas que
 * ainda não estão lá. O que o usuário digitou continua igual e na mesma posição.
 */
export function aplicarBriefing(f: FormBriefing, aprovadas: Pick<SugestaoBriefing, 'campo' | 'texto' | 'classe'>[]): FormBriefing {
  const out = { ...f }
  const acrescentar = (atual: string, linha: string): string => {
    const linhas = atual.split('\n')
    if (linhas.some((l) => norm(l).includes(norm(linha)) && norm(linha))) return atual
    return atual.trim() ? `${atual.replace(/\s+$/, '')}\n${linha}` : linha
  }
  for (const s of aprovadas) {
    if (!s.texto.trim()) continue
    const linha = linhaAprovada(s)
    if (s.campo === 'conhecimentoEspecifico') out.jaSei = acrescentar(out.jaSei, linha)
    else if (s.campo === 'conhecimentosAdjacentes' || s.campo === 'experiencias') out.adjacentes = acrescentar(out.adjacentes, linha)
    else if (s.campo === 'restricoes') out.restricoes = acrescentar(out.restricoes, linha)
    else out.objetivo = acrescentar(out.objetivo, `Relacionado: ${linha}`)
  }
  return out
}
