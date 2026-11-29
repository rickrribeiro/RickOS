import crypto from 'crypto'
import { unidadesEmOrdem, type Curriculo, type Unidade } from './contrato'

/**
 * Identidade estável do currículo v2.
 *
 * IDs `U01`/`C01` são LOCAIS à versão: nada se vincula entre versões por igualdade de texto do ID.
 * Unidades, competências e critérios têm `uid` estável; cada versão guarda um mapa
 * ID local → uid, com a relação com a versão base e um fingerprint do conteúdo.
 *  - primeira versão: tudo `nova`;
 *  - correção (curriculum-revision): o mapeamento proposto pelo modelo é CONFIRMADO aqui (origens na
 *    base, destinos na proposta, `preservada` exige conteúdo equivalente, ID removido não é reusado);
 *  - edição manual: o editor mantém os IDs; mesmo ID com conteúdo igual = preservada, diferente =
 *    alterada, ID novo = nova (inferência do sistema, registrada como tal).
 * Critérios herdam a identidade só se a unidade (ou competência, ou a entrega final) herdou e o
 * texto do critério é idêntico (fingerprint): critério alterado é outro critério.
 */
export type TipoEntidade = 'unidade' | 'competencia' | 'criterio'
export type Relacao = 'preservada' | 'alterada' | 'dividida' | 'fundida' | 'removida' | 'nova'

export interface EntradaMapa {
  tipo: TipoEntidade
  /** ID local na versão: U01, C01, U01/c2, final/c1, C01/dominio. */
  localId: string
  uid: string
  relacao: Relacao
  fingerprint: string
  /** uids de origem (divisão/fusão). */
  derivadoDe: string[]
}

export interface MapeamentoProposto {
  tipo: 'unidade' | 'competencia'
  origens: string[]
  destinos: string[]
  relacao: Relacao
  justificativa: string
}

export const novoUid = (prefixo: string): string => `${prefixo}-${crypto.randomBytes(6).toString('hex')}`

const norm = (s: string): string => s.normalize('NFC').replace(/\s+/g, ' ').trim()
export const fingerprintTexto = (s: string): string => crypto.createHash('sha256').update(norm(s)).digest('hex').slice(0, 16)

function canon(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canon)
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon((v as Record<string, unknown>)[k])]))
  return typeof v === 'string' ? norm(v) : v
}

/** Conteúdo pedagógico da unidade, sem IDs locais (pré-requisitos e competências são referências locais). */
export function fingerprintUnidade(u: Unidade): string {
  const { id: _id, preRequisitos: _p, competencias: _c, ...resto } = u
  return crypto.createHash('sha256').update(JSON.stringify(canon(resto))).digest('hex').slice(0, 16)
}

export function fingerprintCompetencia(k: Curriculo['competencias'][number]): string {
  const { id: _id, ...resto } = k
  return crypto.createHash('sha256').update(JSON.stringify(canon(resto))).digest('hex').slice(0, 16)
}

export interface CriterioLocal {
  localId: string
  /** unidade (U01), 'final' ou competência (C01). */
  dono: string
  donoTipo: 'unidade' | 'final' | 'competencia'
  texto: string
  fingerprint: string
}

/** Critérios de uma versão: de cada unidade, da entrega final e a evidência de domínio de cada competência. */
export function criteriosDoCurriculo(c: Curriculo): CriterioLocal[] {
  const out: CriterioLocal[] = []
  for (const { u } of unidadesEmOrdem(c)) u.criteriosDominio.forEach((t, i) => out.push({ localId: `${u.id}/c${i + 1}`, dono: u.id, donoTipo: 'unidade', texto: t, fingerprint: fingerprintTexto(t) }))
  c.entregaFinal.criterios.forEach((t, i) => out.push({ localId: `final/c${i + 1}`, dono: 'final', donoTipo: 'final', texto: t, fingerprint: fingerprintTexto(t) }))
  for (const k of c.competencias) out.push({ localId: `${k.id}/dominio`, dono: k.id, donoTipo: 'competencia', texto: k.evidenciaDominio, fingerprint: fingerprintTexto(k.evidenciaDominio) })
  return out
}

