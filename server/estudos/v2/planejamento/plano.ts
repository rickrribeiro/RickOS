import crypto from 'crypto'
import { validarEstrutura, validarRevisao, type Curriculo, type Revisao, type SchemaJson } from '../contrato'
import { comporCurriculo, type Manifesto } from './compor'
import { validarExpansao } from './expansao'
import { contratoDaFase, ehUltimaFase, mapaCompacto, marcosDoMapa, sha, shaCanonico, shaContrato, validarMapa } from './mapa'
import type { ContratoDaFase, ExpansaoFase, MapaPlanner, Problema } from './tipos'

/**
 * Orquestração incremental do planejamento por fases (SEM IA própria e SEM banco nesta etapa):
 *
 *   1 gerar mapa → 2 validar mapa → 3 revisão/aprovação explícita do mapa → 4 expandir fases →
 *   5 validar cada expansão → 6 compor (determinístico) → 7 revisar o currículo composto → 8 aprovação final
 *
 * Cada etapa concluída vira uma PARTE imutável (conteúdo, hashes, proveniência, problemas). Garantias:
 * - cache por entrada e versão de prompt (`entradaHash`): mesma entrada → reaproveita a parte ok, sem chamada;
 * - idempotência: pedir de novo uma etapa já concluída e vigente não executa nada; chamadas concorrentes
 *   com a mesma entrada compartilham a mesma execução;
 * - retomada: só etapas pendentes, falhas, inválidas ou canceladas rodam de novo;
 * - cancelamento: aborta a chamada em andamento e interrompe a sequência; retomar é explícito;
 * - regeneração seletiva: `expandir({ fases, forcar })` cria nova parte só dessas fases (a anterior fica
 *   `descartada`, nunca apagada) e invalida composição/revisão/aprovação;
 * - invalidação: ao aprovar um mapa diferente, fases cujo CONTRATO mudou (inclusive o que recebem de
 *   outras fases) ficam `invalidadas`; as de contrato igual continuam vigentes;
 * - progresso: conta etapas efetivamente concluídas e vigentes, não tempo nem chamadas.
 *
 * O motor (IA) e o armazenamento são portas. Em produção, o motor passará pelo executor do v2
 * (`iniciarV2`: requestKey, cache, dedupe, cancelamento) quando os prompts forem aprovados; o armazenamento
 * exige tabela nova (proposta em docs/studies/PROPOSTA-PLANEJAMENTO-HIERARQUICO.md, não aplicada).
 */
export type StatusParte = 'em-andamento' | 'ok' | 'invalida' | 'falhou' | 'cancelada' | 'invalidada' | 'descartada'
export type TipoParte = 'mapa' | 'fase' | 'composicao' | 'revisao'

export interface PartePlano {
  uid: string
  planUid: string
  tipo: TipoParte
  faseId: string | null
  /** hash da entrada efetiva (versão do prompt + dados): chave de cache */
  entradaHash: string
  /** só fases: hash do contrato (base da invalidação) */
  contratoSha: string | null
  conteudo: string | null
  conteudoSha: string | null
  status: StatusParte
  problemas: Problema[]
  erro: string | null
  origem: 'execucao' | 'cache' | 'edicao' | 'composicao'
  /** parte da qual veio (cache) */
  reaproveitaDe: string | null
  criadoEm: string
}

export interface EstadoPlano {
  uid: string
  topicId: number
  estrategia: 'por-fases'
  versoes: { planner: string; designer: string; revisor: string }
  dados: Record<string, unknown>
  atual: { mapa: string | null; fases: Record<string, string>; composicao: string | null; revisao: string | null }
  mapaAprovado: { sha: string; em: string } | null
  aprovacaoFinal: { sha: string; em: string } | null
  cancelado: boolean
  criadoEm: string
}

export interface ArmazemPlano {
  lerPlano(uid: string): Promise<EstadoPlano | null>
  salvarPlano(p: EstadoPlano): Promise<void>
  lerParte(uid: string): Promise<PartePlano | null>
  salvarParte(p: PartePlano): Promise<void>
  /** parte `ok` mais recente com esta entrada (qualquer plano do mesmo tópico) */
  buscarPorEntrada(topicId: number, tipo: TipoParte, entradaHash: string): Promise<PartePlano | null>
  partesDoPlano(planUid: string): Promise<PartePlano[]>
}

