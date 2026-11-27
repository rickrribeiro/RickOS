import fs from 'fs'
import path from 'path'

/**
 * Cenários de avaliação do laboratório (fixtures em ./cenarios/*.json). Cada cenário separa o que o
 * estudante sabe hoje, o que sabe de ADJACENTE e o objetivo final, e fixa um MÓDULO DE REFERÊNCIA
 * (independente do currículo que o motor produzir) para comparar aulas sem a variável "roadmap".
 */
export const DIR_LAB = __dirname
export const DIR_CENARIOS = path.join(DIR_LAB, 'cenarios')

export type Dominio = 'engenharia' | 'idioma'
export type Operacao = 'curriculo' | 'aula' | 'tutor' | 'pratica'
export const OPERACOES: Operacao[] = ['curriculo', 'aula', 'tutor', 'pratica']

export interface ModuloCurriculo {
  titulo: string
  perguntaCentral?: string
  conceitos?: string[]
  relacoes?: string
  exemplo?: string
  atividade?: string
  criterioAvanco?: string
  prerequisitos?: string[]
  [k: string]: unknown
}

export interface Curriculo {
  partes: { titulo: string; porque?: string; modulos: ModuloCurriculo[] }[]
  workshops?: { titulo: string }[]
  [k: string]: unknown
}

export interface Cenario {
  id: string
  versao: number
  dominio: Dominio
  titulo: string
  descricao: string
  /** Campos do tópico como o app grava (o fluxo de produção é montado a partir daqui). */
  topico: { name: string; goal: string; kind: 'general' | 'language'; targetLanguage?: string; explanationLanguage?: string; startMode?: 'comecando' | 'retomar' | 'base'; startText?: string }
  estudante: {
    conhecimentoAtual: string[]
    conhecimentosAdjacentes: string[]
    objetivoFinal: string
    restricoesDeclaradas: string[]
    preferenciasDeclaradas: string[]
    contexto: string | null
  }
  /** O texto que o estudante digitaria no pedido do roteiro. */
  pedido: string
  curriculoReferencia: { arquivo?: string; inline?: Curriculo; origem: string }
  moduloReferencia: { parte: number; modulo: number }
  turnoTutor: { origem: string; historico: { papel: 'estudante' | 'tutor'; texto: string }[]; mensagem: string }
  referenciasDeQualidade: { nota: string; curriculo: string[]; modulo: string[] }
}

export interface CenarioCarregado extends Cenario {
  curriculo: Curriculo
}

export function listarCenarios(): string[] {
  return fs
    .readdirSync(DIR_CENARIOS)
    .filter((f) => f.endsWith('.json') && !f.includes('.curriculo-') && !f.includes('.contexto-'))
    .map((f) => f.replace(/\.json$/, ''))
    .sort()
}

export function carregarCenario(id: string): CenarioCarregado {
  const arq = path.join(DIR_CENARIOS, `${id}.json`)
  if (!/^[a-z0-9-]+$/.test(id) || !fs.existsSync(arq)) throw new Error(`Cenário desconhecido: ${id}. Disponíveis: ${listarCenarios().join(', ')}`)
  const c = JSON.parse(fs.readFileSync(arq, 'utf8')) as Cenario
  const curriculo = c.curriculoReferencia.inline ?? (JSON.parse(fs.readFileSync(path.join(DIR_CENARIOS, c.curriculoReferencia.arquivo ?? ''), 'utf8')) as Curriculo)
  const erros = validarCenario({ ...c, curriculo })
  if (erros.length) throw new Error(`Cenário ${id} inválido:\n- ${erros.join('\n- ')}`)
  return { ...c, curriculo }
}

const texto = (s: unknown): boolean => typeof s === 'string' && s.trim().length > 0
const lista = (l: unknown): l is string[] => Array.isArray(l) && l.every((x) => typeof x === 'string')

/** Erros de estrutura (vazio = válido). */
export function validarCenario(c: CenarioCarregado): string[] {
  const e: string[] = []
  if (!/^[a-z0-9-]+$/.test(c.id ?? '')) e.push('id inválido')
  if (c.dominio !== 'engenharia' && c.dominio !== 'idioma') e.push('dominio deve ser engenharia ou idioma')
  if (c.dominio === 'idioma' && c.topico?.kind !== 'language') e.push('cenário de idioma precisa de topico.kind = language')
  if (!texto(c.topico?.name) || !texto(c.topico?.goal)) e.push('topico.name e topico.goal são obrigatórios')
  const s = c.estudante
  if (!s) e.push('estudante ausente')
  else {
    if (!lista(s.conhecimentoAtual) || !s.conhecimentoAtual.length) e.push('estudante.conhecimentoAtual vazio')
    if (!lista(s.conhecimentosAdjacentes) || !s.conhecimentosAdjacentes.length) e.push('estudante.conhecimentosAdjacentes vazio')
    if (!texto(s.objetivoFinal)) e.push('estudante.objetivoFinal vazio')
    if (lista(s.conhecimentoAtual) && s.conhecimentoAtual.some((k) => k.trim() === s.objetivoFinal?.trim())) e.push('objetivo final igual a um conhecimento atual')
    if (!lista(s.restricoesDeclaradas) || !lista(s.preferenciasDeclaradas)) e.push('restricoesDeclaradas/preferenciasDeclaradas devem ser listas (vazias se nada foi declarado)')
  }
  if (!texto(c.pedido)) e.push('pedido vazio')
  if (!texto(c.curriculoReferencia?.origem)) e.push('curriculoReferencia.origem obrigatória')
  if (!Array.isArray(c.curriculo?.partes) || !c.curriculo.partes.length) e.push('currículo de referência sem partes')
  else {
    const m = c.curriculo.partes[c.moduloReferencia?.parte]?.modulos?.[c.moduloReferencia?.modulo]
    if (!m || !texto(m.titulo)) e.push('moduloReferencia não aponta para um módulo do currículo')
    else if (!lista(m.conceitos) || !m.conceitos.length) e.push('módulo de referência sem conceitos')
  }
  const h = c.turnoTutor?.historico
  if (!Array.isArray(h) || !h.length || h[h.length - 1].papel !== 'tutor') e.push('turnoTutor.historico deve terminar num turno do tutor')
  if (!texto(c.turnoTutor?.mensagem)) e.push('turnoTutor.mensagem vazia')
  if (!texto(c.referenciasDeQualidade?.nota)) e.push('referenciasDeQualidade.nota obrigatória')
  return e
}

