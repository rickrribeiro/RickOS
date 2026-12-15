import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, describe, it } from 'node:test'
import { inventario, violacoesDeCanais, type Canais } from '../../scripts/arquitetura/canais'
import { canal, CLASSIFICACAO_DOS_METADADOS, definirContrato, retorno, v, validarArgs, type ClienteDe } from '../../shared/contratos/rpc'
import { contratoEnt } from '../../shared/entretenimentoContrato'

/**
 * GUARDRAIL dos contratos públicos tipados (Fase 3, entrega 3.4; docs/arquitetura/contratos.md).
 * Entretenimento é o módulo convertido; os outros namespaces são legados na baseline-contratos.json (só diminui).
 */
process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-contratos-'))
const ROOT = path.resolve(__dirname, '../..')
const BASELINE = path.join(ROOT, 'scripts/arquitetura/baseline-contratos.json')

type Fn = (e: unknown, ...a: unknown[]) => unknown
const registrar = async (): Promise<Map<string, Fn>> => {
  const { registerEntretenimentoRpc } = await import('../entretenimento/rpc')
  const m = new Map<string, Fn>()
  registerEntretenimentoRpc((c, fn) => m.set(c, fn as Fn))
  return m
}

describe('arquitetura · contratos públicos', () => {
  let handlers: Map<string, Fn>
  before(async () => {
    handlers = await registrar()
  })

  it('o servidor registra exatamente os canais do contrato ent (nem a mais, nem a menos)', () => {
    assert.deepEqual([...handlers.keys()].sort(), Object.keys(contratoEnt.canais).map((k) => `ent:${k}`).sort())
  })

  it('argumento inválido é recusado antes do domínio, com mensagem que não ecoa o valor', async () => {
    const recusa = async (canal: string, args: unknown[], regra: RegExp) => {
      await assert.rejects(Promise.resolve().then(() => handlers.get(canal)!(null, ...args)), (e: Error) => {
        assert.match(e.message, regra)
        assert.ok(!e.message.includes('SEGREDO'), 'a mensagem não repete o valor recebido')
        return true
      })
    }
    await recusa('ent:obter', ['SEGREDO'], /argumento 1: id inválido/)
    await recusa('ent:obter', [0], /id inválido/)
    await recusa('ent:obter', [1, 2], /argumentos demais/)
    await recusa('ent:avancar', [1, 'SEGREDO'], /argumento 2/)
    await recusa('ent:criar', [null], /objeto esperado/)
    await recusa('ent:criar', [{ titulo: 42, tipo: 'filme' }], /campo titulo/)
    await recusa('ent:definirCapa', ['pasta', 1, 'x'], /argumento 1/)
    await recusa('ent:desfazer', ['x'.repeat(201)], /longo demais/)
  })

  it('opcional omitido, undefined ou null chega ao domínio do mesmo jeito', () => {
    const d = contratoEnt.canais.historico
    for (const args of [[], [undefined], [null]]) assert.deepEqual(validarArgs(d, args), { ok: true, args: [] })
    assert.deepEqual(validarArgs(contratoEnt.canais.criar, [{ titulo: 'x', tipo: 'filme' }, undefined]), { ok: true, args: [{ titulo: 'x', tipo: 'filme' }] })
  })

  it('o tipo do cliente sai do contrato (erro de tipo = canal ou argumento errado)', () => {
    const cliente = null as unknown as ClienteDe<typeof contratoEnt.canais>
    const soTipos = () => {
      void cliente.obter(1)
      void cliente.historico()
      void cliente.criar({ titulo: 'x', tipo: 'filme' })
      // @ts-expect-error id é número
      void cliente.obter('1')
      // @ts-expect-error canal que não existe
      void cliente.apagarTudo()
      // @ts-expect-error passo fora da lista
      void cliente.avancar(1, 'livro')
      const r: Promise<number> = cliente.obter(1).then((d) => d.obra.id)
      return r
    }
    assert.equal(typeof soTipos, 'function')
  })

  it('validadores numero, inteiro e anulavel', () => {
    assert.equal(v.numero().validar(2.5).ok, true)
    for (const x of [Number.NaN, Infinity, '1', null]) assert.equal(v.numero().validar(x).ok, false)
    assert.equal(v.inteiro(0, 1).validar(1).ok, true)
    for (const x of [2, -1, 0.5, '1', true]) assert.equal(v.inteiro(0, 1).validar(x).ok, false)
    assert.deepEqual(v.anulavel(v.id()).validar(null), { ok: true, valor: null })
    assert.deepEqual(v.anulavel(v.id()).validar(undefined), { ok: true, valor: null })
    assert.equal(v.anulavel(v.id()).validar(0).ok, false)
    // manterOuLimpar: três estados distintos (ausente = manter, null = limpar)
    assert.deepEqual(v.manterOuLimpar(v.texto()).validar(undefined), { ok: true, valor: undefined })
    assert.deepEqual(v.manterOuLimpar(v.texto()).validar(null), { ok: true, valor: null })
    assert.deepEqual(v.manterOuLimpar(v.texto()).validar('x'), { ok: true, valor: 'x' })
    assert.equal(v.manterOuLimpar(v.texto()).validar(1).ok, false)
    // enumeração numérica: só os números listados (texto com o mesmo dígito não passa)
    assert.deepEqual(v.umNumero([0, 1, 2] as const).validar(2), { ok: true, valor: 2 })
    assert.equal(v.umNumero([0, 1, 2] as const).validar(3).ok, false)
    assert.equal(v.umNumero([0, 1, 2] as const).validar('1').ok, false)
    // objeto com campos obrigatórios e opcionais; chaves extras passam (clientes antigos)
    const nota = v.objetoCom({ projectId: v.id(), title: v.texto(10), body: v.anulavel(v.texto()) }, { id: v.id(), pinned: v.inteiro(0, 1) })
    assert.deepEqual(nota.validar({ projectId: 1, title: 't', body: null, extra: 'x' }), { ok: true, valor: { projectId: 1, title: 't', body: null, extra: 'x' } })
    assert.deepEqual(nota.validar({ projectId: 1, title: 't', body: 'b', id: null, pinned: 1 }), { ok: true, valor: { projectId: 1, title: 't', body: 'b', pinned: 1 } })
    assert.deepEqual(nota.validar({ title: 't', body: null }), { ok: false, erro: 'campo projectId: id inválido' })
    assert.deepEqual(nota.validar({ projectId: 1, title: 't' }), { ok: true, valor: { projectId: 1, title: 't', body: null } }, 'anulável ausente vira null')
    assert.deepEqual(nota.validar({ projectId: 1, title: 't', body: null, pinned: 2 }), { ok: false, erro: 'campo pinned: inteiro fora da faixa' })
    assert.equal(nota.validar([]).ok, false)
    assert.equal(nota.validar({ projectId: 1, title: 'longo demais!', body: null }).ok, false)
    // anulável no meio não é "opcional antes de obrigatório"
    assert.doesNotThrow(() => definirContrato('teste', { x: canal({ tipo: 'consulta', args: [v.anulavel(v.id()), v.id()], retorno: retorno(), agente: { sensibilidade: 'pessoal', efeitos: [], aprovacaoHumana: false, duracaoTipicaMs: 1, conteudo: 'proprio' }, descricao: '' }) }))
  })

  it('definirContrato recusa definições incoerentes (violações plantadas)', () => {
    const leitura = { sensibilidade: 'pessoal', efeitos: [], aprovacaoHumana: false, duracaoTipicaMs: 1, conteudo: 'proprio' } as const
    const escrita = { sensibilidade: 'pessoal', efeitos: ['banco'], aprovacaoHumana: false, duracaoTipicaMs: 1, conteudo: 'proprio' } as const
    const c = (d: Parameters<typeof canal>[0]) => () => definirContrato('teste', { x: d })
    assert.throws(c({ tipo: 'consulta', args: [], retorno: retorno(), agente: escrita, descricao: '' }), /consulta não declara efeitos/)
    assert.throws(c({ tipo: 'comando', args: [], retorno: retorno(), agente: leitura, descricao: '' }), /comando sem efeitos/)
    assert.throws(c({ tipo: 'comando', args: [], retorno: retorno(), agente: { ...escrita, efeitos: ['ia'] }, descricao: '' }), /aprovação humana/)
    assert.throws(c({ tipo: 'consulta', args: [v.opcional(v.id()), v.id()], retorno: retorno(), agente: leitura, descricao: '' }), /obrigatório depois de opcional/)
    assert.throws(() => definirContrato('Ruim:ns', {}), /namespace/)
  })

  it('o contrato ent é coerente: comandos destrutivos e IA pedem aprovação humana', () => {
    for (const k of ['excluir', 'excluirFranquia', 'importar', 'verificar'] as const) assert.equal(contratoEnt.canais[k].agente.aprovacaoHumana, true, k)
    assert.deepEqual(Object.entries(contratoEnt.canais).filter(([, d]) => d.agente.efeitos.includes('ia')).map(([k]) => k), ['verificar'])
  })

  it('conteúdo externo/não confiável declarado: no ent, só o que vem do Radar (web/IA) e a prévia do arquivo importado', () => {
    assert.deepEqual(Object.entries(contratoEnt.canais).filter(([, d]) => d.agente.conteudo === 'externo').map(([k]) => k).sort(), ['importarPrevia', 'novidades', 'radarEstado'])
  })

  it('todo campo usado nos contratos está classificado (verificado × declarativo × reservado)', () => {
    const usados = new Set<string>()
    for (const d of Object.values(contratoEnt.canais)) {
      for (const k of Object.keys(d)) if (k !== 'agente') usados.add(k)
      for (const k of Object.keys(d.agente)) usados.add(`agente.${k}`)
    }
    const classificados = new Set(Object.keys(CLASSIFICACAO_DOS_METADADOS))
    assert.deepEqual([...usados].filter((k) => !classificados.has(k)), [])
    // só o que é imposto ou testado é 'verificado', e diz onde
    for (const [k, c] of Object.entries(CLASSIFICACAO_DOS_METADADOS)) if (c.classe === 'verificado') assert.ok(c.como.length > 10, k)
    assert.equal(CLASSIFICACAO_DOS_METADADOS['agente.aprovacaoHumana'].classe, 'reservado', 'aprovação humana não é imposta por ninguém ainda')
  })

  it('nenhuma inconsistência nova de canais (baseline só diminui)', () => {
    const baseline = new Set<string>(JSON.parse(fs.readFileSync(BASELINE, 'utf8')))
    const atuais = violacoesDeCanais(inventario(ROOT))
    assert.deepEqual(atuais.filter((k) => !baseline.has(k)), [], 'namespace novo precisa de contrato (shared/contratos/rpc.ts); canal de contrato não se registra à mão')
    assert.deepEqual([...baseline].filter((k) => !atuais.includes(k)), [], 'entrada morta na baseline-contratos.json: apague a linha')
  })

  it('as regras de canais pegam violações plantadas', () => {
    const c: Canais = {
      registrados: new Map([['velho:a', ['server/rpc.ts']], ['ent:extra', ['server/rpc.ts']]]),
      nsDinamicosServidor: new Set(),
      chamados: new Map([['velho:b', ['src/x.ts']], ['ent:listar', ['src/y.ts']]]),
      nsDinamicosFront: new Set(),
      contratos: new Map([['ent', 'shared/entretenimentoContrato.ts']])
    }
    assert.deepEqual(violacoesDeCanais(c), [
      'chamada-sem-handler | velho:b (src/x.ts)',
      'contrato-com-canal-solto | ent:extra (server/rpc.ts)',
      'contrato-com-canal-solto | ent:listar (src/y.ts)',
      'sem-contrato | velho'
    ])
  })
})
