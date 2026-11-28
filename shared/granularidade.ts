/**
 * Preferência de granularidade do estudo guiado (proposta aprovada em
 * docs/studies/PROPOSTA-GRANULARIDADE.md). Fica em `perfil.restricoes.preferencias` (JSON do
 * perfil, sem migração) e chega SÓ às chamadas que já recebem `restricoes_e_preferencias`
 * (Curriculum Architect, Reviewer, correção e calibração). O Lesson Author não a recebe: a aula fica
 * focada porque a ESPECIFICAÇÃO da unidade é menor, não porque alguém pediu resumo.
 *
 * Sem preferência, o objeto enviado é exatamente o de antes (o hash das entradas não muda).
 * Os textos de orientação são a preferência declarada, em palavras do estudante; não são quotas.
 */
export type Granularidade = 'focada' | 'equilibrada' | 'extensa'
export const GRANULARIDADES: Granularidade[] = ['focada', 'equilibrada', 'extensa']

export interface PreferenciasEstudo {
  granularidade?: Granularidade | null
  /** Complemento livre opcional do estudante. */
  descricao?: string | null
}

/** O que a preferência significa, como declaração do estudante (vai para a IA em pt). */
export const ORIENTACAO_GRANULARIDADE: Record<Granularidade, string> = {
  focada:
    'Prefiro aulas focadas: sessões geralmente de 15–30 minutos (orientação, não limite), mantendo profundidade de masterclass. Quero a formação organizada como o índice de um excelente livro técnico: títulos específicos, mecanismos bem delimitados, progressão clara e fácil consulta posterior. Quando mecanismos relacionados precisam de explicações, modelos mentais ou aplicações substancialmente diferentes, prefiro aulas próprias; conhecimentos inseparáveis devem ficar juntos. Não há número ideal de unidades: não encurte a formação para terminar rápido nem a infle artificialmente.',
  equilibrada:
    'Prefiro aulas equilibradas: sessões geralmente de 30–60 minutos (orientação, não limite), agrupando mecanismos estreitamente relacionados numa mesma aula, sem perder profundidade.',
  extensa: 'Prefiro masterclasses extensas: sessões de imersão que podem cobrir vários mecanismos relacionados numa mesma aula, com a profundidade necessária.'
}

export function preferenciasNormalizadas(p: PreferenciasEstudo | null | undefined): PreferenciasEstudo | null {
  const g = p?.granularidade && GRANULARIDADES.includes(p.granularidade) ? p.granularidade : null
  const d = p?.descricao?.trim() ? p.descricao.trim().slice(0, 1000) : null
  if (!g && !d) return null
  return { ...(g ? { granularidade: g } : {}), ...(d ? { descricao: d } : {}) }
}

/**
 * `restricoes` como vão para a IA. Sem preferência: o MESMO objeto de antes (sem a chave
 * `preferencias`). Com preferência: acrescenta `preferencias` com a orientação por extenso.
 */
export function restricoesParaIA<R extends { declaradas: string[]; decisoesReservadas: string[]; preferencias?: PreferenciasEstudo | null }>(r: R): Record<string, unknown> {
  const { preferencias, ...resto } = r
  const p = preferenciasNormalizadas(preferencias)
  if (!p) return resto
  return {
    ...resto,
    preferencias: {
      ...(p.granularidade ? { granularidade: p.granularidade, orientacao: ORIENTACAO_GRANULARIDADE[p.granularidade] } : {}),
      ...(p.descricao ? { descricao: p.descricao } : {})
    }
  }
}

const PADROES: [Granularidade, RegExp][] = [
  ['focada', /\b(aulas? focadas?|sess(?:ão|oes|ões) curtas?|15\s*[–-]\s*30\s*min)/i],
  ['equilibrada', /\b(aulas? equilibradas?|30\s*[–-]\s*60\s*min)/i],
  ['extensa', /\b(masterclass(?:es)? extensas?|imers[ãa]o)/i]
]

/**
 * Mapeamento DETERMINÍSTICO das `preferencias` (lista de textos) do contrato proposto da entrevista
 * pedagógica (`study-interview.v1`, ainda não implementada) para a granularidade. Só sugere: o
 * formulário mostra o valor pré-selecionado e o estudante confirma. Ambíguo (mais de um nível) ou
 * nenhum → sem sugestão; os textos continuam como estão.
 */
export function granularidadeSugerida(preferencias: string[]): Granularidade | null {
  const achados = new Set<Granularidade>()
  for (const t of preferencias) for (const [g, re] of PADROES) if (re.test(t)) achados.add(g)
  return achados.size === 1 ? [...achados][0] : null
}