/** Mapa da primeira versão: toda entidade é nova. */
export function identidadePrimeiraVersao(c: Curriculo): EntradaMapa[] {
  const out: EntradaMapa[] = []
  for (const { u } of unidadesEmOrdem(c)) out.push({ tipo: 'unidade', localId: u.id, uid: novoUid('un'), relacao: 'nova', fingerprint: fingerprintUnidade(u), derivadoDe: [] })
  for (const k of c.competencias) out.push({ tipo: 'competencia', localId: k.id, uid: novoUid('co'), relacao: 'nova', fingerprint: fingerprintCompetencia(k), derivadoDe: [] })
  for (const cr of criteriosDoCurriculo(c)) out.push({ tipo: 'criterio', localId: cr.localId, uid: novoUid('cr'), relacao: 'nova', fingerprint: cr.fingerprint, derivadoDe: [] })
  return out
}

export interface ResultadoIdentidade {
  mapa: EntradaMapa[]
  erros: string[]
  avisos: string[]
}

/**
 * Identidade de uma versão derivada. `mapeamento` = o proposto pela correção (confirmado aqui) ou
 * 'edicao-manual' (inferido pelo sistema a partir dos IDs que o editor preserva).
 */
export function identidadeDerivada(base: { curriculo: Curriculo; mapa: EntradaMapa[] }, nova: Curriculo, mapeamento: MapeamentoProposto[] | 'edicao-manual'): ResultadoIdentidade {
  const erros: string[] = []
  const avisos: string[] = []
  const mapa: EntradaMapa[] = []
  const uidBase = new Map(base.mapa.map((e) => [`${e.tipo}:${e.localId}`, e]))
  const unidadesBase = new Map(unidadesEmOrdem(base.curriculo).map((x) => [x.u.id, x.u]))
  const unidadesNova = new Map(unidadesEmOrdem(nova).map((x) => [x.u.id, x.u]))
  const compBase = new Map(base.curriculo.competencias.map((k) => [k.id, k]))
  const compNova = new Map(nova.competencias.map((k) => [k.id, k]))
  const fp = (tipo: 'unidade' | 'competencia', id: string, de: 'base' | 'nova'): string => {
    if (tipo === 'unidade') {
      const u = (de === 'base' ? unidadesBase : unidadesNova).get(id)
      return u ? fingerprintUnidade(u) : ''
    }
    const k = (de === 'base' ? compBase : compNova).get(id)
    return k ? fingerprintCompetencia(k) : ''
  }
  const existe = (tipo: 'unidade' | 'competencia', id: string, de: 'base' | 'nova'): boolean => (tipo === 'unidade' ? (de === 'base' ? unidadesBase : unidadesNova) : de === 'base' ? compBase : compNova).has(id)

  const destinoDe = new Map<string, EntradaMapa>() // 'unidade:U03' (nova) → entrada
  const mapear = mapeamento === 'edicao-manual' ? inferirEdicao(base.curriculo, nova) : mapeamento
  const origemUsada = new Map<string, number>()
  const destinoUsado = new Map<string, number>()
  for (const m of mapear) {
    const onde = `${m.tipo} ${m.origens.join('+') || '∅'} → ${m.destinos.join('+') || '∅'} (${m.relacao})`
    for (const o of m.origens) {
      if (!existe(m.tipo, o, 'base')) erros.push(`mapeamento ${onde}: origem ${o} não existe na base`)
      origemUsada.set(`${m.tipo}:${o}`, (origemUsada.get(`${m.tipo}:${o}`) ?? 0) + 1)
    }
    for (const d of m.destinos) {
      if (!existe(m.tipo, d, 'nova')) erros.push(`mapeamento ${onde}: destino ${d} não existe na proposta`)
      destinoUsado.set(`${m.tipo}:${d}`, (destinoUsado.get(`${m.tipo}:${d}`) ?? 0) + 1)
    }
    const forma = { preservada: [1, 1], alterada: [1, 1], dividida: [1, 2], fundida: [2, 1], removida: [1, 0], nova: [0, 1] }[m.relacao]
    const ok = m.relacao === 'dividida' ? m.origens.length === 1 && m.destinos.length >= 2 : m.relacao === 'fundida' ? m.origens.length >= 2 && m.destinos.length === 1 : m.relacao === 'removida' ? m.origens.length >= 1 && !m.destinos.length : m.relacao === 'nova' ? !m.origens.length && m.destinos.length >= 1 : m.origens.length === forma[0] && m.destinos.length === forma[1]
    if (!ok) {
      erros.push(`mapeamento ${onde}: forma inválida para ${m.relacao}`)
      continue
    }
    const uidsOrigem = m.origens.map((o) => uidBase.get(`${m.tipo}:${o}`)?.uid).filter((x): x is string => !!x)
    if (m.relacao === 'preservada' || m.relacao === 'alterada') {
      const [o, d] = [m.origens[0], m.destinos[0]]
      let relacao: Relacao = m.relacao
      if (m.relacao === 'preservada' && fp(m.tipo, o, 'base') !== fp(m.tipo, d, 'nova')) {
        relacao = 'alterada'
        avisos.push(`${m.tipo} ${o} → ${d}: declarada preservada, mas o conteúdo mudou; registrada como alterada`)
      }
      if (uidsOrigem[0]) destinoDe.set(`${m.tipo}:${d}`, { tipo: m.tipo, localId: d, uid: uidsOrigem[0], relacao, fingerprint: fp(m.tipo, d, 'nova'), derivadoDe: [] })
    } else if (m.relacao === 'dividida' || m.relacao === 'fundida' || m.relacao === 'nova') {
      for (const d of m.destinos) destinoDe.set(`${m.tipo}:${d}`, { tipo: m.tipo, localId: d, uid: novoUid(m.tipo === 'unidade' ? 'un' : 'co'), relacao: m.relacao, fingerprint: fp(m.tipo, d, 'nova'), derivadoDe: uidsOrigem })
    }
    // ID reaproveitado para outra entidade: destino com o mesmo ID de uma origem da base que NÃO é a sua origem
    for (const d of m.destinos) if (existe(m.tipo, d, 'base') && !m.origens.includes(d)) erros.push(`${m.tipo} ${d}: ID da base reutilizado para outra entidade (${m.relacao} de ${m.origens.join('+') || 'nada'})`)
    if (m.relacao === 'removida') for (const o of m.origens) if (existe(m.tipo, o, 'nova')) erros.push(`${m.tipo} ${o}: declarado removido, mas o ID continua na proposta (ID removido não pode ser reutilizado)`)
  }
  for (const [k, n] of origemUsada) if (n > 1) erros.push(`${k.replace(':', ' ')}: origem em mais de um mapeamento`)
  for (const [k, n] of destinoUsado) if (n > 1) erros.push(`${k.replace(':', ' ')}: destino em mais de um mapeamento`)

  for (const [tipo, ids] of [['unidade', [...unidadesNova.keys()]], ['competencia', [...compNova.keys()]]] as const) {
    for (const id of ids) {
      const e = destinoDe.get(`${tipo}:${id}`)
      if (e) mapa.push(e)
      else {
        avisos.push(`${tipo} ${id}: sem mapeamento; recebe identidade nova (nenhum vínculo inferido pelo ID)`)
        mapa.push({ tipo, localId: id, uid: novoUid(tipo === 'unidade' ? 'un' : 'co'), relacao: 'nova', fingerprint: fp(tipo, id, 'nova'), derivadoDe: [] })
      }
    }
    for (const id of tipo === 'unidade' ? unidadesBase.keys() : compBase.keys()) if (!origemUsada.has(`${tipo}:${id}`)) avisos.push(`${tipo} ${id} da base: não aparece no mapeamento (tratada como removida; histórico preservado)`)
  }

  // Critérios: herdam só se o dono herdou e o texto é idêntico
  const donoUidNovo = new Map(mapa.map((e) => [e.localId, e]))
  const donoUidBase = new Map(base.mapa.filter((e) => e.tipo !== 'criterio').map((e) => [e.localId, e.uid]))
  const critBase = criteriosDoCurriculo(base.curriculo).map((c) => ({ ...c, uid: uidBase.get(`criterio:${c.localId}`)?.uid ?? null, donoUid: c.dono === 'final' ? 'final' : donoUidBase.get(c.dono) ?? null }))
  const usados = new Set<string>()
  for (const cr of criteriosDoCurriculo(nova)) {
    const donoNovo = cr.dono === 'final' ? 'final' : donoUidNovo.get(cr.dono)
    const donoUid = donoNovo === 'final' ? 'final' : donoNovo && (donoNovo.relacao === 'preservada' || donoNovo.relacao === 'alterada') ? donoNovo.uid : null
    const herdado = donoUid ? critBase.find((b) => b.donoUid === donoUid && b.fingerprint === cr.fingerprint && b.uid && !usados.has(b.uid)) : undefined
    if (herdado?.uid) {
      usados.add(herdado.uid)
      mapa.push({ tipo: 'criterio', localId: cr.localId, uid: herdado.uid, relacao: 'preservada', fingerprint: cr.fingerprint, derivadoDe: [] })
    } else mapa.push({ tipo: 'criterio', localId: cr.localId, uid: novoUid('cr'), relacao: 'nova', fingerprint: cr.fingerprint, derivadoDe: [] })
  }
  return { mapa, erros, avisos }
}

