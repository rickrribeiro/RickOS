import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'

/**
 * Planejamento hierárquico (contratos PROPOSTOS, nada ativado): validação do mapa, da expansão (com
 * conhecimentos.aplica e cobertura derivada), composição determinística e orquestração incremental
 * (cache, idempotência, retomada, cancelamento, regeneração seletiva, invalidação, progresso).
 * Fixtures sintéticas; o motor é falso (nenhuma chamada de IA).
 */
/* eslint-disable @typescript-eslint/consistent-type-imports */
type Tipos = typeof import('../v2/planejamento/tipos')
type MapaPlanner = import('../v2/planejamento/tipos').MapaPlanner
type ExpansaoFase = import('../v2/planejamento/tipos').ExpansaoFase
const mapaMod = async (): Promise<typeof import('../v2/planejamento/mapa')> => import('../v2/planejamento/mapa')
const expMod = async (): Promise<typeof import('../v2/planejamento/expansao')> => import('../v2/planejamento/expansao')
const comporMod = async (): Promise<typeof import('../v2/planejamento/compor')> => import('../v2/planejamento/compor')
const planoMod = async (): Promise<typeof import('../v2/planejamento/plano')> => import('../v2/planejamento/plano')
void (null as unknown as Tipos)

const RAIZ = path.resolve(__dirname, '../../..')
const FONTES = 'shared/prompts/estudos/v2/fontes'
const DIR = path.join(RAIZ, FONTES)
const lerJson = (p: string): Record<string, unknown> => JSON.parse(fs.readFileSync(path.join(DIR, p), 'utf8')) as Record<string, unknown>
const sha = (p: string): string => crypto.createHash('sha256').update(fs.readFileSync(path.join(DIR, p))).digest('hex')

import { expansoes, fase, K, mapa, U } from './fixtures-planejamento'

describe('planejamento · contratos propostos', () => {
  it('rascunhos preservados byte a byte; propostas v1 estritas; unidade = curriculum-architect.v1 + 3 campos', async () => {
    assert.equal(sha('proveniencia/planejamento/curriculum-planner.rascunho.schema.json'), '52ee004e8d2e3fd98bf6d88e73e2a318cbeffab64bd4685cf4ad28e5783d5b27')
    assert.equal(sha('proveniencia/planejamento/phase-designer.rascunho.schema.json'), '894311cf061f79547ef2b09451c6540d973b49ee9cab982da807d652c179c411')
    assert.equal(sha('proveniencia/planejamento/phase-designer.rascunho.md'), 'a26f4a52a0a0f3935bb343673a26a523559723186fe483cc0174e32df17ca154')
    type No = { type?: string; properties?: Record<string, No>; required?: string[]; additionalProperties?: boolean; items?: No }
    const estrito = (s: No, onde = '$'): string[] => {
      const e: string[] = []
      if (s.type === 'object') {
        if (s.additionalProperties !== false) e.push(onde)
        if (JSON.stringify([...(s.required ?? [])].sort()) !== JSON.stringify(Object.keys(s.properties ?? {}).sort())) e.push(onde + ' required')
        for (const [k, v] of Object.entries(s.properties ?? {})) e.push(...estrito(v, `${onde}.${k}`))
      }
      if (s.type === 'array' && s.items) e.push(...estrito(s.items, onde + '[]'))
      return e
    }
    const pl = lerJson('proveniencia/planejamento/curriculum-planner.v1.proposta.schema.json') as No
    const pd = lerJson('proveniencia/planejamento/phase-designer.v1.proposta.schema.json') as No
    assert.deepEqual(estrito(pl), [])
    assert.deepEqual(estrito(pd), [])
    const { contratoExterno } = await import('../../../shared/prompts/estudos/v2/base')
    const arq = contratoExterno('curriculum-architect.v1') as No
    const ua = arq.properties!.fases.items!.properties!.unidades.items!
    const ud = pd.properties!.unidades.items!
    const { conhecimentos, requisitosDeOutrasFases, pratica, ...resto } = ud.properties!
    const fin = (lerJson('contratos/phase-designer.v1.schema.json') as No).properties!.unidades.items!
    assert.deepEqual(Object.keys(fin.properties!).filter((k) => !(k in ud.properties!)), ['marcos'], 'final = proposta + marcos')
    // mesma estrutura (tipos, enums, campos); só as descrições de id e preRequisitos dizem "local"
    const forma = (v: unknown): unknown => (Array.isArray(v) ? v.map(forma) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'description').map(([k, x]) => [k, forma(x)])) : v)
    assert.deepEqual(forma(resto), forma(ua.properties))
    assert.deepEqual(Object.keys(resto), Object.keys(ua.properties!))
    assert.deepEqual(Object.keys(conhecimentos.properties!), ['ensina', 'retoma', 'apresenta', 'aplica'])
    assert.ok(requisitosDeOutrasFases && pratica)
    assert.ok(!('coberturaDaFase' in pd.properties!), 'cobertura é derivada, não declarada')
    assert.ok(!('entrega' in pl.properties!.fases.items!.properties!), 'responsabilidade só no inventário')
    // os campos reaproveitados do Architect continuam idênticos
    for (const k of ['titulo', 'objetivoInterpretado', 'calibracao', 'competencias', 'entregaFinal', 'decisoesEmAberto', 'lacunasEVerificacoes']) assert.deepEqual(pl.properties![k], arq.properties![k], k)
  })

  it('fixture sintética passa na validação estrutural dos schemas propostos', async () => {
    const { validarEstrutura } = await import('../v2/contrato')
    const strip = (s: Record<string, unknown>): Record<string, unknown> => {
      const { $comment: _c, ...r } = s
      return r
    }
    assert.deepEqual(validarEstrutura(mapa(), strip(lerJson('proveniencia/planejamento/curriculum-planner.v1.proposta.schema.json')) as never), [])
    assert.deepEqual(validarEstrutura(mapa(), strip(lerJson('contratos/curriculum-planner.v1.schema.json')) as never), [])
    for (const e of Object.values(expansoes())) assert.deepEqual(validarEstrutura(e, strip(lerJson('contratos/phase-designer.v1.schema.json')) as never), [])
  })
})

