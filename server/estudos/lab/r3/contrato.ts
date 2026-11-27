import { lerDoPacote } from './pacote'

/**
 * Contratos JSON da R3 (curriculum-architect.v1 e curriculum-reviewer.v1), lidos do pacote externo
 * sem alteração, e as validações DETERMINÍSTICAS: estrutural (schema) e semântica (IDs,
 * referências, grafo de dependências, cobertura estrutural; no revisor, JSON Pointer, trechos
 * literais e coerência do veredito). Nada disso mede qualidade pedagógica: cobertura estrutural não
 * é cobertura ensinada, e um ponteiro inválido do revisor pode ser erro de localização, não
 * ausência do problema.
 */
export type OperacaoR3 = 'curriculum-architect' | 'curriculum-reviewer'
export const OPERACOES_R3: OperacaoR3[] = ['curriculum-architect', 'curriculum-reviewer']

export const ARQUIVO_SCHEMA: Record<OperacaoR3, string> = {
  'curriculum-architect': 'contratos/curriculum-architect.v1.schema.json',
  'curriculum-reviewer': 'contratos/curriculum-reviewer.v1.schema.json'
}

export interface SchemaJson {
  type?: string
  enum?: string[]
  description?: string
  required?: string[]
  additionalProperties?: boolean
  properties?: Record<string, SchemaJson>
  items?: SchemaJson
}

export function carregarSchema(op: OperacaoR3): { schema: SchemaJson; texto: string; sha256: string; arquivo: string } {
  const { texto, sha256 } = lerDoPacote(ARQUIVO_SCHEMA[op])
  return { schema: JSON.parse(texto) as SchemaJson, texto, sha256, arquivo: ARQUIVO_SCHEMA[op] }
}

