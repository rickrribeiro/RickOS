import { jsonParaMarkdown } from '../leitura'
import { ponteiro, unidadesEmOrdem, type Curriculo, type Unidade } from './contrato'

/**
 * Apresentações legíveis e COMPLETAS (nenhuma unidade ou campo resumido) de um currículo R3, do
 * currículo legado (formato antigo da produção) e o mapeamento experimental de uma unidade para a
 * `especificacao_aula` do Lesson Author V1. Só leitura: nada aqui muda rotas, persistência ou prompts.
 */
const lista = (l: string[] | undefined): string => (l?.length ? l.map((x) => `- ${x}`).join('\n') : '_(lista vazia)_')
const ids = (l: string[] | undefined): string => (l?.length ? l.join(', ') : '_(nenhum)_')

export function unidadeEmMarkdown(u: Unidade, caminho: (string | number)[], nivel = 4): string {
  const h = '#'.repeat(nivel)
  return [
    `${h} ${u.id} — ${u.titulo}`,
    '',
    `\`${ponteiro(caminho)}\` · tipo **${u.tipo}** · prioridade **${u.prioridade}**`,
    '',
    `**Pergunta central:** ${u.perguntaCentral}`,
    '',
    `**Objetivos:**\n${lista(u.objetivos)}`,
    '',
    `**Conceitos:**\n${lista(u.conceitos)}`,
    '',
    `**Relações:** ${u.relacoes}`,
    '',
    `**Limites de escopo:** ${u.limitesEscopo}`,
    '',
    `**Exemplo:** ${u.exemplo}`,
    '',
    `**Atividade:** ${u.atividade}`,
    '',
    `**Pergunta diagnóstica:** ${u.perguntaDiagnostica}`,
    '',
    `**Critérios de domínio:**\n${lista(u.criteriosDominio)}`,
    '',
    `**Competências:** ${ids(u.competencias)}`,
    '',
    `**Pré-requisitos:** ${ids(u.preRequisitos)}`,
    '',
    `**Pré-requisitos externos:**\n${lista(u.preRequisitosExternos)}`
  ].join('\n')
}

/** Currículo inteiro em Markdown. `nivel` = nível do título principal. */
export function curriculoEmMarkdown(c: Curriculo, nivel = 1): string {
  const h = (n: number): string => '#'.repeat(Math.min(nivel + n, 6))
  const ordem = unidadesEmOrdem(c)
  const essenciaisPor = new Map<string, string[]>()
  for (const { u } of ordem) for (const k of u.competencias ?? []) essenciaisPor.set(k, [...(essenciaisPor.get(k) ?? []), `${u.id}${u.prioridade === 'opcional' ? ' (opc.)' : ''}`])
  const L: string[] = []
  L.push(`${h(0)} ${c.titulo}`, '', `**Objetivo interpretado:** ${c.objetivoInterpretado}`, '')
  L.push(`${h(1)} Calibração`, '', `**Ponto de partida:** ${c.calibracao.pontoDePartida}`, '', `**Conhecimentos adjacentes:**\n${lista(c.calibracao.conhecimentosAdjacentes)}`, '', `**Evidências utilizadas:**\n${lista(c.calibracao.evidenciasUtilizadas)}`, '')
  L.push('**Hipóteses:**', '')
  if (c.calibracao.hipoteses.length) c.calibracao.hipoteses.forEach((x, i) => L.push(`${i + 1}. **Hipótese:** ${x.hipotese}\n   **Base:** ${x.base}\n   **Consequência:** ${x.consequencia}`))
  else L.push('_(lista vazia)_')
  L.push('', `**Estratégia:** ${c.calibracao.estrategia}`, '')
  L.push(`${h(1)} Mapa de competências`, '', '| ID | Prioridade | Descrição | Evidência de domínio | Unidades que a referenciam¹ | Na entrega final¹ |', '|---|---|---|---|---|---|')
  for (const k of c.competencias) L.push(`| ${k.id} | ${k.prioridade} | ${k.descricao.replace(/\|/g, '\\|')} | ${k.evidenciaDominio.replace(/\|/g, '\\|')} | ${essenciaisPor.get(k.id)?.join(', ') ?? '—'} | ${c.entregaFinal.competencias.includes(k.id) ? 'sim' : 'não'} |`)
  L.push('', '¹ Derivado das referências por ID (cobertura estrutural, não cobertura ensinada).', '')
  L.push(`${h(1)} Fases e unidades`, '')
  c.fases.forEach((f, fi) => {
    L.push(`${h(2)} ${f.id} — ${f.titulo}`, '', `\`${ponteiro(['fases', fi])}\``, '', `**Resultado:** ${f.resultado}`, '')
    f.unidades.forEach((u, ui) => L.push(unidadeEmMarkdown(u, ['fases', fi, 'unidades', ui], Math.min(nivel + 3, 6)), ''))
  })
  L.push(`${h(1)} Entrega final`, '', c.entregaFinal.descricao, '', `**Critérios:**\n${lista(c.entregaFinal.criterios)}`, '', `**Competências:** ${ids(c.entregaFinal.competencias)}`, '')
  L.push(`${h(1)} Decisões em aberto`, '', lista(c.decisoesEmAberto), '')
  L.push(`${h(1)} Lacunas e verificações`, '')
  if (c.lacunasEVerificacoes.length) c.lacunasEVerificacoes.forEach((x, i) => L.push(`${i + 1}. **${x.descricao}**\n   ${x.impacto}`))
  else L.push('_(lista vazia)_')
  return L.join('\n').trim() + '\n'
}