describe('planejamento · prompts propostos (não ativados)', () => {
  it('Planner V1 e Phase Designer V1 válidos como template; fontes (piloto e Architect V1.3) intactas; sem quotas', async () => {
    const { lerFrontmatterV1, validarTemplateV1 } = await import('../v2/templateV1')
    const ler = (p: string): string => fs.readFileSync(path.join(RAIZ, p), 'utf8')
    const shaTxt = (t: string): string => crypto.createHash('sha256').update(t).digest('hex')
    assert.equal(shaTxt(ler(`${FONTES}/proveniencia/planejamento/phase-designer.v1-piloto.md`)), '40dcfe300f641c0921182d724ef93404f7616fd4afeaab7a957167ae8c8a1c3a')
    assert.equal(shaTxt(ler(`${FONTES}/prompts/curriculum-architect.v1.3.md`)), '2069635609c979a6dea9a8487e49638d684a145805613e93cca77870a55f780a')
    for (const [f, vars] of [['proveniencia/planejamento/curriculum-planner.v1.proposta.md', 9], ['proveniencia/planejamento/phase-designer.v1.proposta.md', 11], ['prompts/curriculum-planner.v1.md', 9], ['prompts/phase-designer.v1.md', 11]] as const) {
      const t = ler(`${FONTES}/${f}`)
      const { meta, variaveis, corpo } = lerFrontmatterV1(t)
      assert.deepEqual(validarTemplateV1(meta, variaveis, corpo), [], f)
      assert.equal(Object.keys(variaveis).length, vars, f)
      assert.equal(meta.version, '1.0.0')
      assert.ok(!/\b(no máximo|no mínimo|pelo menos) \d/i.test(corpo), `${f}: sem quotas numéricas`)
    }
    const pd = ler(`${FONTES}/proveniencia/planejamento/phase-designer.v1.proposta.md`)
    for (const trecho of ['`aplica`', '`entregas`', '`naoCobertos`', 'fragmentação', 'integração apenas para o fim', 'suficiência da evidência', '`propostasDeRevisaoDoMapa`']) assert.ok(pd.includes(trecho), trecho)
    assert.ok(!pd.includes('coberturaDaFase'), 'cobertura não é mais declarada')
    const fin = ler(`${FONTES}/prompts/phase-designer.v1.md`)
    for (const trecho of ['na mesma sessão', '`marcos`', 'modalidade principal'.replace('modalidade principal', 'registre a principal'), 'direta ou indiretamente', 'apresentação contextual nunca satisfaz']) assert.ok(fin.includes(trecho), trecho)
    // propostas preservadas
    assert.equal(shaTxt(pd), 'e8125c1d0ffb03fe6fc03caacb01342b90ac07b9d5b645a025a9fbe9fbcea6c1')
    assert.equal(shaTxt(ler(`${FONTES}/proveniencia/planejamento/curriculum-planner.v1.proposta.md`)), 'd5a480907a0de8f29d63e33db1cc3ed6bf925c266d03fc3050f0fdd94352d9e0')
  })
})

describe('planejamento · mapa', () => {
  it('mapa coerente: sem erros; contrato da fase derivado do inventário', async () => {
    const m = await mapaMod()
    assert.deepEqual(m.validarMapa(mapa()).filter((p) => p.nivel === 'erro'), [])
    const c = m.contratoDaFase(mapa(), 'FB')
    assert.deepEqual(c.entrega.map((k) => k.id), ['K10', 'K11', 'K12'])
    assert.deepEqual(c.recebe.map((k) => k.id), ['K01'])
    assert.equal(c.reservadoParaDepois[0].nome, 'nome K20')
    assert.equal(c.cenarioCumulativo.incrementoDestaFase, 'tipado')
  })

  it('detecta aplicar sem base, base posterior/não recebida, recebe não anterior, reserva incoerente e ciclo de base', async () => {
    const m = await mapaMod()
    const x = mapa()
    x.inventario.push(K('K13', 'FB', 'aplicar', []), K('K14', 'FB', 'aprofundar', ['K20']), K('K15', 'FB', 'aprofundar', ['K02']), K('K16', 'FB', 'aprofundar', ['K17']), K('K17', 'FB', 'aprofundar', ['K16']))
    x.fases[1].reservadoParaDepois.push({ conhecimento: 'K12', fase: 'FC', motivo: 'm' })
    x.fases[2].recebe.push('K20')
    const regras = new Set(m.validarMapa(x).filter((p) => p.nivel === 'erro').map((p) => p.regra))
    for (const r of ['aplicar-sem-base', 'base-posterior', 'base-nao-recebida', 'reserva-incoerente', 'recebe-nao-anterior', 'ciclo-de-base']) assert.ok(regras.has(r), r)
  })

  it('apresentação contextual não satisfaz dependência: base apresentada é erro; marco que integra apresentado é aviso', async () => {
    const m = await mapaMod()
    const x = mapa()
    x.inventario.push(K('K22', 'FC', 'aprofundar', ['K21']))
    x.fases[2].marcosPraticos.push({ id: 'M02', descricao: 'd', autonomia: 'assistida', evidencia: 'simulacao', integra: ['K21'], recursos: '' })
    const ps = m.validarMapa(x)
    assert.ok(ps.some((p) => p.nivel === 'erro' && p.regra === 'base-apresentada' && p.mensagem.includes('K22 depende de K21')))
    assert.ok(ps.some((p) => p.nivel === 'aviso' && p.regra === 'marco-integra-apresentado'))
    x.inventario.find((k) => k.id === 'K21')!.tratamento = 'aprofundar'
    assert.ok(!m.validarMapa(x).some((p) => p.regra === 'base-apresentada'))
  })

  it('o hash do contrato só muda quando muda algo que a fase usa', async () => {
    const m = await mapaMod()
    const a = mapa()
    const b = mapa()
    b.inventario.find((k) => k.id === 'K20')!.descricao = 'mudou em FC'
    assert.equal(m.shaContrato(m.contratoDaFase(a, 'FA')), m.shaContrato(m.contratoDaFase(b, 'FA')))
    assert.notEqual(m.shaContrato(m.contratoDaFase(a, 'FC')), m.shaContrato(m.contratoDaFase(b, 'FC')))
    b.inventario.find((k) => k.id === 'K10')!.descricao = 'mudou o que FC recebe'
    assert.notEqual(m.shaContrato(m.contratoDaFase(a, 'FC')), m.shaContrato(m.contratoDaFase(b, 'FC')), 'dependência recebida entra no contrato')
  })
})

