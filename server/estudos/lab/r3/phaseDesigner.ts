import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { blocosDelimitados, escaparDados, lerFrontmatterV1, validarTemplateV1 } from '../prompts'
import { serializarVariavel } from './montar'
import { DIR_R3 } from './pacote'

/**
 * Piloto do Phase Designer (planejamento hierárquico): UMA fase delimitada, a partir de uma fixture
 * preparada (mapa provisório + contrato da fase + variáveis do estudo de referência). Não há Planner,
 * compositor nem integração ao currículo real. A validação é DETERMINÍSTICA e estrutural: confere
 * contrato, referências, fronteiras e consistência entre cobertura declarada e vínculos das unidades;
 * não mede qualidade pedagógica.
 */
export const DIR_PACOTE_PHASE_DESIGNER = path.join(DIR_R3, 'pacote-phase-designer-piloto')
export const PROMPT_PILOTO = path.join(DIR_PACOTE_PHASE_DESIGNER, 'prompts/phase-designer.v1-piloto.md')
export const SCHEMA_PILOTO = path.join(DIR_PACOTE_PHASE_DESIGNER, 'contratos/phase-designer.rascunho.schema.json')

const sha = (b: string | Buffer): string => crypto.createHash('sha256').update(b).digest('hex')

export interface ConhecimentoContrato {
  id: string
  nome: string
  tratamento: 'aprofundar' | 'aplicar' | 'apresentar'
  prioridade: 'essencial' | 'opcional'
  [k: string]: unknown
}
export interface ContratoFase {
  id: string
  recebe: ConhecimentoContrato[]
  entrega: ConhecimentoContrato[]
  reservadoParaDepois: { conhecimento: string; fase: string; motivo: string }[]
  competencias: { id: string }[]
  [k: string]: unknown
}
export interface MapaProvisorio {
  competencias: { id: string }[]
  inventario: { id: string; nome: string; fase: string; tratamento: string }[]
  [k: string]: unknown
}
export interface UnidadeFase {
  id: string
  titulo: string
  tipo: 'aula' | 'workshop' | 'diagnostico'
  prioridade: 'essencial' | 'opcional'
  conceitos: string[]
  objetivos: string[]
  criteriosDominio: string[]
  competencias: string[]
  preRequisitos: string[]
  conhecimentos: { ensina: string[]; retoma: string[]; apresenta: string[] }
  requisitosDeOutrasFases: string[]
  [k: string]: unknown
}
export interface SaidaFase {
  faseId: string
  unidades: UnidadeFase[]
  coberturaDaFase: { conhecimento: string; unidades: string[]; tratamento: string; observacao: string }[]
  propostasDeRevisaoDoMapa: { tipo: string; conhecimentos: string[]; descricao: string; justificativa: string }[]
  pendencias: string[]
}

/** Schema enviado ao motor: o do pacote sem `$comment` (mesma regra de todos os contratos v2). */
export function schemaParaMotor(texto = fs.readFileSync(SCHEMA_PILOTO, 'utf8')): Record<string, unknown> {
  const s = JSON.parse(texto) as Record<string, unknown>
  delete s.$comment
  return s
}

/** Monta o prompt com as regras do laboratório (corpo sem frontmatter, JSON canônico, dados escapados). */
export function montarPiloto(dirEntrada: string): { prompt: string; variaveis: Record<string, unknown>; template: { sha256: string; versao: string; blocos: string[] }; escapes: number } {
  const tpl = fs.readFileSync(PROMPT_PILOTO, 'utf8')
  const { meta, variaveis: decl, corpo } = lerFrontmatterV1(tpl)
  const erros = validarTemplateV1(meta, decl, corpo)
  if (erros.length) throw new Error(`template: ${erros.join('; ')}`)
  const blocos = blocosDelimitados(corpo).map((b) => b.nome)
  const ler = (f: string): unknown => JSON.parse(fs.readFileSync(path.join(dirEntrada, f), 'utf8'))
  const variaveis: Record<string, unknown> = { ...(ler('variaveis-base.json') as Record<string, unknown>), mapa_global: ler('mapa-provisorio.json'), contrato_fase: ler('contrato-fase-hcl.json') }
  const esperadas = Object.keys(decl)
  const faltam = esperadas.filter((v) => !(v in variaveis))
  const sobram = Object.keys(variaveis).filter((v) => !esperadas.includes(v))
  if (faltam.length || sobram.length) throw new Error(`variáveis: faltam ${faltam.join(', ') || '—'}; sobram ${sobram.join(', ') || '—'}`)
  let escapes = 0
  const prompt =
    corpo
      .replace(/\{\{(\w+)\}\}/g, (_, nome: string) => {
        const s = serializarVariavel(variaveis[nome])
        if (!s.trim()) throw new Error(`variável vazia: ${nome}`)
        const r = escaparDados(s, blocos)
        escapes += r.trocas
        return r.texto
      })
      .trim() + '\n'
  return { prompt, variaveis, template: { sha256: sha(tpl), versao: String(meta.version), blocos }, escapes }
}