export interface MotorPlano {
  planejar(e: { dados: Record<string, unknown>; versao: string }, sinal: AbortSignal): Promise<string>
  expandir(e: { dados: Record<string, unknown>; mapaGlobal: Record<string, unknown>; contrato: ContratoDaFase; versao: string }, sinal: AbortSignal): Promise<string>
  revisar(e: { dados: Record<string, unknown>; curriculo: string; versao: string }, sinal: AbortSignal): Promise<string>
}

export type StatusEtapa = 'pendente' | 'em-andamento' | 'concluida' | 'falhou' | 'invalida' | 'invalidada' | 'cancelada' | 'bloqueada'
export interface Progresso {
  etapas: { etapa: string; status: StatusEtapa; parte: string | null }[]
  concluidas: number
  total: number
}

export function armazemEmMemoria(): ArmazemPlano & { partes: Map<string, PartePlano> } {
  const planos = new Map<string, EstadoPlano>()
  const partes = new Map<string, PartePlano>()
  const clone = <T>(x: T): T => structuredClone(x)
  return {
    partes,
    lerPlano: async (uid) => (planos.has(uid) ? clone(planos.get(uid)!) : null),
    salvarPlano: async (p) => void planos.set(p.uid, clone(p)),
    lerParte: async (uid) => (partes.has(uid) ? clone(partes.get(uid)!) : null),
    salvarParte: async (p) => void partes.set(p.uid, clone(p)),
    buscarPorEntrada: async (topicId, tipo, h) => {
      const doTopico = new Set([...planos.values()].filter((p) => p.topicId === topicId).map((p) => p.uid))
      const r = [...partes.values()].filter((x) => doTopico.has(x.planUid) && x.tipo === tipo && x.entradaHash === h && x.status === 'ok' && x.origem !== 'cache')
      return r.length ? clone(r[r.length - 1]) : null
    },
    partesDoPlano: async (uid) => [...partes.values()].filter((x) => x.planUid === uid).map(clone)
  }
}

export interface OpcoesPlanejamento {
  armazem: ArmazemPlano
  motor: MotorPlano
  schemas?: { mapa?: SchemaJson; fase?: SchemaJson }
  agora?: () => string
  novoUid?: () => string
}

export class Planejamento {
  private readonly a: ArmazemPlano
  private readonly motor: MotorPlano
  private readonly schemas: OpcoesPlanejamento['schemas']
  private readonly agora: () => string
  private readonly novoUid: () => string
  private readonly controles = new Map<string, AbortController>()
  private readonly emVoo = new Map<string, Promise<PartePlano>>()

  constructor(o: OpcoesPlanejamento) {
    this.a = o.armazem
    this.motor = o.motor
    this.schemas = o.schemas ?? {}
    this.agora = o.agora ?? (() => new Date().toISOString())
    this.novoUid = o.novoUid ?? (() => crypto.randomUUID())
  }

  async criar(d: { topicId: number; dados: Record<string, unknown>; versoes: EstadoPlano['versoes'] }): Promise<EstadoPlano> {
    const p: EstadoPlano = { uid: this.novoUid(), topicId: d.topicId, estrategia: 'por-fases', versoes: d.versoes, dados: d.dados, atual: { mapa: null, fases: {}, composicao: null, revisao: null }, mapaAprovado: null, aprovacaoFinal: null, cancelado: false, criadoEm: this.agora() }
    await this.a.salvarPlano(p)
    return p
  }

  private async plano(uid: string): Promise<EstadoPlano> {
    const p = await this.a.lerPlano(uid)
    if (!p) throw new Error(`Plano inexistente: ${uid}`)
    return p
  }

  private async parte(uid: string | null): Promise<PartePlano | null> {
    return uid ? this.a.lerParte(uid) : null
  }

  private async mapaVigente(p: EstadoPlano): Promise<{ parte: PartePlano; mapa: MapaPlanner }> {
    const parte = await this.parte(p.atual.mapa)
    if (!parte || parte.status !== 'ok' || !parte.conteudo) throw new Error('Não há mapa válido.')
    return { parte, mapa: JSON.parse(parte.conteudo) as MapaPlanner }
  }