describe('planejamento · expansão e cobertura derivada', () => {
  it('aplica com base prevista é aceito; cobertura sai dos vínculos e separa ensino, aplicação e apresentação', async () => {
    const { validarExpansao } = await expMod()
    const { contratoDaFase } = await mapaMod()
    const v = validarExpansao(expansoes().FB, contratoDaFase(mapa(), 'FB'), mapa().inventario)
    assert.deepEqual(v.problemas.filter((p) => p.nivel === 'erro'), [])
    assert.deepEqual(v.cobertura.ensino, [{ conhecimento: 'K10', unidades: ['U01', 'U02'] }, { conhecimento: 'K11', unidades: ['U02'] }])
    assert.deepEqual(v.cobertura.aplicacao, [{ conhecimento: 'K12', unidades: ['U03'] }])
    assert.deepEqual(v.cobertura.apresentacao, [{ conhecimento: 'K20', unidades: ['U02'] }])
    assert.deepEqual(v.cobertura.naoCobertos, [])
    assert.match(v.cobertura.nota, /Não é aprendizagem demonstrada/)
  })

  it('situação do piloto (K26/K27 só "retomados"): erros nomeiam a dependência; com aplica, desaparecem', async () => {
    const { validarExpansao } = await expMod()
    const { contratoDaFase } = await mapaMod()
    const e = expansoes().FB
    e.unidades[2].conhecimentos = { ensina: [], retoma: ['K10', 'K11', 'K12'], apresenta: [], aplica: [] }
    const v = validarExpansao(e, contratoDaFase(mapa(), 'FB'), mapa().inventario)
    const r = v.problemas.filter((p) => p.nivel === 'erro').map((p) => p.regra)
    assert.ok(r.includes('retoma-sem-previsao') && r.includes('conhecimento-nao-coberto') && r.includes('entrega-sem-vinculo'), r.join())
    assert.deepEqual(v.cobertura.dependenciasNaoSatisfeitas, [{ unidade: 'U03', conhecimento: 'K12', motivo: 'retoma K12 sem unidade anterior que o ensine ou aplique' }])
  })

  it('regras de responsabilidade: workshop não introduz essencial; aplicar antes da base; aprofundar aplicado sem ensino; combinações incoerentes; recebido não declarado', async () => {
    const { validarExpansao } = await expMod()
    const { contratoDaFase } = await mapaMod()
    const e = expansoes().FB
    e.unidades[0].requisitosDeOutrasFases = []
    e.unidades.unshift(U('U00', { tipo: 'workshop' }, { ensina: ['K11'], aplica: ['K12'] }))
    e.unidades.push(U('U04', { preRequisitos: ['U03'] }, { ensina: ['K10'], retoma: ['K10'], apresenta: ['K11'], aplica: ['K11'] }))
    e.unidades.push(U('U05', {}, { aplica: ['K20'] }))
    const regras = new Set(validarExpansao(e, contratoDaFase(mapa(), 'FB'), mapa().inventario).problemas.filter((p) => p.nivel === 'erro').map((p) => p.regra))
    for (const r of ['workshop-introduz-essencial', 'base-nao-prevista', 'ensina-e-retoma', 'apresenta-e-trata', 'requisito-nao-declarado', 'aplica-fora-da-fase']) assert.ok(regras.has(r), r)
    const e2 = expansoes().FB
    e2.unidades[1].conhecimentos.aplica = ['K11']
    e2.unidades[1].conhecimentos.ensina = ['K10']
    e2.entregas[1].unidades = ['U02']
    assert.ok(validarExpansao(e2, contratoDaFase(mapa(), 'FB'), mapa().inventario).problemas.some((p) => p.regra === 'aplica-sem-ensino'))
  })

  it('não cobertos: essencial é erro mesmo declarado (justificativa preservada); opcional é aviso; entrega exige vínculo', async () => {
    const { validarExpansao } = await expMod()
    const { contratoDaFase } = await mapaMod()
    const e = expansoes().FC
    e.unidades[0].conhecimentos.apresenta = []
    e.unidades[1].conhecimentos.aplica = ['K12']
    e.naoCobertos = [{ conhecimento: 'K20', justificativa: 'fica para outra formação' }]
    e.unidades[0].conhecimentos.ensina = []
    e.unidades[0].conhecimentos.retoma = ['K10']
    const v = validarExpansao(e, contratoDaFase(mapa(), 'FC'), mapa().inventario)
    const nc = v.problemas.filter((p) => p.regra === 'conhecimento-nao-coberto')
    assert.deepEqual(nc.map((p) => p.nivel).sort(), ['aviso', 'erro'])
    assert.deepEqual(v.cobertura.naoCobertos.find((n) => n.conhecimento === 'K20'), { conhecimento: 'K20', prioridade: 'essencial', tratamento: 'aprofundar', declarado: true, justificativa: 'fica para outra formação' })
    assert.ok(v.problemas.some((p) => p.regra === 'entrega-sem-vinculo'))
  })
})