export interface ValidacaoFase {
  json: { valido: boolean; erro: string | null }
  schema: string[]
  erros: string[]
  avisos: string[]
  mapeamento: { conhecimento: string; nome: string; tratamentoEsperado: string; prioridade: string; ensinadoEm: string[]; retomadoEm: string[]; apresentadoEm: string[]; coberturaDeclarada: { tratamento: string; unidades: string[] } | null }[]
  metricas: Record<string, unknown>
  limites: string[]
}

type NoSchema = { type?: string; enum?: unknown[]; required?: string[]; additionalProperties?: boolean; properties?: Record<string, NoSchema>; items?: NoSchema }

/** Validador do subconjunto usado pelos contratos (type, enum, required, additionalProperties, properties, items), recursivo. */
export function validarSchema(v: unknown, s: NoSchema, onde = '$'): string[] {
  const tipo = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v
  if (s.type && s.type !== tipo && !(s.type === 'integer' && Number.isInteger(v))) return [`${onde}: esperado ${s.type}, veio ${tipo}`]
  const erros: string[] = []
  if (s.enum && !s.enum.includes(v)) erros.push(`${onde}: valor fora do enum (${JSON.stringify(v)})`)
  if (tipo === 'object') {
    const o = v as Record<string, unknown>
    for (const k of s.required ?? []) if (!(k in o)) erros.push(`${onde}: falta ${k}`)
    if (s.additionalProperties === false) for (const k of Object.keys(o)) if (!s.properties?.[k]) erros.push(`${onde}: campo não permitido ${k}`)
    for (const [k, ps] of Object.entries(s.properties ?? {})) if (k in o) erros.push(...validarSchema(o[k], ps, `${onde}.${k}`))
  }
  if (tipo === 'array' && s.items) (v as unknown[]).forEach((x, i) => erros.push(...validarSchema(x, s.items!, `${onde}[${i}]`)))
  return erros
}

const contar = (xs: string[]): Map<string, number> => xs.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<string, number>())