  private controle(planUid: string): AbortController {
    let c = this.controles.get(planUid)
    if (!c || c.signal.aborted) this.controles.set(planUid, (c = new AbortController()))
    return c
  }

  /** Executa (ou reaproveita) uma parte; concorrência com a mesma entrada compartilha a execução. */
  private async executar(p: EstadoPlano, base: Omit<PartePlano, 'uid' | 'conteudo' | 'conteudoSha' | 'status' | 'problemas' | 'erro' | 'origem' | 'reaproveitaDe' | 'criadoEm'>, forcar: boolean, rodar: (sinal: AbortSignal) => Promise<string>, validar: (conteudo: string) => Problema[]): Promise<PartePlano> {
    const chave = `${p.uid}:${base.tipo}:${base.faseId ?? ''}:${base.entradaHash}`
    const voando = this.emVoo.get(chave)
    if (voando) return voando
    const exec = (async (): Promise<PartePlano> => {
      const cache = forcar ? null : await this.a.buscarPorEntrada(p.topicId, base.tipo, base.entradaHash)
      const parte: PartePlano = { ...base, uid: this.novoUid(), conteudo: null, conteudoSha: null, status: 'em-andamento', problemas: [], erro: null, origem: 'execucao', reaproveitaDe: null, criadoEm: this.agora() }
      if (cache) {
        Object.assign(parte, { conteudo: cache.conteudo, conteudoSha: cache.conteudoSha, status: 'ok', problemas: cache.problemas, origem: 'cache', reaproveitaDe: cache.uid })
        await this.a.salvarParte(parte)
        return parte
      }
      await this.a.salvarParte(parte)
      const sinal = this.controle(p.uid).signal
      try {
        if (sinal.aborted) throw new DOMException('cancelado', 'AbortError')
        const bruta = await rodar(sinal)
        const problemas = validar(bruta)
        Object.assign(parte, { conteudo: bruta, conteudoSha: sha(bruta), problemas, status: problemas.some((x) => x.nivel === 'erro') ? 'invalida' : 'ok' })
      } catch (e) {
        const cancelado = sinal.aborted || (e instanceof Error && e.name === 'AbortError')
        Object.assign(parte, { status: cancelado ? 'cancelada' : 'falhou', erro: e instanceof Error ? e.message : String(e) })
      }
      await this.a.salvarParte(parte)
      return parte
    })()
    this.emVoo.set(chave, exec)
    try {
      return await exec
    } finally {
      this.emVoo.delete(chave)
    }
  }

  private analisar(conteudo: string, schema: SchemaJson | undefined, semantica: (v: unknown) => Problema[]): Problema[] {
    let v: unknown
    try {
      v = JSON.parse(conteudo)
    } catch {
      return [{ nivel: 'erro', regra: 'json-invalido', onde: '', mensagem: 'resposta não é JSON válido' }]
    }
    const estrutura = schema ? validarEstrutura(v, schema).map((m): Problema => ({ nivel: 'erro', regra: 'schema', onde: '', mensagem: m })) : []
    return estrutura.length ? estrutura : semantica(v)
  }

  /** 1–2: gerar e validar o mapa global. */
  async gerarMapa(planUid: string, o: { forcar?: boolean } = {}): Promise<PartePlano> {
    const p = await this.plano(planUid)
    const atual = await this.parte(p.atual.mapa)
    if (!o.forcar && atual?.status === 'ok' && atual.origem !== 'edicao') return atual
    const entradaHash = shaCanonico({ tipo: 'mapa', versao: p.versoes.planner, dados: p.dados })
    const parte = await this.executar(p, { planUid, tipo: 'mapa', faseId: null, entradaHash, contratoSha: null }, !!o.forcar, (s) => this.motor.planejar({ dados: p.dados, versao: p.versoes.planner }, s), (c) => this.analisar(c, this.schemas?.mapa, (v) => validarMapa(v as MapaPlanner)))
    await this.trocarMapa(planUid, parte)
    return parte
  }