describe('planejamento · composição determinística', () => {
  it('compõe no contrato atual, resolve requisitos pelo contrato de entrega (todas as unidades, não a primeira) e preserva o planejamento no manifesto', async () => {
    const { comporCurriculo } = await comporMod()
    const c = comporCurriculo(mapa(), expansoes())
    assert.ok(c.ok, JSON.stringify(c.problemas))
    const us = c.curriculo!.fases.flatMap((f) => f.unidades)
    assert.deepEqual(us.map((u) => u.id), ['U001', 'U002', 'U003', 'U004', 'U005', 'U006', 'U007'])
    // FC/U01 requer K10, entregue por FB/U01 + FB/U02 → U003 e U004
    assert.deepEqual(us[5].preRequisitos, ['U003', 'U004'])
    // FB/U01 requer K01 (FA/U01 → U001); FC/U02: local U006 + K12 (FB/U03 → U005)
    assert.deepEqual(us[2].preRequisitos, ['U001'])
    assert.deepEqual(us[6].preRequisitos, ['U006', 'U005'])
    for (const u of us) for (const k of ['conhecimentos', 'requisitosDeOutrasFases', 'pratica']) assert.ok(!(k in u), k)
    assert.deepEqual(c.manifesto.unidades.U005.conhecimentos.aplica, ['K12'])
    assert.equal(c.manifesto.unidades.U005.idLocal, 'U03')
    assert.deepEqual(c.manifesto.conhecimentos.K12.aplicacao, ['U005', 'U007'])
    assert.deepEqual(c.manifesto.conhecimentos.K10.entrega?.unidades, ['U003', 'U004'])
    assert.deepEqual(c.manifesto.requisitosResolvidos.find((r) => r.unidade === 'U006'), { unidade: 'U006', conhecimento: 'K10', unidades: ['U003', 'U004'] })
    // determinismo
    assert.equal(JSON.stringify(comporCurriculo(mapa(), expansoes())), JSON.stringify(c))
  })

  it('bloqueia: fase não expandida, requisito sem contrato de entrega, expansão inválida', async () => {
    const { comporCurriculo } = await comporMod()
    const e = expansoes()
    delete (e as Record<string, unknown>).FC
    assert.ok(comporCurriculo(mapa(), e).problemas.some((p) => p.regra === 'fase-sem-expansao'))
    const e2 = expansoes()
    e2.FB.entregas = e2.FB.entregas.filter((x) => x.conhecimento !== 'K12')
    const c2 = comporCurriculo(mapa(), e2)
    assert.ok(!c2.ok && c2.problemas.some((p) => p.regra === 'entrega-ausente'))
    const e3 = expansoes()
    e3.FC.unidades[0].conhecimentos.ensina.push('K11')
    assert.ok(comporCurriculo(mapa(), e3).problemas.some((p) => p.regra === 'ensina-fora-da-fase'))
  })

  it('escala: 12 fases × 20 unidades compõem em IDs de 3 dígitos e passam no validador atual', async () => {
    const { comporCurriculo } = await comporMod()
    const m = mapa()
    m.fases = Array.from({ length: 12 }, (_, i) => fase(`F${String(i + 1).padStart(2, '0')}`, { competencias: ['C02'], dependeDe: i ? [`F${String(i).padStart(2, '0')}`] : [], recebe: i ? [`K${i}x`] : [] }))
    m.fases[0].competencias = ['C01', 'C02']
    m.inventario = m.fases.map((f, i) => ({ ...K(`K${i + 1}x`, f.id), competencias: i ? ['C02'] : ['C01'] }))
    const ex: Record<string, ExpansaoFase> = {}
    m.fases.forEach((f, i) => {
      ex[f.id] = {
        faseId: f.id,
        unidades: Array.from({ length: 20 }, (_, j) => U(`U${String(j + 1).padStart(2, '0')}`, { competencias: i ? ['C02'] : ['C01'], preRequisitos: j ? [`U${String(j).padStart(2, '0')}`] : [], requisitosDeOutrasFases: i && !j ? [`K${i}x`] : [] }, j === 0 ? { ensina: [`K${i + 1}x`], ...(i ? { retoma: [`K${i}x`] } : {}) } : j === 19 ? { aplica: [`K${i + 1}x`] } : {})),
        entregas: [{ conhecimento: `K${i + 1}x`, unidades: ['U01'], garante: 'g' }],
        naoCobertos: [],
        propostasDeRevisaoDoMapa: [],
        pendencias: []
      }
    })
    const c = comporCurriculo(m, ex)
    assert.ok(c.ok, JSON.stringify(c.problemas.filter((p) => p.nivel === 'erro').slice(0, 3)))
    const us = c.curriculo!.fases.flatMap((f) => f.unidades)
    assert.equal(us.length, 240)
    assert.equal(us[239].id, 'U240')
    assert.deepEqual(us[20].preRequisitos, ['U001'])
  })
})

