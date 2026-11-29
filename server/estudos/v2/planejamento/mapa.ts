import crypto from 'crypto'
import { canonico } from '../../../../shared/prompts/estudos/v2/base'
import { ciclos } from '../contrato'
import type { ConhecimentoMapa, ContratoDaFase, MapaPlanner, Problema } from './tipos'

/**
 * Mapa global (curriculum-planner.v1, proposto): validação determinística e derivação do contrato de
 * cada fase. A responsabilidade de uma fase sobre um conhecimento vem SÓ de `inventario[].fase` (a
 * fase não repete uma lista `entrega`: uma única fonte de verdade).
 */
export const sha = (s: string): string => crypto.createHash('sha256').update(s).digest('hex')
export const shaCanonico = (v: unknown): string => sha(JSON.stringify(canonico(v)))

export const TRATAMENTOS: ContratoDaFase['tratamentos'] = {
  aprofundar: 'ensino explícito do mecanismo nesta fase',
  aplicar: 'exercício de uma capacidade construída sobre os conhecimentos de base indicados; não exige ensino independente da capacidade',
  apresentar: 'mencionado com recorte, sem exigir domínio'
}

export function entregaDaFase(m: MapaPlanner, faseId: string): ConhecimentoMapa[] {
  return m.inventario.filter((k) => k.fase === faseId)
}

export function validarMapa(m: MapaPlanner): Problema[] {
  const P: Problema[] = []
  const add = (nivel: Problema['nivel'], regra: string, onde: string, mensagem: string): void => void P.push({ nivel, regra, onde, mensagem })
  const dup = (ids: string[], onde: string, oque: string): void => {
    const vistos = new Set<string>()
    for (const id of ids) {
      if (!id?.trim()) add('erro', 'id-vazio', onde, `${oque} sem ID`)
      else if (vistos.has(id)) add('erro', 'id-duplicado', onde, `${oque} repetido: ${id}`)
      vistos.add(id)
    }
  }
  dup(m.competencias.map((c) => c.id), '/competencias', 'ID de competência')
  dup(m.inventario.map((k) => k.id), '/inventario', 'ID de conhecimento')
  dup(m.fases.map((f) => f.id), '/fases', 'ID de fase')
  dup(m.fases.flatMap((f) => f.marcosPraticos.map((x) => x.id)), '/fases/*/marcosPraticos', 'ID de marco')

  const comp = new Map(m.competencias.map((c) => [c.id, c]))
  const posFase = new Map(m.fases.map((f, i) => [f.id, i]))
  const K = new Map(m.inventario.map((k) => [k.id, k]))
  if (!m.fases.length) add('erro', 'sem-fases', '/fases', 'nenhuma fase')

  m.inventario.forEach((k, i) => {
    const onde = `/inventario/${i}`
    if (!posFase.has(k.fase)) add('erro', 'fase-inexistente', onde, `${k.id} atribuído a fase inexistente ${k.fase}`)
    for (const c of k.competencias) if (!comp.has(c)) add('erro', 'competencia-inexistente', onde, `${k.id} referencia competência inexistente ${c}`)
    for (const b of k.base) if (k.prioridade === 'essencial' && K.get(b) && K.get(b)!.prioridade !== 'essencial') add('erro', 'essencial-com-base-dispensavel', onde, `${k.id} é essencial, mas sua base ${b} é ${K.get(b)!.prioridade}: reveja a prioridade ou a dependência`)
    if (k.tratamento === 'aplicar' && !k.base.length) add('erro', 'aplicar-sem-base', onde, `${k.id} tem tratamento aplicar sem conhecimentos de base explícitos`)
    for (const b of k.base) {
      const kb = K.get(b)
      if (b === k.id) add('erro', 'base-autorreferente', onde, `${k.id} é base de si mesmo`)
      else if (!kb) add('erro', 'base-inexistente', onde, `${k.id} tem base inexistente ${b}`)
      else if ((posFase.get(kb.fase) ?? -1) > (posFase.get(k.fase) ?? -1)) add('erro', 'base-posterior', onde, `${k.id} (fase ${k.fase}) depende de ${b}, que pertence à fase posterior ${kb.fase}`)
      // apresentação contextual não exige domínio: não pode satisfazer uma dependência curricular
      else if (kb.tratamento === 'apresentar') add('erro', 'base-apresentada', onde, `${k.id} depende de ${b}, cujo tratamento é apenas apresentar: aprofunde ${b} (com recorte) ou retire a dependência`)
    }
  })
  const arestasBase = new Map(m.inventario.map((k) => [k.id, k.base.filter((b) => K.has(b))]))
  for (const c of ciclos(arestasBase)) add('erro', 'ciclo-de-base', '/inventario', `ciclo entre conhecimentos de base: ${c.join(' → ')}`)

  m.fases.forEach((f, i) => {
    const onde = `/fases/${i}`
    for (const d of f.dependeDe) {
      if (!posFase.has(d)) add('erro', 'fase-inexistente', onde, `${f.id} depende de fase inexistente ${d}`)
      else if (posFase.get(d)! >= i) add('erro', 'dependencia-posterior', onde, `${f.id} depende de ${d}, que não é anterior`)
    }
    for (const c of f.competencias) if (!comp.has(c)) add('erro', 'competencia-inexistente', onde, `${f.id} referencia competência inexistente ${c}`)
    for (const r of f.recebe) {
      const k = K.get(r)
      if (!k) add('erro', 'conhecimento-inexistente', onde, `${f.id} recebe conhecimento inexistente ${r}`)
      else if ((posFase.get(k.fase) ?? Infinity) >= i) add('erro', 'recebe-nao-anterior', onde, `${f.id} recebe ${r}, que pertence a ${k.fase} (não é anterior)`)
    }
    for (const r of f.reservadoParaDepois) {
      const k = K.get(r.conhecimento)
      if (!k) add('erro', 'conhecimento-inexistente', onde, `${f.id} reserva conhecimento inexistente ${r.conhecimento}`)
      else if (k.fase !== r.fase) add('erro', 'reserva-incoerente', onde, `${f.id} reserva ${r.conhecimento} para ${r.fase}, mas o inventário o atribui a ${k.fase}`)
      else if ((posFase.get(r.fase) ?? -1) <= i) add('erro', 'reserva-nao-posterior', onde, `${f.id} reserva ${r.conhecimento} para ${r.fase}, que não é posterior`)
    }
    for (const mp of f.marcosPraticos)
      for (const x of mp.integra) {
        const k = K.get(x)
        if (!k) add('erro', 'conhecimento-inexistente', onde, `marco ${mp.id} integra conhecimento inexistente ${x}`)
        else if ((posFase.get(k.fase) ?? Infinity) > i) add('erro', 'marco-usa-posterior', onde, `marco ${mp.id} integra ${x}, de fase posterior ${k.fase}`)
        else if (k.tratamento === 'apresentar') add('aviso', 'marco-integra-apresentado', onde, `marco ${mp.id} integra ${x}, cujo tratamento é apenas apresentar (o marco não pode exigir domínio dele)`)
      }
    const proprios = entregaDaFase(m, f.id)
    // base de outra fase precisa chegar declarada: é o que liga a fase ao que ela recebe
    for (const k of proprios)
      for (const b of k.base) {
        const kb = K.get(b)
        if (kb && kb.fase !== f.id && !f.recebe.includes(b)) add('erro', 'base-nao-recebida', onde, `${k.id} usa a base ${b} (fase ${kb.fase}), que ${f.id} não declara em recebe`)
      }
    if (!proprios.length && !f.marcosPraticos.length) add('aviso', 'fase-sem-conhecimento', onde, `${f.id} não é responsável por nenhum conhecimento nem marco prático`)
  })

  for (const c of m.competencias) {
    const ks = m.inventario.filter((k) => k.competencias.includes(c.id))
    if (c.prioridade === 'essencial') {
      if (!ks.some((k) => k.prioridade === 'essencial')) add('erro', 'competencia-essencial-sem-conhecimento', '/competencias', `competência essencial ${c.id} sem conhecimento essencial no inventário`)
      if (!m.entregaFinal.competencias.includes(c.id)) add('erro', 'essencial-fora-da-entrega-final', '/entregaFinal', `competência essencial ${c.id} fora da entrega final`)
    } else if (!ks.length) add('aviso', 'competencia-sem-conhecimento', '/competencias', `competência ${c.id} sem conhecimento no inventário`)
  }
  for (const c of m.entregaFinal.competencias) if (!comp.has(c)) add('erro', 'competencia-inexistente', '/entregaFinal', `entrega final referencia competência inexistente ${c}`)
  for (const e of m.cenarioCumulativo.evolucao) if (!posFase.has(e.fase)) add('erro', 'fase-inexistente', '/cenarioCumulativo', `cenário cumulativo cita fase inexistente ${e.fase}`)
  return P
}