  /** 3: revisão humana do mapa (edição) — nova parte, nova validação, aprovação anterior perde efeito. */
  async substituirMapa(planUid: string, conteudo: string): Promise<PartePlano> {
    const p = await this.plano(planUid)
    const problemas = this.analisar(conteudo, this.schemas?.mapa, (v) => validarMapa(v as MapaPlanner))
    const parte: PartePlano = { uid: this.novoUid(), planUid, tipo: 'mapa', faseId: null, entradaHash: shaCanonico({ tipo: 'mapa-edicao', conteudo: sha(conteudo) }), contratoSha: null, conteudo, conteudoSha: sha(conteudo), status: problemas.some((x) => x.nivel === 'erro') ? 'invalida' : 'ok', problemas, erro: null, origem: 'edicao', reaproveitaDe: p.atual.mapa, criadoEm: this.agora() }
    await this.a.salvarParte(parte)
    await this.trocarMapa(planUid, parte)
    return parte
  }

  private async trocarMapa(planUid: string, parte: PartePlano): Promise<void> {
    const p = await this.plano(planUid)
    const anterior = await this.parte(p.atual.mapa)
    if (anterior && anterior.uid !== parte.uid && anterior.status === 'ok') await this.a.salvarParte({ ...anterior, status: 'descartada' })
    p.atual.mapa = parte.uid
    await this.a.salvarPlano(p)
  }

  /** 3: aprovação explícita (com o hash que o estudante viu). Invalida fases cujo contrato mudou. */
  async aprovarMapa(planUid: string, shaEsperado: string): Promise<{ invalidadas: string[]; vigentes: string[] }> {
    const p = await this.plano(planUid)
    const { parte, mapa } = await this.mapaVigente(p)
    if (parte.conteudoSha !== shaEsperado) throw new Error('O mapa mudou depois de exibido; revise a versão atual antes de aprovar.')
    const invalidadas: string[] = []
    const vigentes: string[] = []
    for (const [faseId, uid] of Object.entries(p.atual.fases)) {
      const fp = await this.parte(uid)
      const existe = mapa.fases.some((f) => f.id === faseId)
      if (fp && existe && fp.contratoSha === shaContrato(contratoDaFase(mapa, faseId))) vigentes.push(faseId)
      else {
        if (fp && fp.status === 'ok') await this.a.salvarParte({ ...fp, status: 'invalidada' })
        delete p.atual.fases[faseId]
        invalidadas.push(faseId)
      }
    }
    if (p.mapaAprovado?.sha !== shaEsperado) await this.invalidarFinal(p)
    p.mapaAprovado = { sha: shaEsperado, em: this.agora() }
    await this.a.salvarPlano(p)
    return { invalidadas, vigentes }
  }

  private async invalidarFinal(p: EstadoPlano): Promise<void> {
    for (const uid of [p.atual.composicao, p.atual.revisao]) {
      const x = await this.parte(uid)
      if (x && x.status === 'ok') await this.a.salvarParte({ ...x, status: 'invalidada' })
    }
    p.atual.composicao = null
    p.atual.revisao = null
    p.aprovacaoFinal = null
  }