/** Validação determinística de uma saída de fase contra o contrato e o mapa (nenhuma IA). */
export function validarFase(bruta: string, contrato: ContratoFase, mapa: MapaProvisorio, schema = schemaParaMotor()): ValidacaoFase {
  const erros: string[] = []
  const avisos: string[] = []
  const limites = [
    'Validação estrutural: confere vínculos declarados, não se o conteúdo descrito ensina de fato o mecanismo.',
    'Atomicidade de conceitos, densidade, profundidade potencial e adequação das atividades exigem leitura humana.',
    'Um conhecimento "ensinado" significa que uma aula declarou a responsabilidade; não que a especificação seja suficiente.',
    'A detecção de menção a conhecimentos reservados em texto livre é heurística (palavras-chave), não semântica.'
  ]
  let s: SaidaFase
  try {
    s = JSON.parse(bruta) as SaidaFase
  } catch (e) {
    return { json: { valido: false, erro: (e as Error).message }, schema: [], erros: ['JSON inválido'], avisos, mapeamento: [], metricas: {}, limites }
  }
  const errSchema = validarSchema(s, schema as NoSchema)
  if (errSchema.length) erros.push(...errSchema.map((x) => `schema: ${x}`))
  if (errSchema.length) return { json: { valido: true, erro: null }, schema: errSchema, erros, avisos, mapeamento: [], metricas: {}, limites }

  const daFase = new Map(contrato.entrega.map((k) => [k.id, k]))
  const recebidos = new Set(contrato.recebe.map((k) => k.id))
  const reservados = new Map(contrato.reservadoParaDepois.map((r) => [r.conhecimento, r.fase]))
  const todosK = new Set(mapa.inventario.map((k) => k.id))
  const comps = new Set(mapa.competencias.map((c) => c.id))
  const us = Array.isArray(s.unidades) ? s.unidades : []

  if (s.faseId !== contrato.id) erros.push(`faseId "${s.faseId}" difere do contrato "${contrato.id}"`)
  // IDs únicos e ordem
  const ids = us.map((u) => u.id)
  for (const [id, n] of contar(ids)) if (n > 1) erros.push(`ID de unidade repetido: ${id}`)
  const pos = new Map(ids.map((id, i) => [id, i]))
  for (const [i, u] of us.entries()) {
    const pre = u.preRequisitos ?? []
    for (const p of pre) {
      if (!pos.has(p)) erros.push(`${u.id}: pré-requisito ${p} não é unidade desta fase`)
      else if (pos.get(p)! >= i) erros.push(`${u.id}: pré-requisito ${p} não é anterior`)
    }
    for (const [p, n] of contar(pre)) if (n > 1) avisos.push(`${u.id}: pré-requisito repetido ${p}`)
    for (const c of u.competencias ?? []) if (!comps.has(c)) erros.push(`${u.id}: competência inexistente ${c}`)
    const k = u.conhecimentos ?? { ensina: [], retoma: [], apresenta: [] }
    for (const id of [...k.ensina, ...k.retoma, ...k.apresenta, ...(u.requisitosDeOutrasFases ?? [])]) if (!todosK.has(id)) erros.push(`${u.id}: conhecimento inexistente ${id}`)
    // fronteiras
    for (const id of k.ensina) {
      if (reservados.has(id)) erros.push(`${u.id}: ensina ${id}, reservado à fase ${reservados.get(id)}`)
      else if (recebidos.has(id)) erros.push(`${u.id}: ensina ${id}, recebido de fase anterior (deveria ser retoma/requisito)`)
      else if (!daFase.has(id) && todosK.has(id)) erros.push(`${u.id}: ensina ${id}, que não pertence a esta fase`)
    }
    for (const id of k.retoma) if (reservados.has(id)) erros.push(`${u.id}: retoma ${id}, reservado a fase posterior (ainda não ensinado)`)
    for (const id of u.requisitosDeOutrasFases ?? []) {
      if (daFase.has(id)) erros.push(`${u.id}: requisito de outra fase ${id} pertence a esta fase`)
      else if (reservados.has(id)) erros.push(`${u.id}: requisito ${id} só será ensinado depois (fase ${reservados.get(id)})`)
      else if (!recebidos.has(id)) avisos.push(`${u.id}: requisito ${id} não consta como recebido no contrato`)
    }
    for (const id of k.retoma) if (recebidos.has(id) && !(u.requisitosDeOutrasFases ?? []).includes(id)) avisos.push(`${u.id}: retoma ${id} (de fase anterior) sem declará-lo em requisitosDeOutrasFases`)
    // retoma de conhecimento da fase: precisa ter sido ensinado antes
    for (const id of k.retoma) {
      if (!daFase.has(id)) continue
      const antes = us.slice(0, i).some((x) => x.conhecimentos?.ensina.includes(id))
      if (!antes) avisos.push(`${u.id}: retoma ${id} sem unidade anterior que o ensine`)
    }
    if (u.tipo !== 'aula' && k.ensina.length) {
      const essenciais = k.ensina.filter((id) => daFase.get(id)?.prioridade === 'essencial')
      const soAqui = essenciais.filter((id) => !us.some((x) => x !== u && x.tipo === 'aula' && x.conhecimentos?.ensina.includes(id)))
      if (soAqui.length) erros.push(`${u.id} (${u.tipo}): primeiro e único ensino de conhecimento essencial ${soAqui.join(', ')}`)
      else avisos.push(`${u.id} (${u.tipo}): declara ensina ${k.ensina.join(', ')} (também ensinados em aulas)`)
    }
    if (u.tipo === 'aula' && !k.ensina.length) avisos.push(`${u.id}: aula sem conhecimento ensinado declarado`)
    for (const [id, n] of contar([...k.ensina, ...k.retoma, ...k.apresenta])) if (n > 1) avisos.push(`${u.id}: ${id} em mais de uma categoria (ensina/retoma/apresenta)`)
  }
  // cobertura declarada × vínculos
  const cob = Array.isArray(s.coberturaDaFase) ? s.coberturaDaFase : []
  for (const [id, n] of contar(cob.map((c) => c.conhecimento))) if (n > 1) erros.push(`cobertura: ${id} aparece ${n} vezes (esperado: exatamente uma)`)
  for (const c of cob) if (!daFase.has(c.conhecimento)) erros.push(`cobertura: ${c.conhecimento} não pertence a esta fase`)
  const mapeamento: ValidacaoFase['mapeamento'] = []
  for (const k of contrato.entrega) {
    const ensinadoEm = us.filter((u) => u.conhecimentos?.ensina.includes(k.id)).map((u) => u.id)
    const aulasEnsino = us.filter((u) => u.tipo === 'aula' && u.conhecimentos?.ensina.includes(k.id)).map((u) => u.id)
    const retomadoEm = us.filter((u) => u.conhecimentos?.retoma.includes(k.id)).map((u) => u.id)
    const apresentadoEm = us.filter((u) => u.conhecimentos?.apresenta.includes(k.id)).map((u) => u.id)
    const c = cob.find((x) => x.conhecimento === k.id) ?? null
    mapeamento.push({ conhecimento: k.id, nome: k.nome, tratamentoEsperado: k.tratamento, prioridade: k.prioridade, ensinadoEm, retomadoEm, apresentadoEm, coberturaDeclarada: c ? { tratamento: c.tratamento, unidades: c.unidades } : null })
    if (!c) {
      erros.push(`cobertura: falta ${k.id} (${k.nome})`)
      continue
    }
    for (const uid of c.unidades) if (!pos.has(uid)) erros.push(`cobertura ${k.id}: unidade inexistente ${uid}`)
    const vinculadas = new Set([...ensinadoEm, ...retomadoEm, ...apresentadoEm])
    const semVinculo = c.unidades.filter((uid) => pos.has(uid) && !vinculadas.has(uid))
    if (semVinculo.length) avisos.push(`cobertura ${k.id}: unidades ${semVinculo.join(', ')} declaradas sem vínculo ${k.id} na própria unidade`)
    const naoDeclaradas = [...vinculadas].filter((uid) => !c.unidades.includes(uid))
    if (naoDeclaradas.length) avisos.push(`cobertura ${k.id}: vínculos em ${naoDeclaradas.join(', ')} não listados na cobertura`)
    // tratamento declarado × vínculos
    if (c.tratamento === 'aprofundado' && !ensinadoEm.length) erros.push(`cobertura ${k.id}: declarado aprofundado, mas nenhuma unidade o ensina`)
    if (c.tratamento === 'aprofundado' && ensinadoEm.length && !aulasEnsino.length) erros.push(`cobertura ${k.id}: aprofundado só em ${ensinadoEm.join(', ')} (não aula)`)
    if ((c.tratamento === 'apresentado' || c.tratamento === 'retomado') && ensinadoEm.length) avisos.push(`cobertura ${k.id}: declarado ${c.tratamento}, mas ${ensinadoEm.join(', ')} declara ensiná-lo`)
    if (c.tratamento === 'nao-coberto') (k.prioridade === 'essencial' ? erros : avisos).push(`cobertura ${k.id}: não coberto (${k.prioridade}) — ${c.observacao || 'sem justificativa'}`)
    // tratamento esperado (contrato) × obtido
    if (k.tratamento === 'aprofundar' && !aulasEnsino.length && c.tratamento !== 'nao-coberto') (k.prioridade === 'essencial' ? erros : avisos).push(`${k.id} (${k.nome}): esperado aprofundar, mas nenhuma aula o ensina`)
    if (k.tratamento === 'aplicar' && !ensinadoEm.length && !retomadoEm.length) erros.push(`${k.id} (${k.nome}): esperado aplicar, sem unidade que o exercite`)
    if (k.tratamento === 'aplicar' && c.tratamento === 'apresentado') erros.push(`${k.id}: esperado aplicar, declarado só apresentado`)
  }
  // métricas de forma (sinal, não critério)
  const aulas = us.filter((u) => u.tipo === 'aula')
  const forma = contar(aulas.map((u) => `${u.conceitos.length}/${u.objetivos.length}/${u.criteriosDominio.length}`))
  const enumerados = (x: string): number => x.split(/,|;| e | ou | versus /).length
  const conc = aulas.flatMap((u) => u.conceitos)
  const media = (xs: number[]): number => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : 0)
  const metricas = {
    unidades: us.length,
    porTipo: Object.fromEntries(contar(us.map((u) => u.tipo))),
    opcionais: us.filter((u) => u.prioridade === 'opcional').map((u) => u.id),
    formasDistintasNasAulas: forma.size,
    formasMaisComuns: [...forma.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5),
    conceitosPorAula: { min: Math.min(...aulas.map((u) => u.conceitos.length)), max: Math.max(...aulas.map((u) => u.conceitos.length)), media: media(aulas.map((u) => u.conceitos.length)) },
    caracteresPorConceito: media(conc.map((x) => x.length)),
    itensEnumeradosPorConceito: media(conc.map(enumerados)),
    itensEnumeradosPorAula: media(aulas.map((u) => u.conceitos.reduce((n, x) => n + enumerados(x), 0))),
    conhecimentosEnsinadosPorAula: media(aulas.map((u) => u.conhecimentos.ensina.length)),
    aulasPorConhecimento: media(contrato.entrega.map((k) => aulas.filter((u) => u.conhecimentos.ensina.includes(k.id)).length)),
    titulosCompostos: aulas.filter((u) => /,| e /.test(u.titulo)).length,
    posicaoDosWorkshops: us.map((u, i) => (u.tipo === 'workshop' ? `${u.id}@${i + 1}` : null)).filter(Boolean),
    propostasDeRevisaoDoMapa: (s.propostasDeRevisaoDoMapa ?? []).length,
    pendencias: (s.pendencias ?? []).length
  }
  return { json: { valido: true, erro: null }, schema: errSchema, erros, avisos, mapeamento, metricas, limites }
}