/** Módulos em ordem (partes na ordem do currículo), com a posição global. */
export function modulosEmOrdem(c: CenarioCarregado): { parte: string; parteIdx: number; modulo: ModuloCurriculo; idx: number }[] {
  const out: { parte: string; parteIdx: number; modulo: ModuloCurriculo; idx: number }[] = []
  c.curriculo.partes.forEach((p, pi) => p.modulos.forEach((m) => out.push({ parte: p.titulo, parteIdx: pi, modulo: m, idx: out.length })))
  return out
}

export function moduloDeReferencia(c: CenarioCarregado): { parte: string; modulo: ModuloCurriculo; idx: number; total: number } {
  const todos = modulosEmOrdem(c)
  const alvo = c.curriculo.partes[c.moduloReferencia.parte].modulos[c.moduloReferencia.modulo]
  const i = todos.findIndex((x) => x.modulo === alvo)
  return { parte: todos[i].parte, modulo: alvo, idx: i, total: todos.length }
}

const itens = (l: string[], vazio: string): string => (l.length ? l.map((x) => `- ${x}`).join('\n') : vazio)

/** Dados DECLARADOS pelo estudante, rotulados (vão dentro de <dados_do_estudante>). */
export function blocoEstudante(c: CenarioCarregado): string {
  const s = c.estudante
  return [
    `Pedido do estudante (texto original):\n"""\n${c.pedido.trim()}\n"""`,
    `Conhecimento atual no assunto (declarado):\n${itens(s.conhecimentoAtual, '(não declarado)')}`,
    `Conhecimentos adjacentes (declarados):\n${itens(s.conhecimentosAdjacentes, '(não declarados)')}`,
    `Objetivo final (declarado): ${s.objetivoFinal}`,
    `Restrições declaradas:\n${itens(s.restricoesDeclaradas, '(nenhuma declarada)')}`,
    `Preferências declaradas:\n${itens(s.preferenciasDeclaradas, '(nenhuma declarada)')}`,
    s.contexto ? `Contexto declarado:\n${s.contexto}` : '',
    `Idioma das explicações: ${c.topico.explanationLanguage || 'pt-BR'}${c.topico.kind === 'language' ? `. Idioma-alvo: ${c.topico.targetLanguage ?? 'não informado'}` : ''}`
  ]
    .filter(Boolean)
    .join('\n\n')
}

export function blocoModulo(c: CenarioCarregado): string {
  const { modulo: m } = moduloDeReferencia(c)
  return [
    `Título: ${m.titulo}`,
    m.perguntaCentral ? `Pergunta central: ${m.perguntaCentral}` : '',
    m.conceitos?.length ? `Conceitos do módulo:\n${m.conceitos.map((x) => `- ${x}`).join('\n')}` : '',
    m.relacoes ? `Relações entre os conceitos: ${m.relacoes}` : '',
    m.exemplo ? `Exemplo sugerido pelo currículo: ${m.exemplo}` : '',
    m.atividade ? `Atividade sugerida pelo currículo: ${m.atividade}` : '',
    m.criterioAvanco ? `Critério para avançar: ${m.criterioAvanco}` : ''
  ]
    .filter(Boolean)
    .join('\n')
}

/** Onde o módulo está e o que veio antes (o estudante já passou pelos anteriores). */
export function blocoPosicao(c: CenarioCarregado): string {
  const todos = modulosEmOrdem(c)
  const ref = moduloDeReferencia(c)
  const antes = todos.slice(0, ref.idx)
  const prox = todos[ref.idx + 1]
  return [
    `Parte: ${ref.parte}`,
    `Módulo ${ref.idx + 1} de ${ref.total} do currículo de referência.`,
    antes.length
      ? `Módulos anteriores (já estudados):\n${antes.map((x) => `- ${x.modulo.titulo}${x.modulo.conceitos?.length ? ` — ${x.modulo.conceitos.join('; ')}` : ''}`).join('\n')}`
      : 'Módulos anteriores: nenhum (este é o primeiro).',
    prox ? `Próximo módulo: ${prox.modulo.titulo}` : 'Próximo módulo: nenhum (este é o último).'
  ].join('\n')
}

export function blocoHistorico(c: CenarioCarregado): string {
  return c.turnoTutor.historico.map((t) => `${t.papel === 'tutor' ? 'PROFESSOR' : 'ESTUDANTE'}:\n${t.texto.trim()}`).join('\n\n')
}