describe('planejamento · orquestração incremental (motor falso)', () => {
  function motorFalso(o: { falhar?: Set<string>; segurar?: string } = {}) {
    const chamadas: string[] = []
    let liberar: (() => void) | null = null
    const motor = {
      async planejar(): Promise<string> {
        chamadas.push('mapa')
        return JSON.stringify(mapa())
      },
      async expandir(e: { contrato: { id: string } }, sinal: AbortSignal): Promise<string> {
        chamadas.push(e.contrato.id)
        if (o.falhar?.has(e.contrato.id)) {
          o.falhar.delete(e.contrato.id)
          throw new Error('falha simulada do motor')
        }
        if (o.segurar === e.contrato.id) {
          await new Promise<void>((res, rej) => {
            liberar = res
            sinal.addEventListener('abort', () => rej(Object.assign(new Error('abortado'), { name: 'AbortError' })))
          })
        }
        return JSON.stringify(expansoes()[e.contrato.id])
      },
      async revisar(): Promise<string> {
        chamadas.push('revisao')
        return JSON.stringify({ veredito: 'aprovavel', justificativa: 'ok', cobertura: [], achados: [], pontosFortes: [], incertezas: [] })
      }
    }
    return { motor, chamadas, liberar: () => liberar?.() }
  }
  const novo = async (m: ReturnType<typeof motorFalso>['motor'], armazem?: import('../v2/planejamento/plano').ArmazemPlano) => {
    const { Planejamento, armazemEmMemoria } = await planoMod()
    let n = 0
    const a = armazem ?? armazemEmMemoria()
    const pl = new Planejamento({ armazem: a, motor: m as never, novoUid: () => `u${++n}`, agora: () => '2026-11-29T00:00:00.000Z' })
    return { pl, a }
  }
  const versoes = { planner: 'curriculum-planner.v1', designer: 'phase-designer.v1', revisor: 'curriculum-reviewer.v1.1' }

  it('fluxo completo: mapa → aprovação → fases → composição → revisão → aprovação final; progresso por etapas concluídas', async () => {
    const f = motorFalso()
    const { pl } = await novo(f.motor)
    const p = await pl.criar({ topicId: 1, dados: { objetivo: 'x' }, versoes })
    const mp = await pl.gerarMapa(p.uid)
    assert.equal(mp.status, 'ok')
    await assert.rejects(pl.expandir(p.uid), /aprovado antes/)
    assert.equal((await pl.progresso(p.uid)).concluidas, 2)
    await pl.aprovarMapa(p.uid, mp.conteudoSha!)
    assert.deepEqual(await pl.expandir(p.uid), { FA: 'ok', FB: 'ok', FC: 'ok' })
    const comp = await pl.compor(p.uid)
    assert.equal(comp.status, 'ok', JSON.stringify(comp.problemas))
    await assert.rejects(pl.aprovarFinal(p.uid, comp.conteudoSha!), /Revise/)
    await pl.revisar(p.uid)
    const r = await pl.aprovarFinal(p.uid, comp.conteudoSha!)
    assert.equal(r.curriculo.fases.length, 3)
    const pr = await pl.progresso(p.uid)
    assert.deepEqual([pr.concluidas, pr.total], [9, 9])
    assert.deepEqual(f.chamadas, ['mapa', 'FA', 'FB', 'FC', 'revisao'])
  })

  it('idempotência e cache: repetir não chama o motor; outro plano do mesmo tópico reaproveita por entrada; concorrência compartilha', async () => {
    const f = motorFalso()
    const { pl, a } = await novo(f.motor)
    const p = await pl.criar({ topicId: 7, dados: { objetivo: 'x' }, versoes })
    const mp = await pl.gerarMapa(p.uid)
    await pl.aprovarMapa(p.uid, mp.conteudoSha!)
    await Promise.all([pl.expandir(p.uid), pl.expandir(p.uid)])
    await pl.expandir(p.uid)
    await pl.gerarMapa(p.uid)
    const c1 = await pl.compor(p.uid)
    assert.equal((await pl.compor(p.uid)).uid, c1.uid)
    assert.deepEqual(f.chamadas, ['mapa', 'FA', 'FB', 'FC'])
    const { pl: pl2 } = await novo(f.motor, a)
    const p2 = await pl2.criar({ topicId: 7, dados: { objetivo: 'x' }, versoes })
    const mp2 = await pl2.gerarMapa(p2.uid)
    assert.equal(mp2.origem, 'cache')
    await pl2.aprovarMapa(p2.uid, mp2.conteudoSha!)
    await pl2.expandir(p2.uid)
    assert.deepEqual(f.chamadas, ['mapa', 'FA', 'FB', 'FC'], 'cache por entrada e versão')
    const p3 = await pl2.criar({ topicId: 7, dados: { objetivo: 'x' }, versoes: { ...versoes, designer: 'phase-designer.v2' } })
    const mp3 = await pl2.gerarMapa(p3.uid)
    await pl2.aprovarMapa(p3.uid, mp3.conteudoSha!)
    await pl2.expandir(p3.uid, { fases: ['FA'] })
    assert.deepEqual(f.chamadas.slice(-1), ['FA'], 'versão de prompt diferente não reaproveita')
  })

  it('retomada após falha: só a fase que falhou roda de novo', async () => {
    const f = motorFalso({ falhar: new Set(['FB']) })
    const { pl } = await novo(f.motor)
    const p = await pl.criar({ topicId: 2, dados: {}, versoes })
    const mp = await pl.gerarMapa(p.uid)
    await pl.aprovarMapa(p.uid, mp.conteudoSha!)
    assert.deepEqual(await pl.expandir(p.uid), { FA: 'ok', FB: 'falhou', FC: 'ok' })
    assert.equal((await pl.progresso(p.uid)).etapas.find((e) => e.etapa === 'fase:FB')!.status, 'falhou')
    await assert.rejects(pl.compor(p.uid), /FB/)
    assert.deepEqual(await pl.expandir(p.uid), { FA: 'ok', FB: 'ok', FC: 'ok' })
    assert.deepEqual(f.chamadas, ['mapa', 'FA', 'FB', 'FC', 'FB'])
  })

  it('cancelamento interrompe a sequência; retomar continua do ponto', async () => {
    const f = motorFalso({ segurar: 'FB' })
    const { pl } = await novo(f.motor)
    const p = await pl.criar({ topicId: 3, dados: {}, versoes })
    const mp = await pl.gerarMapa(p.uid)
    await pl.aprovarMapa(p.uid, mp.conteudoSha!)
    const corrida = pl.expandir(p.uid)
    while (!f.chamadas.includes('FB')) await new Promise((r) => setImmediate(r))
    await pl.cancelar(p.uid)
    assert.deepEqual(await corrida, { FA: 'ok', FB: 'cancelada' })
    assert.ok(!f.chamadas.includes('FC'))
    const g = motorFalso()
    ;(pl as unknown as { motor: unknown }).motor = g.motor
    assert.deepEqual(await pl.expandir(p.uid), { FA: 'ok', FB: 'ok', FC: 'ok' })
    assert.deepEqual(g.chamadas, ['FB', 'FC'])
  })

  it('regeneração seletiva: só a fase pedida; a anterior fica descartada; composição invalidada', async () => {
    const f = motorFalso()
    const { pl, a } = await novo(f.motor)
    const p = await pl.criar({ topicId: 4, dados: {}, versoes })
    const mp = await pl.gerarMapa(p.uid)
    await pl.aprovarMapa(p.uid, mp.conteudoSha!)
    await pl.expandir(p.uid)
    await pl.compor(p.uid)
    const antes = (await a.lerPlano(p.uid))!.atual.fases.FB
    // a nova geração da fase difere da anterior (pendência nova)
    const expandir = f.motor.expandir
    f.motor.expandir = async (e, s) => (e.contrato.id === 'FB' ? JSON.stringify({ ...expansoes().FB, pendencias: ['nova pendência'] }) : expandir(e, s))
    await pl.expandir(p.uid, { fases: ['FB'], forcar: true })
    assert.deepEqual(f.chamadas, ['mapa', 'FA', 'FB', 'FC'])
    assert.equal((await a.lerParte(antes))!.status, 'descartada')
    const est = await pl.progresso(p.uid)
    assert.equal(est.etapas.find((e) => e.etapa === 'fase:FB')!.status, 'concluida')
    assert.equal(est.etapas.find((e) => e.etapa === 'fase:FA')!.status, 'concluida')
    assert.equal(est.etapas.find((e) => e.etapa === 'composicao')!.status, 'pendente', 'composição anterior invalidada')
    const c = await pl.compor(p.uid)
    assert.deepEqual(JSON.parse(c.conteudo!).manifesto.pendencias, [{ fase: 'FB', texto: 'nova pendência' }])
  })

  it('invalidação: mapa novo aprovado invalida só fases cujo contrato (ou o que recebem) mudou', async () => {
    const f = motorFalso()
    const { pl } = await novo(f.motor)
    const p = await pl.criar({ topicId: 5, dados: {}, versoes })
    const mp = await pl.gerarMapa(p.uid)
    await pl.aprovarMapa(p.uid, mp.conteudoSha!)
    await pl.expandir(p.uid)
    await pl.compor(p.uid)
    const m2 = mapa()
    m2.inventario.find((k) => k.id === 'K12')!.descricao = 'aplicação revista' // K12 é de FB e recebido por FC
    const novoMapa = await pl.substituirMapa(p.uid, JSON.stringify(m2))
    assert.equal(novoMapa.status, 'ok')
    assert.equal((await pl.progresso(p.uid)).etapas.find((e) => e.etapa === 'aprovacao-mapa')!.status, 'pendente')
    const r = await pl.aprovarMapa(p.uid, novoMapa.conteudoSha!)
    assert.deepEqual(r, { invalidadas: ['FB', 'FC'], vigentes: ['FA'] })
    const pr = await pl.progresso(p.uid)
    assert.equal(pr.etapas.find((e) => e.etapa === 'composicao')!.status, 'pendente')
    await pl.expandir(p.uid)
    assert.deepEqual(f.chamadas, ['mapa', 'FA', 'FB', 'FC', 'FB', 'FC'])
    assert.equal((await pl.compor(p.uid)).status, 'ok')
  })

  it('aprovação exige o hash exibido; mapa inválido não é aprovável', async () => {
    const f = motorFalso()
    const { pl } = await novo(f.motor)
    const p = await pl.criar({ topicId: 6, dados: {}, versoes })
    const mp = await pl.gerarMapa(p.uid)
    await assert.rejects(pl.aprovarMapa(p.uid, 'outro'), /mudou/)
    const ruim = mapa()
    ruim.inventario[1].base = []
    const inv = await pl.substituirMapa(p.uid, JSON.stringify(ruim))
    assert.equal(inv.status, 'invalida')
    await assert.rejects(pl.aprovarMapa(p.uid, inv.conteudoSha!), /mapa válido/)
    assert.equal((await pl.progresso(p.uid)).etapas.find((e) => e.etapa === 'validacao-mapa')!.status, 'invalida')
    void mp
  })
})