/** Markdown de leitura da fase gerada (sem reinterpretar o conteúdo). */
export function faseEmMarkdown(s: SaidaFase, contrato: ContratoFase, v: ValidacaoFase): string {
  const nome = new Map([...contrato.entrega, ...contrato.recebe].map((k) => [k.id, k.nome]))
  const reservadoNome = new Map(contrato.reservadoParaDepois.map((r) => [r.conhecimento, `reservado a ${r.fase}`]))
  const rotulo = (id: string): string => `${id}${nome.has(id) ? ` (${nome.get(id)})` : reservadoNome.has(id) ? ` (${reservadoNome.get(id)})` : ''}`
  const li = (xs: string[]): string => (xs.length ? xs.map((x) => `- ${x}`).join('\n') : '- —')
  const L: string[] = [`# Fase ${s.faseId} · ${String(contrato.titulo ?? '')}`, '', `_Resultado:_ ${String(contrato.resultado ?? '')}`, '', `Unidades: ${s.unidades.length} · ${Object.entries(v.metricas.porTipo as Record<string, number>).map(([k, n]) => `${n} ${k}`).join(', ')}`, '']
  for (const u of s.unidades) {
    L.push(`## ${u.id} · ${u.titulo}`, '', `Tipo: **${u.tipo}** · prioridade: ${u.prioridade} · competências: ${u.competencias.join(', ')} · pré-requisitos: ${u.preRequisitos.join(', ') || '—'}`, '')
    L.push(`**Conhecimentos** — ensina: ${u.conhecimentos.ensina.map(rotulo).join('; ') || '—'} · retoma: ${u.conhecimentos.retoma.map(rotulo).join('; ') || '—'} · apresenta: ${u.conhecimentos.apresenta.map(rotulo).join('; ') || '—'}`, '')
    if (u.requisitosDeOutrasFases.length) L.push(`**Requisitos de outras fases:** ${u.requisitosDeOutrasFases.map(rotulo).join('; ')}`, '')
    L.push(`**Pergunta central:** ${String(u.perguntaCentral)}`, '', '**Objetivos**', li(u.objetivos), '', '**Conceitos**', li(u.conceitos), '')
    for (const [k, r] of [['relacoes', 'Relações'], ['limitesEscopo', 'Limites de escopo'], ['exemplo', 'Exemplo'], ['atividade', 'Atividade'], ['perguntaDiagnostica', 'Pergunta diagnóstica']] as const) L.push(`**${r}:** ${String(u[k])}`, '')
    L.push('**Critérios de domínio**', li(u.criteriosDominio), '')
    if ((u.preRequisitosExternos as string[])?.length) L.push('**Pré-requisitos externos**', li(u.preRequisitosExternos as string[]), '')
  }
  L.push('## Cobertura declarada da fase', '', '| Conhecimento | Tratamento | Unidades | Observação |', '|---|---|---|---|')
  for (const c of s.coberturaDaFase) L.push(`| ${rotulo(c.conhecimento)} | ${c.tratamento} | ${c.unidades.join(', ')} | ${c.observacao.replace(/\|/g, '/')} |`)
  L.push('', '## Propostas de revisão do mapa', '')
  L.push(s.propostasDeRevisaoDoMapa.length ? s.propostasDeRevisaoDoMapa.map((p) => `- **${p.tipo}** (${p.conhecimentos.join(', ') || 'novo'}): ${p.descricao} _Justificativa:_ ${p.justificativa}`).join('\n') : '- nenhuma')
  L.push('', '## Pendências', '', li(s.pendencias), '')
  return L.join('\n')
}