  /** 4–5: expandir (e validar) fases. Sem `fases`: todas as pendentes, na ordem do mapa. */
  async expandir(planUid: string, o: { fases?: string[]; forcar?: boolean } = {}): Promise<Record<string, StatusParte>> {
    let p = await this.plano(planUid)
    const { parte: mp, mapa } = await this.mapaVigente(p)
    if (p.mapaAprovado?.sha !== mp.conteudoSha) throw new Error('O mapa precisa ser aprovado antes da expansão das fases.')
    if (p.cancelado) {
      p.cancelado = false // retomar é explícito: uma nova chamada depois do cancelamento
      await this.a.salvarPlano(p)
    }
    const alvo = o.fases ?? mapa.fases.map((f) => f.id)
    for (const id of alvo) if (!mapa.fases.some((f) => f.id === id)) throw new Error(`Fase inexistente no mapa: ${id}`)
    const resultado: Record<string, StatusParte> = {}
    let mudou = false
    for (const faseId of alvo) {
      p = await this.plano(planUid)
      if (p.cancelado) break
      const contrato = contratoDaFase(mapa, faseId)
      const contratoSha = shaContrato(contrato)
      const atual = await this.parte(p.atual.fases[faseId] ?? null)
      if (!o.forcar && atual?.status === 'ok' && atual.contratoSha === contratoSha) {
        resultado[faseId] = 'ok'
        continue
      }
      const mapaGlobal = mapaCompacto(mapa)
      const entradaHash = shaCanonico({ tipo: 'fase', versao: p.versoes.designer, dados: p.dados, mapaGlobal, contrato })
      const parte = await this.executar(p, { planUid, tipo: 'fase', faseId, entradaHash, contratoSha }, !!o.forcar, (s) => this.motor.expandir({ dados: p.dados, mapaGlobal, contrato, versao: p.versoes.designer }, s), (c) => this.analisar(c, this.schemas?.fase, (v) => validarExpansao(v as ExpansaoFase, contrato, mapa.inventario, marcosDoMapa(mapa), ehUltimaFase(mapa, faseId)).problemas))
      p = await this.plano(planUid)
      if (atual && atual.uid !== parte.uid && atual.status === 'ok') await this.a.salvarParte({ ...atual, status: 'descartada' })
      p.atual.fases[faseId] = parte.uid
      if (!atual || atual.conteudoSha !== parte.conteudoSha) mudou = true
      if (mudou) await this.invalidarFinal(p)
      await this.a.salvarPlano(p)
      resultado[faseId] = parte.status
      if (parte.status === 'cancelada') break
    }
    return resultado
  }

  /** 6: composição determinística (sem IA). Só com todas as fases ok e vigentes. */
  async compor(planUid: string): Promise<PartePlano> {
    const p = await this.plano(planUid)
    const { parte: mp, mapa } = await this.mapaVigente(p)
    if (p.mapaAprovado?.sha !== mp.conteudoSha) throw new Error('Mapa não aprovado.')
    const expansoes: Record<string, ExpansaoFase> = {}
    const shas: Record<string, string> = {}
    for (const f of mapa.fases) {
      const fp = await this.parte(p.atual.fases[f.id] ?? null)
      if (!fp || fp.status !== 'ok' || fp.contratoSha !== shaContrato(contratoDaFase(mapa, f.id))) throw new Error(`Fase ${f.id} sem expansão válida e vigente.`)
      expansoes[f.id] = JSON.parse(fp.conteudo!) as ExpansaoFase
      shas[f.id] = fp.conteudoSha!
    }
    const entradaHash = shaCanonico({ tipo: 'composicao', mapa: mp.conteudoSha, fases: shas })
    const atual = await this.parte(p.atual.composicao)
    if (atual?.status === 'ok' && atual.entradaHash === entradaHash) return atual
    const c = comporCurriculo(mapa, expansoes)
    const conteudo = JSON.stringify({ curriculo: c.curriculo, manifesto: c.manifesto })
    const parte: PartePlano = { uid: this.novoUid(), planUid, tipo: 'composicao', faseId: null, entradaHash, contratoSha: null, conteudo, conteudoSha: sha(conteudo), status: c.ok ? 'ok' : 'invalida', problemas: c.problemas, erro: null, origem: 'composicao', reaproveitaDe: null, criadoEm: this.agora() }
    await this.a.salvarParte(parte)
    await this.invalidarFinal(p)
    p.atual.composicao = parte.uid
    await this.a.salvarPlano(p)
    return parte
  }

  /** 7: revisão do currículo composto (em produção: Reviewer V1.1, inalterado). */
  async revisar(planUid: string, o: { forcar?: boolean } = {}): Promise<PartePlano> {
    const p = await this.plano(planUid)
    const comp = await this.parte(p.atual.composicao)
    if (!comp || comp.status !== 'ok') throw new Error('Não há currículo composto válido.')
    const { curriculo } = JSON.parse(comp.conteudo!) as { curriculo: Curriculo }
    const texto = JSON.stringify(curriculo, null, 2)
    const atual = await this.parte(p.atual.revisao)
    const entradaHash = shaCanonico({ tipo: 'revisao', versao: p.versoes.revisor, dados: p.dados, curriculo: sha(texto) })
    if (!o.forcar && atual?.status === 'ok' && atual.entradaHash === entradaHash) return atual
    const parte = await this.executar(p, { planUid, tipo: 'revisao', faseId: null, entradaHash, contratoSha: null }, !!o.forcar, (s) => this.motor.revisar({ dados: p.dados, curriculo: texto, versao: p.versoes.revisor }, s), (c) =>
      this.analisar(c, undefined, (v) => validarRevisao(v as Revisao, curriculo).problemas.map((x) => ({ nivel: x.nivel, regra: x.regra, onde: x.caminho, mensagem: x.mensagem })))
    )
    const q = await this.plano(planUid)
    q.atual.revisao = parte.uid
    q.aprovacaoFinal = null
    await this.a.salvarPlano(q)
    return parte
  }