describe('planejamento · ajustes finais (ensina+aplica, prioridade, marcos, entregas)', () => {
  const ctx = async () => ({ ...(await expMod()), ...(await mapaMod()) })
  const marcosMapa = (m: MapaPlanner) => m.fases.flatMap((f) => f.marcosPraticos.map((x) => ({ id: x.id, fase: f.id })))
  const regras = (v: { problemas: { nivel: string; regra: string }[] }): Set<string> => new Set(v.problemas.filter((p) => p.nivel === 'erro').map((p) => p.regra))

  it('aula ensina e aplica o mesmo conhecimento na sessão (inclusive base de um aplicar); workshop não', async () => {
    const { validarExpansao, contratoDaFase } = await ctx()
    const e = expansoes().FB
    e.unidades[1].conhecimentos = { ensina: ['K10', 'K11'], retoma: [], apresenta: ['K20'], aplica: ['K11', 'K12'] }
    e.unidades[2].conhecimentos = { ensina: [], retoma: ['K10', 'K11'], apresenta: [], aplica: ['K12'] }
    e.entregas[2].unidades = ['U03']
    assert.deepEqual([...regras(validarExpansao(e, contratoDaFase(mapa(), 'FB'), mapa().inventario, marcosMapa(mapa())))], [])
    const w = expansoes().FB
    w.unidades.splice(1, 1, U('U02', { tipo: 'workshop', preRequisitos: ['U01'] }, { ensina: ['K10', 'K11'], aplica: ['K11'] }))
    assert.ok(regras(validarExpansao(w, contratoDaFase(mapa(), 'FB'), mapa().inventario, marcosMapa(mapa()))).has('workshop-introduz-essencial'))
  })

  it('prioridade transitiva: essencial com base dispensável; unidade essencial que requer conhecimento recomendado; entrega essencial em unidade opcional', async () => {
    const { validarMapa, validarExpansao, contratoDaFase } = await ctx()
    const m = mapa()
    m.inventario.find((k) => k.id === 'K11')!.prioridade = 'recomendado'
    assert.ok(validarMapa(m).some((p) => p.regra === 'essencial-com-base-dispensavel' && /K12.*K11/.test(p.mensagem)))
    const m2 = mapa()
    m2.inventario.find((k) => k.id === 'K10')!.prioridade = 'recomendado'
    m2.inventario.find((k) => k.id === 'K12')!.base = ['K11', 'K01']
    assert.ok(regras(validarExpansao(expansoes().FC, contratoDaFase(m2, 'FC'), m2.inventario, marcosMapa(m2))).has('essencial-requer-dispensavel'))
    const e = expansoes().FB
    e.unidades[1].prioridade = 'opcional'
    e.unidades[2].preRequisitos = ['U01']
    assert.ok(regras(validarExpansao(e, contratoDaFase(mapa(), 'FB'), mapa().inventario, marcosMapa(mapa()))).has('entrega-essencial-opcional'))
  })

  it('marcos: cobertura derivada; inexistente, de outra fase, sem base e não realizado são detectados', async () => {
    const { validarExpansao, contratoDaFase } = await ctx()
    const ok = validarExpansao(expansoes().FB, contratoDaFase(mapa(), 'FB'), mapa().inventario, marcosMapa(mapa()))
    assert.deepEqual(ok.cobertura.marcos, [{ marco: 'M01', unidades: ['U03'] }])
    const m = mapa()
    m.fases[2].marcosPraticos.push({ id: 'M02', descricao: 'x', autonomia: 'independente', evidencia: 'analise', integra: ['K20'], recursos: '' })
    const e = expansoes().FB
    e.unidades[2].marcos = []
    e.unidades[0].marcos = ['M01', 'M02', 'M99']
    const r = regras(validarExpansao(e, contratoDaFase(m, 'FB'), m.inventario, marcosMapa(m)))
    for (const x of ['marco-sem-base', 'marco-de-outra-fase', 'marco-inexistente']) assert.ok(r.has(x), x)
    const e2 = expansoes().FB
    e2.unidades[2].marcos = []
    assert.ok(regras(validarExpansao(e2, contratoDaFase(mapa(), 'FB'), mapa().inventario, marcosMapa(mapa()))).has('marco-nao-realizado'))
    e2.propostasDeRevisaoDoMapa = [{ tipo: 'outro', conhecimentos: [], descricao: 'M01 cabe melhor em FC', justificativa: 'j' }]
    assert.ok(!regras(validarExpansao(e2, contratoDaFase(mapa(), 'FB'), mapa().inventario, marcosMapa(mapa()))).has('marco-nao-realizado'))
  })

  it('entregas: aplicar exige unidade que aplica, com a base ligada por pré-requisitos; requisito só apresentado é recusado na composição', async () => {
    const { validarExpansao, contratoDaFase } = await ctx()
    const e = expansoes().FB
    e.entregas[2].unidades = ['U02']
    e.unidades[1].conhecimentos.aplica = ['K12']
    e.unidades[1].conhecimentos.ensina = ['K10', 'K11']
    const r = regras(validarExpansao(e, contratoDaFase(mapa(), 'FB'), mapa().inventario, marcosMapa(mapa())))
    assert.ok(!r.has('entrega-sem-aplicacao'))
    const e2 = expansoes().FB
    e2.unidades[2].preRequisitos = []
    assert.ok(regras(validarExpansao(e2, contratoDaFase(mapa(), 'FB'), mapa().inventario, marcosMapa(mapa()))).has('entrega-base-sem-dependencia'))
    const e3 = expansoes().FB
    e3.unidades[2].conhecimentos.aplica = []
    e3.unidades[2].conhecimentos.retoma = ['K10', 'K11']
    assert.ok(regras(validarExpansao(e3, contratoDaFase(mapa(), 'FB'), mapa().inventario, marcosMapa(mapa()))).has('entrega-sem-aplicacao'))
    const { comporCurriculo } = await comporMod()
    const m = mapa()
    m.fases[2].recebe.push('K02')
    m.inventario.find((k) => k.id === 'K02')!.tratamento = 'apresentar'
    m.inventario.find((k) => k.id === 'K02')!.base = []
    const ex = expansoes()
    ex.FA.unidades[1].conhecimentos = { ensina: [], retoma: ['K01'], apresenta: ['K02'], aplica: [] }
    ex.FA.entregas = [ex.FA.entregas[0]]
    ex.FC.unidades[0].requisitosDeOutrasFases.push('K02')
    ex.FC.unidades[0].conhecimentos.retoma.push('K02')
    assert.ok(comporCurriculo(m, ex).problemas.some((p) => p.regra === 'requisito-apenas-apresentado'))
  })

  it('última fase: sem fases posteriores, entregas vazias não são problema; nas outras continuam exigidas', async () => {
    const { validarExpansao, contratoDaFase } = await ctx()
    const { ehUltimaFase } = await mapaMod()
    const m = mapa()
    const ultima = m.fases[m.fases.length - 1].id
    assert.equal(ehUltimaFase(m, ultima), true)
    assert.equal(ehUltimaFase(m, m.fases[0].id), false)
    const e = expansoes()[ultima]
    e.entregas = []
    assert.ok(!regras(validarExpansao(e, contratoDaFase(m, ultima), m.inventario, marcosMapa(m), true)).has('entrega-ausente'))
    assert.ok(regras(validarExpansao(e, contratoDaFase(m, ultima), m.inventario, marcosMapa(m), false)).has('entrega-ausente'), 'sem a marca de última fase a regra vale')
    const fb = expansoes().FB
    fb.entregas = []
    assert.ok(regras(validarExpansao(fb, contratoDaFase(m, 'FB'), m.inventario, marcosMapa(m), ehUltimaFase(m, 'FB'))).has('entrega-ausente'))
    const ex = expansoes()
    ex[ultima].entregas = []
    const { comporCurriculo } = await comporMod()
    assert.ok(!comporCurriculo(m, ex).problemas.some((p) => p.regra === 'entrega-ausente'), 'composição aceita a última fase sem entregas')
  })
})