/** Edição manual: o editor preserva os IDs; o sistema infere a relação pelo conteúdo. */
function inferirEdicao(base: Curriculo, nova: Curriculo): MapeamentoProposto[] {
  const out: MapeamentoProposto[] = []
  const ub = new Map(unidadesEmOrdem(base).map((x) => [x.u.id, x.u]))
  const un = new Map(unidadesEmOrdem(nova).map((x) => [x.u.id, x.u]))
  for (const [id, u] of un) {
    const b = ub.get(id)
    out.push(b ? { tipo: 'unidade', origens: [id], destinos: [id], relacao: fingerprintUnidade(b) === fingerprintUnidade(u) ? 'preservada' : 'alterada', justificativa: 'edição manual (inferido pelo sistema)' } : { tipo: 'unidade', origens: [], destinos: [id], relacao: 'nova', justificativa: 'edição manual (inferido pelo sistema)' })
  }
  for (const id of ub.keys()) if (!un.has(id)) out.push({ tipo: 'unidade', origens: [id], destinos: [], relacao: 'removida', justificativa: 'edição manual (inferido pelo sistema)' })
  const cb = new Map(base.competencias.map((k) => [k.id, k]))
  for (const k of nova.competencias) {
    const b = cb.get(k.id)
    out.push(b ? { tipo: 'competencia', origens: [k.id], destinos: [k.id], relacao: fingerprintCompetencia(b) === fingerprintCompetencia(k) ? 'preservada' : 'alterada', justificativa: 'edição manual (inferido pelo sistema)' } : { tipo: 'competencia', origens: [], destinos: [k.id], relacao: 'nova', justificativa: 'edição manual (inferido pelo sistema)' })
  }
  for (const id of cb.keys()) if (!nova.competencias.some((k) => k.id === id)) out.push({ tipo: 'competencia', origens: [id], destinos: [], relacao: 'removida', justificativa: 'edição manual (inferido pelo sistema)' })
  return out
}