/** Contrato da fase, derivado do mapa. Muda só se mudar algo que a fase recebe, entrega, reserva ou usa. */
export function contratoDaFase(m: MapaPlanner, faseId: string): ContratoDaFase {
  const f = m.fases.find((x) => x.id === faseId)
  if (!f) throw new Error(`Fase inexistente no mapa: ${faseId}`)
  const K = new Map(m.inventario.map((k) => [k.id, k]))
  const comps = new Set(f.competencias)
  return {
    id: f.id,
    titulo: f.titulo,
    resultado: f.resultado,
    escopo: f.escopo,
    limites: f.limites,
    recursos: f.recursos,
    dependeDe: f.dependeDe,
    tratamentos: TRATAMENTOS,
    competencias: m.competencias.filter((c) => comps.has(c.id)),
    entrega: entregaDaFase(m, f.id),
    recebe: f.recebe.map((id) => K.get(id)).filter((k): k is ConhecimentoMapa => !!k),
    reservadoParaDepois: f.reservadoParaDepois.map((r) => ({ ...r, nome: K.get(r.conhecimento)?.nome ?? '' })),
    marcosPraticos: f.marcosPraticos,
    cenarioCumulativo: { descricao: m.cenarioCumulativo.descricao, incrementoDestaFase: m.cenarioCumulativo.evolucao.find((e) => e.fase === f.id)?.incremento ?? '' }
  }
}

/** Mapa compacto, para orientação do Phase Designer (não entra no hash de invalidação do contrato). */
export function mapaCompacto(m: MapaPlanner): Record<string, unknown> {
  return {
    objetivoInterpretado: m.objetivoInterpretado,
    competencias: m.competencias.map(({ id, descricao, prioridade }) => ({ id, descricao, prioridade })),
    fases: m.fases.map(({ id, titulo, resultado, limites }) => ({ id, titulo, resultado, limites })),
    inventario: m.inventario.map(({ id, nome, fase, tratamento, prioridade }) => ({ id, nome, fase, tratamento, prioridade }))
  }
}

export const shaContrato = (c: ContratoDaFase): string => shaCanonico(c)

/** A fase é a última do mapa: nenhuma fase posterior pode exigir o seu contrato de entrega. */
export const ehUltimaFase = (m: MapaPlanner, faseId: string): boolean => m.fases[m.fases.length - 1]?.id === faseId

export const marcosDoMapa = (m: MapaPlanner): { id: string; fase: string }[] => m.fases.flatMap((f) => f.marcosPraticos.map((x) => ({ id: x.id, fase: f.id })))