describe('planejamento · impacto de mudanças (sem regenerar tudo)', () => {
  it('distingue regenerar, compatível, revalidar e dependência quebrada; composição a refazer', async () => {
    const { analisarImpacto } = await import('../v2/planejamento/impacto')
    const { comporCurriculo } = await comporMod()
    const { contratoDaFase, shaContrato } = await mapaMod()
    const m = mapa()
    const ex = expansoes()
    const vig = (e: Record<string, ExpansaoFase>, mm = m) => Object.fromEntries(mm.fases.map((f) => [f.id, { expansao: e[f.id], contratoSha: shaContrato(contratoDaFase(mm, f.id)) }]))
    const comp = comporCurriculo(m, ex)
    const base = analisarImpacto(m, vig(ex), comp.manifesto)
    assert.deepEqual(base.fases.map((f) => f.situacao), ['compativel', 'compativel', 'compativel'])
    assert.equal(base.composicao, 'vigente')
    // FB regenerada: K10 passa a ser entregue só por U02 → FC precisa de revalidação, não de nova chamada
    const ex2 = expansoes()
    ex2.FB.entregas[0].unidades = ['U02']
    const i2 = analisarImpacto(m, vig(ex2), comp.manifesto)
    assert.deepEqual(i2.fases.map((f) => f.situacao), ['compativel', 'compativel', 'revalidar'])
    assert.equal(i2.composicao, 'refazer')
    assert.match(i2.fases[2].motivos[0], /K10: entrega de FB mudou/)
    // FB deixa de entregar K12 → FC com dependência quebrada (nada é regenerado sozinho)
    const ex3 = expansoes()
    ex3.FB.entregas = ex3.FB.entregas.filter((e) => e.conhecimento !== 'K12')
    assert.equal(analisarImpacto(m, vig(ex3), comp.manifesto).fases[2].situacao, 'dependencia-quebrada')
    // K01 muda: contrato de FA e de FB (que o recebe) mudam; FC não é regenerada, aguarda FB
    const m4 = mapa()
    m4.inventario[0].descricao = 'nova'
    const i4 = analisarImpacto(m4, { ...vig(ex), FA: { expansao: ex.FA, contratoSha: 'antigo' } }, comp.manifesto)
    assert.deepEqual(i4.fases.map((f) => f.situacao), ['regenerar', 'regenerar', 'aguarda-fornecedor'], 'FB recebe K01 (mudou) → regenerar; FC só aguarda FB')
    assert.ok(i4.motivosComposicao.includes('o mapa mudou'))
  })
})