// ---------------------------------------------------------------------------------------------
// Mapeamento para o Lesson Author V1 (exemplo exportado; não muda produção nem os prompts V1)
// ---------------------------------------------------------------------------------------------

export interface MapeamentoLessonAuthor {
  unidade: string
  ponteiro: string
  /** Variáveis do prompt aula-completa V1 que esta unidade alimenta. */
  especificacao_aula: string
  contexto_curricular: string
  /** Campos da unidade usados, para conferir que nenhum foi inventado. */
  origem: Record<string, string>
  observacoes: string[]
}

export function mapearParaLessonAuthor(c: Curriculo, unidadeId: string): MapeamentoLessonAuthor {
  const ordem = unidadesEmOrdem(c)
  const i = ordem.findIndex((x) => x.u.id === unidadeId)
  if (i < 0) throw new Error(`Unidade inexistente: ${unidadeId}`)
  const { u, caminho, fase } = ordem[i]
  if (u.tipo !== 'aula') throw new Error(`${u.id} é ${u.tipo}: só unidades do tipo aula viram especificacao_aula do Lesson Author (workshop e diagnóstico têm fluxo próprio).`)
  const f = c.fases.find((x) => x.id === fase)!
  const porId = new Map(ordem.map((x) => [x.u.id, x.u]))
  const comp = new Map(c.competencias.map((k) => [k.id, k]))
  const especificacao_aula = [
    `Título: ${u.titulo}`,
    `Pergunta central: ${u.perguntaCentral}`,
    `Objetivos de aprendizagem:\n${lista(u.objetivos)}`,
    `Conceitos:\n${lista(u.conceitos)}`,
    `Relações entre os conceitos: ${u.relacoes}`,
    `Limites do escopo: ${u.limitesEscopo}`,
    `Exemplo previsto no currículo: ${u.exemplo}`,
    `Atividade prevista no currículo: ${u.atividade}`,
    `Pergunta diagnóstica: ${u.perguntaDiagnostica}`,
    `Critérios de domínio:\n${lista(u.criteriosDominio)}`
  ].join('\n')
  const anteriores = ordem.slice(0, i).map((x) => `- ${x.u.id} (${x.u.tipo}, ${x.u.prioridade}) — ${x.u.titulo}`)
  const prox = ordem[i + 1]
  const contexto_curricular = [
    `Currículo: ${c.titulo} (proposta experimental do Curriculum Architect; não aprovada pelo estudante).`,
    `Posição: fase ${f.id} — ${f.titulo}; unidade ${u.id}, ${i + 1}ª de ${ordem.length} na ordem recomendada. Tipo: ${u.tipo}; prioridade: ${u.prioridade}.`,
    `Resultado esperado da fase: ${f.resultado}`,
    `Competências desta unidade:\n${(u.competencias ?? []).map((k) => `- ${k} (${comp.get(k)?.prioridade ?? '?'}) — ${comp.get(k)?.descricao ?? '[competência inexistente no mapa]'}`).join('\n') || '_(nenhuma)_'}`,
    `Pré-requisitos (unidades anteriores necessárias):\n${(u.preRequisitos ?? []).map((r) => `- ${r} — ${porId.get(r)?.titulo ?? '[unidade inexistente]'} (${porId.get(r)?.tipo ?? '?'})`).join('\n') || 'nenhum'}`,
    `Pré-requisitos externos:\n${lista(u.preRequisitosExternos)}`,
    `Unidades anteriores na ordem recomendada (estudo e domínio conforme o estado de aprendizagem, não presumidos; workshop e diagnóstico não são aulas dominadas):\n${anteriores.join('\n') || 'nenhuma (esta é a primeira)'}`,
    `Próxima unidade: ${prox ? `${prox.u.id} (${prox.u.tipo}) — ${prox.u.titulo}` : 'nenhuma (esta é a última)'}`
  ].join('\n\n')
  const origem: Record<string, string> = Object.fromEntries(
    ['titulo', 'perguntaCentral', 'objetivos', 'conceitos', 'relacoes', 'limitesEscopo', 'exemplo', 'atividade', 'perguntaDiagnostica', 'criteriosDominio', 'preRequisitos', 'competencias'].map((k) => [k, ponteiro([...caminho, k])])
  )
  return {
    unidade: u.id,
    ponteiro: ponteiro(caminho),
    especificacao_aula,
    contexto_curricular,
    origem,
    observacoes: [
      'Exemplo de mapeamento: o prompt aula-completa V1 continua congelado e a produção não muda.',
      'perfil_estudante, objetivo_formacao, estado_aprendizagem, pedido_estudante e fontes_disponiveis viriam do mesmo fixture; não são derivados do currículo.',
      'O Practice Designer receberia esta especificação e a aula efetivamente gerada.'
    ]
  }
}