  /** 8: aprovação final explícita do currículo composto exibido. */
  async aprovarFinal(planUid: string, composicaoSha: string, o: { semRevisao?: boolean } = {}): Promise<{ curriculo: Curriculo; manifesto: Manifesto }> {
    const p = await this.plano(planUid)
    const comp = await this.parte(p.atual.composicao)
    if (!comp || comp.status !== 'ok') throw new Error('Não há currículo composto válido.')
    if (comp.conteudoSha !== composicaoSha) throw new Error('O currículo composto mudou depois de exibido.')
    const rev = await this.parte(p.atual.revisao)
    if (!o.semRevisao && rev?.status !== 'ok') throw new Error('Revise o currículo composto antes da aprovação final (ou aprove explicitamente sem revisão).')
    p.aprovacaoFinal = { sha: composicaoSha, em: this.agora() }
    await this.a.salvarPlano(p)
    return JSON.parse(comp.conteudo!) as { curriculo: Curriculo; manifesto: Manifesto }
  }

  /** Cancela a execução em andamento e interrompe a sequência de fases. */
  async cancelar(planUid: string): Promise<void> {
    const p = await this.plano(planUid)
    p.cancelado = true
    await this.a.salvarPlano(p)
    this.controles.get(planUid)?.abort()
  }

  async progresso(planUid: string): Promise<Progresso> {
    const p = await this.plano(planUid)
    const etapas: Progresso['etapas'] = []
    const st = (x: PartePlano | null): StatusEtapa => (!x ? 'pendente' : x.status === 'ok' ? 'concluida' : x.status === 'descartada' ? 'pendente' : (x.status as StatusEtapa))
    const mp = await this.parte(p.atual.mapa)
    etapas.push({ etapa: 'mapa', status: !mp ? 'pendente' : mp.status === 'invalida' ? 'concluida' : st(mp), parte: mp?.uid ?? null })
    etapas.push({ etapa: 'validacao-mapa', status: !mp || mp.status === 'em-andamento' ? 'pendente' : mp.status === 'ok' ? 'concluida' : mp.status === 'invalida' ? 'invalida' : 'bloqueada', parte: mp?.uid ?? null })
    const aprovado = !!mp && mp.status === 'ok' && p.mapaAprovado?.sha === mp.conteudoSha
    etapas.push({ etapa: 'aprovacao-mapa', status: aprovado ? 'concluida' : 'pendente', parte: null })
    let mapa: MapaPlanner | null = null
    if (mp?.status === 'ok') mapa = JSON.parse(mp.conteudo!) as MapaPlanner
    for (const f of mapa?.fases ?? []) {
      const fp = await this.parte(p.atual.fases[f.id] ?? null)
      const vigente = fp && fp.contratoSha === shaContrato(contratoDaFase(mapa!, f.id))
      etapas.push({ etapa: `fase:${f.id}`, status: !aprovado ? 'bloqueada' : fp && !vigente ? 'invalidada' : st(fp), parte: fp?.uid ?? null })
    }
    const comp = await this.parte(p.atual.composicao)
    etapas.push({ etapa: 'composicao', status: comp ? (comp.status === 'ok' ? 'concluida' : 'invalida') : 'pendente', parte: comp?.uid ?? null })
    const rev = await this.parte(p.atual.revisao)
    etapas.push({ etapa: 'revisao', status: st(rev), parte: rev?.uid ?? null })
    etapas.push({ etapa: 'aprovacao-final', status: p.aprovacaoFinal && comp && p.aprovacaoFinal.sha === comp.conteudoSha ? 'concluida' : 'pendente', parte: null })
    return { etapas, concluidas: etapas.filter((e) => e.status === 'concluida').length, total: etapas.length }
  }
}