describe('planejamento · propostas de revisão do mapa (classificação determinística)', () => {
  it('bloqueante quando encobre lacuna (marco sem unidade, conhecimento sem cobertura); complementar para conteúdo novo ou não essencial; melhoria no resto', async () => {
    const { classificarPropostas, bloqueiaComposicao } = await import('../v2/planejamento/propostas')
    const m = await mapaMod()
    const c = m.contratoDaFase(mapa(), 'FB')
    const v = { problemas: [{ nivel: 'aviso' as const, regra: 'marco-nao-realizado', onde: '', mensagem: 'marco M01 sem unidade que o realize (há proposta de revisão do mapa)' }], cobertura: { nota: '', ensino: [], aplicacao: [], apresentacao: [], retomada: [], marcos: [], naoCobertos: [{ conhecimento: 'K11', prioridade: 'essencial' as const, tratamento: 'aprofundar' as const, declarado: true, justificativa: 'j' }], dependenciasNaoSatisfeitas: [] } }
    const exp = { ...expansoes().FB, propostasDeRevisaoDoMapa: [
      { tipo: 'mover-conhecimento', conhecimentos: ['K12'], descricao: 'mover M01 para FC', justificativa: 'j' },
      { tipo: 'dividir-conhecimento', conhecimentos: ['K11'], descricao: 'dividir', justificativa: 'j' },
      { tipo: 'incluir-conhecimento', conhecimentos: [], descricao: 'incluir tema extra', justificativa: 'j' },
      { tipo: 'ajustar-base', conhecimentos: ['K21'], descricao: 'ajustar', justificativa: 'j' },
      { tipo: 'agrupar-conhecimentos', conhecimentos: ['K10'], descricao: 'agrupar', justificativa: 'j' }
    ] }
    const r = classificarPropostas(exp, v, c, mapa().inventario, { id: 1, uid: 'pp_x', sha: 'a'.repeat(64) })
    assert.deepEqual(r.map((x) => `${x.classe}${x.bloqueio ? `/${x.bloqueio}` : ''}`), ['bloqueante/lacuna', 'bloqueante/lacuna', 'bloqueante/triagem', 'complementar', 'melhoria'], 'conhecimento sem ID nunca é complementar')
    assert.deepEqual(r.map((x) => x.chave), [0, 1, 2, 3, 4].map((i) => `${'a'.repeat(16)}:${i}`))
    const com = (i: number, decisao: 'resolvida' | 'rejeitada' | null) => ({ ...r[i], decisao: decisao && { decisao, nota: null, em: 'x' } })
    assert.equal(bloqueiaComposicao(com(0, null)), true)
    assert.equal(bloqueiaComposicao(com(0, 'rejeitada')), true, 'rejeitar lacuna não a resolve')
    assert.equal(bloqueiaComposicao(com(0, 'resolvida')), false)
    assert.equal(bloqueiaComposicao(com(2, null)), true, 'triagem pendente bloqueia')
    assert.equal(bloqueiaComposicao(com(2, 'rejeitada')), false, 'rejeitar conhecimento novo libera')
    assert.equal(bloqueiaComposicao(com(3, null)), false)
    assert.equal(bloqueiaComposicao(com(4, null)), false)
    // incluir conhecimento NOVO citando um ID inexistente também é triagem (não complementar)
    const x = classificarPropostas({ ...exp, propostasDeRevisaoDoMapa: [{ tipo: 'incluir-conhecimento', conhecimentos: ['K99'], descricao: 'd', justificativa: 'j' }] }, { problemas: [], cobertura: { ...v.cobertura, naoCobertos: [] } }, c, mapa().inventario, { id: 1, uid: 'pp_x', sha: 'b'.repeat(64) })
    assert.equal(x[0].bloqueio, 'triagem')
  })
})