export function mapeamentoEmMarkdown(m: MapeamentoLessonAuthor): string {
  return [
    `### Mapeamento experimental para o Lesson Author V1 — ${m.unidade} (\`${m.ponteiro}\`)`,
    '',
    '`especificacao_aula`:',
    '',
    '~~~~text',
    m.especificacao_aula,
    '~~~~',
    '',
    '`contexto_curricular`:',
    '',
    '~~~~text',
    m.contexto_curricular,
    '~~~~',
    '',
    ...m.observacoes.map((o) => `- ${o}`)
  ].join('\n')
}

// ---------------------------------------------------------------------------------------------
// Currículo legado (formato antigo da produção), só como comparação histórica
// ---------------------------------------------------------------------------------------------

/** Equivalência de campos R3 → legado. `null` = ausente no formato legado (não se inventa). */
export const LACUNAS_LEGADO: { r3: string; legado: string | null; nota: string }[] = [
  { r3: 'titulo', legado: null, nota: 'o legado não tem título de formação' },
  { r3: 'objetivoInterpretado', legado: 'pontoDePartida.destino', nota: 'destino operacional; não separa limites do objetivo' },
  { r3: 'calibracao.pontoDePartida', legado: 'pontoDePartida.autonomiaAtual / jaSei', nota: 'jaSei mistura declaração do estudante e texto do roteiro' },
  { r3: 'calibracao.hipoteses', legado: 'suposicoes', nota: 'sem base e consequência separadas' },
  { r3: 'competencias (mapa com IDs e evidência)', legado: null, nota: 'o legado lista "fundamentos" sem IDs, prioridade nem evidência de domínio' },
  { r3: 'fases[].id / unidades[].id', legado: null, nota: 'partes e módulos sem ID; pré-requisitos por número do módulo' },
  { r3: 'fases[].resultado', legado: 'partes[].porque', nota: 'justificativa da parte, não resultado observável' },
  { r3: 'unidades[].tipo', legado: null, nota: 'módulos são todos aulas; workshops numa lista à parte' },
  { r3: 'unidades[].prioridade', legado: 'modulos[].opcional', nota: 'booleano' },
  { r3: 'unidades[].objetivos', legado: null, nota: 'ausente' },
  { r3: 'unidades[].limitesEscopo', legado: null, nota: 'ausente' },
  { r3: 'unidades[].criteriosDominio', legado: 'modulos[].criterioAvanco', nota: 'um texto, não lista' },
  { r3: 'unidades[].competencias', legado: null, nota: 'sem vínculo por ID; coberturaReversa cita números de módulos em texto' },
  { r3: 'unidades[].preRequisitosExternos', legado: null, nota: 'ausente' },
  { r3: 'entregaFinal (descrição, critérios, competências)', legado: 'demonstracaoFinal', nota: 'texto único, sem critérios nem competências' },
  { r3: 'lacunasEVerificacoes', legado: 'aConferir', nota: 'lista de textos, sem impacto separado' }
]

export function legadoEmMarkdown(legado: Record<string, unknown>, nivel = 3): string {
  const h = '#'.repeat(nivel)
  const L: string[] = []
  L.push('Apresentação normalizada SEM campos inventados: cada campo aparece com o nome legado; o que o formato R3 exige e o legado não tem está na tabela de lacunas.', '')
  L.push(`${h} Lacunas de formato (R3 → legado)`, '', '| Campo R3 | Equivalente legado | Nota |', '|---|---|---|')
  for (const x of LACUNAS_LEGADO) L.push(`| ${x.r3} | ${x.legado ?? '**ausente**'} | ${x.nota} |`)
  L.push('')
  for (const [k, v] of Object.entries(legado)) {
    if (k === 'partes') continue
    L.push(`${h} ${k}`, '', jsonParaMarkdown(v, nivel + 1) || '_(vazio)_', '')
  }
  const partes = (legado.partes ?? []) as { titulo: string; porque?: string; modulos: Record<string, unknown>[] }[]
  L.push(`${h} partes (${partes.length})`, '')
  partes.forEach((p, pi) => {
    L.push(`${h}# ${p.titulo}`, '', `\`/partes/${pi}\``, '', p.porque ? `**porque:** ${p.porque}` : '**porque:** _(ausente)_', '')
    p.modulos.forEach((m, mi) => {
      L.push(`${h}## ${String(m.titulo)}`, '', `\`/partes/${pi}/modulos/${mi}\``, '')
      for (const [k, v] of Object.entries(m)) if (k !== 'titulo') L.push(`**${k}:** ${Array.isArray(v) ? (v.length ? '\n' + v.map((x) => `- ${String(x)}`).join('\n') : '_(lista vazia)_') : String(v)}`, '')
    })
  })
  return L.join('\n').trim() + '\n'
}