/** Ponteiro RFC 6901 de um caminho de chaves. */
export const ponteiro = (partes: (string | number)[]): string => partes.map((p) => '/' + String(p).replace(/~/g, '~0').replace(/\//g, '~1')).join('')

/** Validação estrutural no subconjunto usado pelos contratos: type, enum, required, additionalProperties, properties, items. */
export function validarEstrutura(v: unknown, s: SchemaJson, onde: (string | number)[] = []): string[] {
  const p = ponteiro(onde) || '(raiz)'
  const tipo = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v
  if (s.type && s.type !== tipo && !(s.type === 'integer' && Number.isInteger(v)) && !(s.type === 'number' && tipo === 'number')) return [`${p}: esperado ${s.type}, veio ${tipo}`]
  const erros: string[] = []
  if (s.enum && !s.enum.includes(v as string)) erros.push(`${p}: valor fora do enum (${JSON.stringify(v)}; permitido: ${s.enum.join(', ')})`)
  if (tipo === 'object') {
    const o = v as Record<string, unknown>
    for (const k of s.required ?? []) if (!(k in o)) erros.push(`${p}: falta ${k}`)
    if (s.additionalProperties === false) for (const k of Object.keys(o)) if (!s.properties?.[k]) erros.push(`${p}: campo não permitido ${k}`)
    for (const [k, ps] of Object.entries(s.properties ?? {})) if (k in o) erros.push(...validarEstrutura(o[k], ps, [...onde, k]))
  }
  if (tipo === 'array' && s.items) (v as unknown[]).forEach((x, i) => erros.push(...validarEstrutura(x, s.items!, [...onde, i])))
  return erros
}

// ---------------------------------------------------------------------------------------------
// Arquiteto
// ---------------------------------------------------------------------------------------------

export interface Unidade {
  id: string
  titulo: string
  tipo: 'aula' | 'workshop' | 'diagnostico'
  prioridade: 'essencial' | 'opcional'
  perguntaCentral: string
  objetivos: string[]
  conceitos: string[]
  relacoes: string
  limitesEscopo: string
  exemplo: string
  atividade: string
  perguntaDiagnostica: string
  criteriosDominio: string[]
  competencias: string[]
  preRequisitos: string[]
  preRequisitosExternos: string[]
}

export interface Curriculo {
  titulo: string
  objetivoInterpretado: string
  calibracao: { pontoDePartida: string; conhecimentosAdjacentes: string[]; evidenciasUtilizadas: string[]; hipoteses: { hipotese: string; base: string; consequencia: string }[]; estrategia: string }
  competencias: { id: string; descricao: string; prioridade: 'essencial' | 'opcional'; evidenciaDominio: string }[]
  fases: { id: string; titulo: string; resultado: string; unidades: Unidade[] }[]
  entregaFinal: { descricao: string; criterios: string[]; competencias: string[] }
  decisoesEmAberto: string[]
  lacunasEVerificacoes: { descricao: string; impacto: string }[]
}

export interface Problema {
  nivel: 'erro' | 'aviso'
  regra: string
  caminho: string
  mensagem: string
}

export interface ValidacaoSemantica {
  ok: boolean
  erros: number
  avisos: number
  problemas: Problema[]
  /** Contagens descritivas. NÃO são indicadores de qualidade (o tamanho do roteiro não mede cobertura). */
  contagens: Record<string, number>
}

const vazio = (s: unknown): boolean => typeof s !== 'string' || !s.trim()

/** Unidades na ordem recomendada (fases e unidades na ordem do JSON), com o caminho de cada uma. */
export function unidadesEmOrdem(c: Curriculo): { u: Unidade; caminho: (string | number)[]; fase: string; posicao: number }[] {
  const out: { u: Unidade; caminho: (string | number)[]; fase: string; posicao: number }[] = []
  ;(c.fases ?? []).forEach((f, fi) => (f.unidades ?? []).forEach((u, ui) => out.push({ u, caminho: ['fases', fi, 'unidades', ui], fase: f.id, posicao: out.length })))
  return out
}

/** Ciclos do grafo de pré-requisitos, independentemente da ordem (DFS com cores). */
export function ciclos(arestas: Map<string, string[]>): string[][] {
  const cor = new Map<string, 0 | 1 | 2>()
  const pilha: string[] = []
  const achados: string[][] = []
  const vistos = new Set<string>()
  const visitar = (n: string): void => {
    cor.set(n, 1)
    pilha.push(n)
    for (const m of arestas.get(n) ?? []) {
      if (!arestas.has(m)) continue
      if (cor.get(m) === 1) {
        const ciclo = pilha.slice(pilha.indexOf(m))
        const chave = [...ciclo].sort().join(',')
        if (!vistos.has(chave)) {
          vistos.add(chave)
          achados.push([...ciclo, m])
        }
      } else if (!cor.get(m)) visitar(m)
    }
    pilha.pop()
    cor.set(n, 2)
  }
  for (const n of arestas.keys()) if (!cor.get(n)) visitar(n)
  return achados
}

export function validarCurriculo(c: Curriculo): ValidacaoSemantica {
  const P: Problema[] = []
  const add = (nivel: Problema['nivel'], regra: string, caminho: (string | number)[], mensagem: string): void => {
    P.push({ nivel, regra, caminho: ponteiro(caminho), mensagem })
  }
  const textos = (o: Record<string, unknown>, chaves: string[], base: (string | number)[]): void => {
    for (const k of chaves) if (vazio(o[k])) add('erro', 'texto-essencial-vazio', [...base, k], `${k} vazio`)
  }
  const listaSemVazios = (l: unknown, base: (string | number)[]): void => {
    if (Array.isArray(l)) l.forEach((x, i) => typeof x === 'string' && !x.trim() && add('erro', 'item-vazio', [...base, i], 'item de lista vazio'))
  }

  textos(c as unknown as Record<string, unknown>, ['titulo', 'objetivoInterpretado'], [])
  textos((c.calibracao ?? {}) as Record<string, unknown>, ['pontoDePartida', 'estrategia'], ['calibracao'])
  listaSemVazios(c.calibracao?.conhecimentosAdjacentes, ['calibracao', 'conhecimentosAdjacentes'])
  listaSemVazios(c.calibracao?.evidenciasUtilizadas, ['calibracao', 'evidenciasUtilizadas'])
  ;(c.calibracao?.hipoteses ?? []).forEach((h, i) => textos(h as unknown as Record<string, unknown>, ['hipotese', 'base', 'consequencia'], ['calibracao', 'hipoteses', i]))

  // Competências
  const comp = new Map<string, { prioridade: string; i: number }>()
  if (!c.competencias?.length) add('erro', 'mapa-vazio', ['competencias'], 'mapa de competências vazio')
  ;(c.competencias ?? []).forEach((k, i) => {
    if (vazio(k.id)) add('erro', 'id-vazio', ['competencias', i, 'id'], 'competência sem ID')
    else if (comp.has(k.id)) add('erro', 'id-duplicado', ['competencias', i, 'id'], `ID de competência repetido: ${k.id}`)
    else comp.set(k.id, { prioridade: k.prioridade, i })
    textos(k as unknown as Record<string, unknown>, ['descricao', 'evidenciaDominio'], ['competencias', i])
  })

  // Fases e unidades
  const fasesIds = new Set<string>()
  if (!c.fases?.length) add('erro', 'sem-fases', ['fases'], 'nenhuma fase')
  ;(c.fases ?? []).forEach((f, fi) => {
    if (vazio(f.id)) add('erro', 'id-vazio', ['fases', fi, 'id'], 'fase sem ID')
    else if (fasesIds.has(f.id)) add('erro', 'id-duplicado', ['fases', fi, 'id'], `ID de fase repetido: ${f.id}`)
    else fasesIds.add(f.id)
    textos(f as unknown as Record<string, unknown>, ['titulo', 'resultado'], ['fases', fi])
    if (!f.unidades?.length) add('erro', 'fase-sem-unidades', ['fases', fi, 'unidades'], `fase ${f.id} sem unidades`)
  })
  const ordem = unidadesEmOrdem(c)
  const pos = new Map<string, number>()
  const porId = new Map<string, Unidade>()
  for (const { u, caminho, posicao } of ordem) {
    if (vazio(u.id)) add('erro', 'id-vazio', [...caminho, 'id'], 'unidade sem ID')
    else if (pos.has(u.id)) add('erro', 'id-duplicado', [...caminho, 'id'], `ID de unidade repetido: ${u.id}`)
    else {
      pos.set(u.id, posicao)
      porId.set(u.id, u)
    }
  }
  const coberturaEssencial = new Map<string, string[]>()
  const referenciadas = new Set<string>()
  const arestas = new Map<string, string[]>()
  for (const { u, caminho, posicao } of ordem) {
    textos(u as unknown as Record<string, unknown>, ['titulo', 'perguntaCentral', 'relacoes', 'limitesEscopo', 'exemplo', 'atividade', 'perguntaDiagnostica'], caminho)
    for (const k of ['objetivos', 'conceitos', 'criteriosDominio', 'competencias'] as const) {
      if (!u[k]?.length) add('erro', 'lista-essencial-vazia', [...caminho, k], `${u.id}: ${k} vazio`)
      listaSemVazios(u[k], [...caminho, k])
    }
    listaSemVazios(u.preRequisitosExternos, [...caminho, 'preRequisitosExternos'])
    const repetidas = (u.competencias ?? []).filter((x, i, a) => a.indexOf(x) !== i)
    if (repetidas.length) add('aviso', 'referencia-repetida', [...caminho, 'competencias'], `${u.id}: competência repetida ${[...new Set(repetidas)].join(', ')}`)
    ;(u.competencias ?? []).forEach((k, i) => {
      if (!comp.has(k)) add('erro', 'competencia-inexistente', [...caminho, 'competencias', i], `${u.id} referencia competência inexistente ${k}`)
      else {
        referenciadas.add(k)
        if (u.prioridade === 'essencial') coberturaEssencial.set(k, [...(coberturaEssencial.get(k) ?? []), u.id])
      }
    })
    arestas.set(u.id, [...(u.preRequisitos ?? [])])
    ;(u.preRequisitos ?? []).forEach((r, i) => {
      const onde = [...caminho, 'preRequisitos', i]
      if (r === u.id) return add('erro', 'autorreferencia', onde, `${u.id} depende de si mesma`)
      if (!pos.has(r)) return add('erro', 'pre-requisito-inexistente', onde, `${u.id} depende de unidade inexistente ${r}`)
      if (pos.get(r)! > posicao) add('erro', 'pre-requisito-posterior', onde, `${u.id} depende de ${r}, que vem depois na ordem recomendada`)
      if (u.prioridade === 'essencial' && porId.get(r)?.prioridade === 'opcional') add('erro', 'essencial-depende-de-opcional', onde, `${u.id} (essencial) depende de ${r} (opcional)`)
    })
    const repPre = (u.preRequisitos ?? []).filter((x, i, a) => a.indexOf(x) !== i)
    if (repPre.length) add('aviso', 'referencia-repetida', [...caminho, 'preRequisitos'], `${u.id}: pré-requisito repetido ${[...new Set(repPre)].join(', ')}`)
  }
  for (const ciclo of ciclos(arestas)) add('erro', 'ciclo', [], `ciclo de pré-requisitos: ${ciclo.join(' → ')}`)

  // Entrega final e cobertura estrutural
  const ef = c.entregaFinal
  textos((ef ?? {}) as Record<string, unknown>, ['descricao'], ['entregaFinal'])
  if (!ef?.criterios?.length) add('erro', 'lista-essencial-vazia', ['entregaFinal', 'criterios'], 'entrega final sem critérios')
  listaSemVazios(ef?.criterios, ['entregaFinal', 'criterios'])
  if (!ef?.competencias?.length) add('erro', 'lista-essencial-vazia', ['entregaFinal', 'competencias'], 'entrega final sem competências')
  ;(ef?.competencias ?? []).forEach((k, i) => {
    if (!comp.has(k)) add('erro', 'competencia-inexistente', ['entregaFinal', 'competencias', i], `entrega final referencia competência inexistente ${k}`)
    else referenciadas.add(k)
  })
  for (const [k, { prioridade, i }] of comp) {
    if (prioridade === 'essencial') {
      if (!coberturaEssencial.get(k)?.length) add('erro', 'essencial-sem-unidade-essencial', ['competencias', i], `competência essencial ${k} sem unidade essencial que a aborde`)
      if (!ef?.competencias?.includes(k)) add('erro', 'essencial-fora-da-entrega-final', ['competencias', i], `competência essencial ${k} não aparece em entregaFinal.competencias (evidência integrada ou acumulada)`)
    } else if (!referenciadas.has(k)) add('aviso', 'competencia-nao-referenciada', ['competencias', i], `competência opcional ${k} não é referenciada por nenhuma unidade nem pela entrega final`)
  }
  ;(c.decisoesEmAberto ?? []).forEach((d, i) => typeof d === 'string' && !d.trim() && add('erro', 'item-vazio', ['decisoesEmAberto', i], 'item vazio'))
  ;(c.lacunasEVerificacoes ?? []).forEach((l, i) => textos(l as unknown as Record<string, unknown>, ['descricao', 'impacto'], ['lacunasEVerificacoes', i]))

  const us = ordem.map((x) => x.u)
  const contagens: Record<string, number> = {
    competencias: c.competencias?.length ?? 0,
    competenciasEssenciais: (c.competencias ?? []).filter((k) => k.prioridade === 'essencial').length,
    fases: c.fases?.length ?? 0,
    unidades: us.length,
    unidadesEssenciais: us.filter((u) => u.prioridade === 'essencial').length,
    aulas: us.filter((u) => u.tipo === 'aula').length,
    workshops: us.filter((u) => u.tipo === 'workshop').length,
    diagnosticos: us.filter((u) => u.tipo === 'diagnostico').length,
    preRequisitos: us.reduce((n, u) => n + (u.preRequisitos?.length ?? 0), 0),
    preRequisitosExternos: us.reduce((n, u) => n + (u.preRequisitosExternos?.length ?? 0), 0),
    hipoteses: c.calibracao?.hipoteses?.length ?? 0,
    decisoesEmAberto: c.decisoesEmAberto?.length ?? 0,
    lacunasEVerificacoes: c.lacunasEVerificacoes?.length ?? 0
  }
  const erros = P.filter((p) => p.nivel === 'erro').length
  return { ok: erros === 0, erros, avisos: P.length - erros, problemas: P, contagens }
}

// ---------------------------------------------------------------------------------------------
// Revisor
// ---------------------------------------------------------------------------------------------

export interface Evidencia {
  tipo: 'literal' | 'ausencia'
  caminho: string
  trechoLiteral: string
  descricao: string
}

export interface Revisao {
  veredito: 'aprovavel' | 'revisar' | 'bloqueado'
  justificativa: string
  cobertura: { requisito: string; prioridade: 'essencial' | 'opcional'; situacao: 'suficiente' | 'parcial' | 'ausente' | 'incerto'; unidades: string[]; justificativa: string }[]
  achados: { id: string; categoria: string; severidade: 'bloqueante' | 'importante' | 'menor'; evidencias: Evidencia[]; impacto: string; proposta: string; unidadesAfetadas: string[]; comoVerificar: string }[]
  pontosFortes: { descricao: string; evidencia: Evidencia }[]
  incertezas: string[]
}

/** Resolve um JSON Pointer (RFC 6901). `""` = raiz. */
export function resolverPonteiro(doc: unknown, p: string): { ok: true; valor: unknown } | { ok: false; erro: string } {
  if (p === '') return { ok: true, valor: doc }
  if (!p.startsWith('/')) return { ok: false, erro: 'não começa com "/"' }
  let atual: unknown = doc
  for (const bruto of p.slice(1).split('/')) {
    if (/~[^01]|~$/.test(bruto)) return { ok: false, erro: `escape inválido em "${bruto}"` }
    const k = bruto.replace(/~1/g, '/').replace(/~0/g, '~')
    if (Array.isArray(atual)) {
      if (!/^(0|[1-9]\d*)$/.test(k) || Number(k) >= atual.length) return { ok: false, erro: `índice inexistente "${k}"` }
      atual = atual[Number(k)]
    } else if (atual && typeof atual === 'object') {
      if (!Object.prototype.hasOwnProperty.call(atual, k)) return { ok: false, erro: `chave inexistente "${k}"` }
      atual = (atual as Record<string, unknown>)[k]
    } else return { ok: false, erro: `"${k}" aplicado a um valor escalar` }
  }
  return { ok: true, valor: atual }
}

const folhasTexto = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(folhasTexto) : v && typeof v === 'object' ? Object.values(v).flatMap(folhasTexto) : [])

export interface ConferenciaEvidencia {
  onde: string
  tipo: string
  caminho: string
  situacao: 'ok' | 'ponteiro-invalido' | 'trecho-nao-encontrado' | 'trecho-em-subarvore' | 'literal-vazio' | 'ausencia-com-trecho' | 'descricao-vazia'
  detalhe: string
}

export function conferirEvidencia(curriculo: unknown, e: Evidencia, onde: string): ConferenciaEvidencia {
  const base = { onde, tipo: e.tipo, caminho: e.caminho }
  if (vazio(e.descricao)) return { ...base, situacao: 'descricao-vazia', detalhe: 'descrição vazia' }
  const r = resolverPonteiro(curriculo, e.caminho)
  if (!r.ok) return { ...base, situacao: 'ponteiro-invalido', detalhe: r.erro }
  if (e.tipo === 'ausencia') return e.trechoLiteral === '' ? { ...base, situacao: 'ok', detalhe: 'ausência com descrição' } : { ...base, situacao: 'ausencia-com-trecho', detalhe: 'evidência de ausência deve ter trechoLiteral vazio' }
  if (!e.trechoLiteral) return { ...base, situacao: 'literal-vazio', detalhe: 'evidência literal sem trecho' }
  if (typeof r.valor === 'string') return r.valor.includes(e.trechoLiteral) ? { ...base, situacao: 'ok', detalhe: 'substring do valor apontado' } : { ...base, situacao: 'trecho-nao-encontrado', detalhe: 'não é substring do valor apontado (pode ser erro de localização)' }
  return folhasTexto(r.valor).some((s) => s.includes(e.trechoLiteral))
    ? { ...base, situacao: 'trecho-em-subarvore', detalhe: 'o ponteiro aponta para um objeto/lista; o trecho existe num texto dentro dele' }
    : { ...base, situacao: 'trecho-nao-encontrado', detalhe: 'não está em nenhum texto sob o ponteiro (pode ser erro de localização)' }
}

export interface ValidacaoRevisao extends ValidacaoSemantica {
  evidencias: ConferenciaEvidencia[]
}

/** Validação semântica de uma revisão em relação ao currículo revisado (o mesmo texto enviado ao revisor). */
export function validarRevisao(r: Revisao, curriculo: Curriculo): ValidacaoRevisao {
  const P: Problema[] = []
  const add = (nivel: Problema['nivel'], regra: string, caminho: (string | number)[], mensagem: string): void => {
    P.push({ nivel, regra, caminho: ponteiro(caminho), mensagem })
  }
  const unidades = new Set(unidadesEmOrdem(curriculo).map((x) => x.u.id))
  if (vazio(r.justificativa)) add('erro', 'texto-essencial-vazio', ['justificativa'], 'justificativa vazia')
  ;(r.cobertura ?? []).forEach((k, i) => {
    if (vazio(k.requisito)) add('erro', 'texto-essencial-vazio', ['cobertura', i, 'requisito'], 'requisito vazio')
    if (vazio(k.justificativa)) add('erro', 'texto-essencial-vazio', ['cobertura', i, 'justificativa'], 'justificativa vazia')
    ;(k.unidades ?? []).forEach((u, j) => !unidades.has(u) && add('erro', 'unidade-inexistente', ['cobertura', i, 'unidades', j], `unidade inexistente ${u}`))
    if ((k.situacao === 'suficiente' || k.situacao === 'parcial') && !k.unidades?.length) add('aviso', 'cobertura-sem-unidades', ['cobertura', i, 'unidades'], `${k.situacao} sem unidades indicadas`)
  })
  const ids = new Set<string>()
  const evidencias: ConferenciaEvidencia[] = []
  ;(r.achados ?? []).forEach((a, i) => {
    if (vazio(a.id)) add('erro', 'id-vazio', ['achados', i, 'id'], 'achado sem ID')
    else if (ids.has(a.id)) add('erro', 'id-duplicado', ['achados', i, 'id'], `ID de achado repetido: ${a.id}`)
    else ids.add(a.id)
    for (const k of ['impacto', 'proposta', 'comoVerificar'] as const) if (vazio(a[k])) add('erro', 'texto-essencial-vazio', ['achados', i, k], `${k} vazio`)
    if (!a.evidencias?.length) add('erro', 'achado-sem-evidencia', ['achados', i, 'evidencias'], `${a.id}: sem evidência`)
    ;(a.unidadesAfetadas ?? []).forEach((u, j) => !unidades.has(u) && add('erro', 'unidade-inexistente', ['achados', i, 'unidadesAfetadas', j], `unidade inexistente ${u} (uma unidade nova se descreve na proposta, não aqui)`))
    ;(a.evidencias ?? []).forEach((e, j) => evidencias.push(conferirEvidencia(curriculo, e, ponteiro(['achados', i, 'evidencias', j]))))
  })
  ;(r.pontosFortes ?? []).forEach((p, i) => {
    if (vazio(p.descricao)) add('erro', 'texto-essencial-vazio', ['pontosFortes', i, 'descricao'], 'descrição vazia')
    if (p.evidencia) evidencias.push(conferirEvidencia(curriculo, p.evidencia, ponteiro(['pontosFortes', i, 'evidencia'])))
  })
  for (const e of evidencias) if (e.situacao !== 'ok') add(e.situacao === 'trecho-em-subarvore' ? 'aviso' : 'erro', `evidencia-${e.situacao}`, [], `${e.onde}: ${e.detalhe}`)
  ;(r.incertezas ?? []).forEach((x, i) => typeof x === 'string' && !x.trim() && add('erro', 'item-vazio', ['incertezas', i], 'incerteza vazia'))

  // Coerência do veredito com severidade e incertezas
  const sev = (s: string): number => (r.achados ?? []).filter((a) => a.severidade === s).length
  const bloq = sev('bloqueante')
  const imp = sev('importante')
  const essencialIncerta = (r.cobertura ?? []).filter((k) => k.prioridade === 'essencial' && (k.situacao === 'incerto' || k.situacao === 'ausente' || k.situacao === 'parcial')).length
  if (r.veredito === 'bloqueado' && !bloq) add('erro', 'veredito-incoerente', ['veredito'], 'bloqueado sem achado bloqueante')
  if (r.veredito !== 'bloqueado' && bloq) add('erro', 'veredito-incoerente', ['veredito'], `${r.veredito} com ${bloq} achado(s) bloqueante(s)`)
  if (r.veredito === 'aprovavel' && imp) add('erro', 'veredito-incoerente', ['veredito'], `aprovavel com ${imp} achado(s) importante(s)`)
  if (r.veredito === 'aprovavel' && essencialIncerta) add('aviso', 'veredito-a-conferir', ['veredito'], `aprovavel com ${essencialIncerta} requisito(s) essencial(is) parcial/ausente/incerto na cobertura`)
  if (r.veredito === 'revisar' && !imp && !bloq && !essencialIncerta && !(r.incertezas ?? []).length) add('aviso', 'veredito-a-conferir', ['veredito'], 'revisar sem achado importante, sem requisito essencial incompleto e sem incerteza')

  const erros = P.filter((p) => p.nivel === 'erro').length
  return {
    ok: erros === 0,
    erros,
    avisos: P.length - erros,
    problemas: P,
    evidencias,
    contagens: { requisitos: r.cobertura?.length ?? 0, achados: r.achados?.length ?? 0, bloqueantes: bloq, importantes: imp, menores: sev('menor'), pontosFortes: r.pontosFortes?.length ?? 0, incertezas: r.incertezas?.length ?? 0, evidencias: evidencias.length }
  }
}