// ── Diff legível entre versões ─────────────────────────────────────────────────

export interface DiffCurriculo {
  unidades: { idBase: string | null; idNova: string | null; relacao: Relacao; titulo: string; campos: string[] }[]
  competencias: { idBase: string | null; idNova: string | null; relacao: Relacao; descricao: string }[]
  entregaFinal: boolean
  ordemMudou: boolean
  outros: string[]
}

const CAMPOS_UNIDADE: (keyof Unidade)[] = ['titulo', 'tipo', 'prioridade', 'perguntaCentral', 'objetivos', 'conceitos', 'relacoes', 'limitesEscopo', 'exemplo', 'atividade', 'perguntaDiagnostica', 'criteriosDominio', 'competencias', 'preRequisitos', 'preRequisitosExternos']

/** Diff entre a base e a proposta, guiado pelo mapa de identidade da proposta. */
export function diffCurriculos(base: { curriculo: Curriculo; mapa: EntradaMapa[] }, nova: { curriculo: Curriculo; mapa: EntradaMapa[] }): DiffCurriculo {
  const ub = new Map(unidadesEmOrdem(base.curriculo).map((x) => [x.u.id, x.u]))
  const un = new Map(unidadesEmOrdem(nova.curriculo).map((x) => [x.u.id, x.u]))
  const localBasePorUid = new Map(base.mapa.map((e) => [`${e.tipo}:${e.uid}`, e.localId]))
  const unidades: DiffCurriculo['unidades'] = []
  const vistos = new Set<string>()
  for (const e of nova.mapa.filter((x) => x.tipo === 'unidade')) {
    const idBase = localBasePorUid.get(`unidade:${e.uid}`) ?? null
    const u = un.get(e.localId)!
    const b = idBase ? ub.get(idBase) : undefined
    if (idBase) vistos.add(idBase)
    const campos = b ? CAMPOS_UNIDADE.filter((k) => JSON.stringify(b[k]) !== JSON.stringify(u[k])) : []
    if (e.relacao !== 'preservada' || campos.length) unidades.push({ idBase, idNova: e.localId, relacao: b && !campos.length ? 'preservada' : e.relacao === 'preservada' ? 'alterada' : e.relacao, titulo: u.titulo, campos })
  }
  for (const [id, u] of ub) if (!vistos.has(id)) unidades.push({ idBase: id, idNova: null, relacao: 'removida', titulo: u.titulo, campos: [] })
  const cb = new Map(base.curriculo.competencias.map((k) => [k.id, k]))
  const competencias: DiffCurriculo['competencias'] = []
  const vistasC = new Set<string>()
  for (const e of nova.mapa.filter((x) => x.tipo === 'competencia')) {
    const idBase = localBasePorUid.get(`competencia:${e.uid}`) ?? null
    const k = nova.curriculo.competencias.find((x) => x.id === e.localId)!
    if (idBase) vistasC.add(idBase)
    const igual = idBase && JSON.stringify(cb.get(idBase)) === JSON.stringify({ ...k, id: idBase })
    if (!igual) competencias.push({ idBase, idNova: e.localId, relacao: idBase ? 'alterada' : e.relacao, descricao: k.descricao })
  }
  for (const [id, k] of cb) if (!vistasC.has(id)) competencias.push({ idBase: id, idNova: null, relacao: 'removida', descricao: k.descricao })
  const ordem = (c: Curriculo, m: EntradaMapa[]): string => unidadesEmOrdem(c).map((x) => m.find((e) => e.tipo === 'unidade' && e.localId === x.u.id)?.uid).join(',')
  const outros: string[] = []
  for (const k of ['titulo', 'objetivoInterpretado', 'calibracao', 'decisoesEmAberto', 'lacunasEVerificacoes'] as const) if (JSON.stringify(base.curriculo[k]) !== JSON.stringify(nova.curriculo[k])) outros.push(k)
  return { unidades, competencias, entregaFinal: JSON.stringify(base.curriculo.entregaFinal) !== JSON.stringify(nova.curriculo.entregaFinal), ordemMudou: ordem(base.curriculo, base.mapa) !== ordem(nova.curriculo, nova.mapa), outros }
}
