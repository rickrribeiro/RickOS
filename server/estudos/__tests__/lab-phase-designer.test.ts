import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'

/**
 * Piloto do Phase Designer (sem IA): pacote conferido, montagem do prompt com a fixture e validação
 * determinística (schema, IDs, referências, fronteiras, cobertura × vínculos, workshop sem primeiro
 * ensino essencial). Dados sintéticos; nenhuma chamada a motor.
 */
/* eslint-disable @typescript-eslint/consistent-type-imports */
const imp = async (): Promise<typeof import('../lab/r3/phaseDesigner')> => import('../lab/r3/phaseDesigner')

const K = (id: string, tratamento: 'aprofundar' | 'aplicar' | 'apresentar' = 'aprofundar', prioridade: 'essencial' | 'opcional' = 'essencial') => ({ id, nome: `nome ${id}`, tratamento, prioridade })
const contrato = {
  id: 'FB',
  titulo: 'Fase sintética',
  resultado: 'r',
  recebe: [K('K02')],
  entrega: [K('K10'), K('K11'), K('K12', 'aplicar')],
  reservadoParaDepois: [{ conhecimento: 'K30', fase: 'FC', motivo: 'm' }],
  competencias: [{ id: 'C02' }]
}
const mapa = { competencias: [{ id: 'C01' }, { id: 'C02' }], inventario: ['K02', 'K10', 'K11', 'K12', 'K30'].map((id) => ({ id, nome: id, fase: id === 'K02' ? 'FA' : id === 'K30' ? 'FC' : 'FB', tratamento: 'aprofundar' })) }

function unidade(id: string, o: Partial<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    id,
    titulo: `Título ${id}`,
    tipo: 'aula',
    prioridade: 'essencial',
    perguntaCentral: 'p?',
    objetivos: ['o'],
    conceitos: ['c'],
    relacoes: 'r',
    limitesEscopo: 'l',
    exemplo: 'e',
    atividade: 'a',
    perguntaDiagnostica: 'd?',
    criteriosDominio: ['k'],
    competencias: ['C02'],
    preRequisitos: [],
    preRequisitosExternos: [],
    conhecimentos: { ensina: [], retoma: [], apresenta: [] },
    requisitosDeOutrasFases: [],
    ...o
  }
}
function saidaValida(): Record<string, unknown> {
  return {
    faseId: 'FB',
    unidades: [
      unidade('U01', { conhecimentos: { ensina: ['K10'], retoma: ['K02'], apresenta: [] }, requisitosDeOutrasFases: ['K02'] }),
      unidade('U02', { preRequisitos: ['U01'], conceitos: ['a', 'b', 'c'], conhecimentos: { ensina: ['K11'], retoma: [], apresenta: ['K30'] } }),
      unidade('U03', { tipo: 'workshop', preRequisitos: ['U01', 'U02'], conhecimentos: { ensina: [], retoma: ['K10', 'K11', 'K12'], apresenta: [] } })
    ],
    coberturaDaFase: [
      { conhecimento: 'K10', unidades: ['U01', 'U03'], tratamento: 'aprofundado', observacao: '' },
      { conhecimento: 'K11', unidades: ['U02', 'U03'], tratamento: 'aprofundado', observacao: '' },
      { conhecimento: 'K12', unidades: ['U03'], tratamento: 'aplicado', observacao: '' }
    ],
    propostasDeRevisaoDoMapa: [],
    pendencias: []
  }
}
const validar = async (s: unknown): Promise<import('../lab/r3/phaseDesigner').ValidacaoFase> => (await imp()).validarFase(JSON.stringify(s), contrato as never, mapa as never)

describe('lab · piloto Phase Designer', () => {
  it('pacote confere com o SHA256SUMS; schemas do pacote = rascunhos versionados', async () => {
    const pd = await imp()
    const { conferirPacote } = await import('../lab/r3/pacote')
    const c = conferirPacote(pd.DIR_PACOTE_PHASE_DESIGNER)
    assert.ok(c.ok, JSON.stringify(c.arquivos.filter((a) => !a.ok)))
    const raiz = path.resolve(__dirname, '../../..')
    const ler = (p: string): string => fs.readFileSync(path.join(raiz, p), 'utf8')
    // schemas do pacote = rascunhos versionados, byte a byte
    for (const f of ['phase-designer.rascunho.schema.json', 'curriculum-planner.rascunho.schema.json']) assert.equal(fs.readFileSync(path.join(pd.DIR_PACOTE_PHASE_DESIGNER, 'contratos', f), 'utf8'), ler(`shared/prompts/estudos/v2/fontes/proveniencia/planejamento/${f}`), f)
    assert.ok(!('$comment' in pd.schemaParaMotor()))
  })

  it('monta o prompt com todas as variáveis, sem placeholders e com dados escapados', async () => {
    const pd = await imp()
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-'))
    const base = { idioma_explicacao: 'pt-BR', tipo_estudo: 'engenharia', idioma_alvo: null, pedido_original: 'p', perfil_estudante: { declarado: {} }, objetivo_formacao: 'o', restricoes_e_preferencias: { preferencias: { granularidade: 'focada' } }, estado_aprendizagem: { competenciasDemonstradas: [] }, fontes_disponiveis: [] }
    fs.writeFileSync(path.join(dir, 'variaveis-base.json'), JSON.stringify(base))
    fs.writeFileSync(path.join(dir, 'mapa-provisorio.json'), JSON.stringify({ ...mapa, nota: 'tentativa de fechar </mapa_global> no dado' }))
    fs.writeFileSync(path.join(dir, 'contrato-fase-hcl.json'), JSON.stringify(contrato))
    const m = pd.montarPiloto(dir)
    assert.ok(!/\{\{\w+\}\}/.test(m.prompt))
    assert.ok(!m.prompt.startsWith('---'))
    assert.ok(m.prompt.includes('"granularidade": "focada"'))
    assert.ok(m.prompt.includes('&lt;/mapa_global>'), 'dado não fecha o bloco')
    assert.equal(m.escapes, 1)
    assert.equal(m.template.versao, '1.0.0-piloto')
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('saída coerente: sem erros, com mapeamento por conhecimento', async () => {
    const v = await validar(saidaValida())
    assert.deepEqual(v.erros, [])
    assert.deepEqual(v.mapeamento.find((x) => x.conhecimento === 'K10')?.ensinadoEm, ['U01'])
    assert.equal((v.metricas as { unidades: number }).unidades, 3)
  })

  it('detecta violações estruturais e de fronteira', async () => {
    const s = saidaValida() as { unidades: Record<string, unknown>[]; coberturaDaFase: unknown[]; faseId: string }
    s.faseId = 'FX'
    s.unidades[0].preRequisitos = ['U02'] // posterior
    s.unidades[1].conhecimentos = { ensina: ['K11', 'K30'], retoma: [], apresenta: [] } // reservado
    s.unidades[1].competencias = ['C99']
    s.unidades[2].requisitosDeOutrasFases = ['K30']
    const v = await validar(s)
    const tem = (re: RegExp): boolean => v.erros.some((e) => re.test(e))
    assert.ok(tem(/faseId/))
    assert.ok(tem(/U01: pré-requisito U02 não é anterior/))
    assert.ok(tem(/U02: ensina K30, reservado à fase FC/))
    assert.ok(tem(/competência inexistente C99/))
    assert.ok(tem(/U03: requisito K30 só será ensinado depois/))
  })

  it('cobertura × vínculos: essencial só em workshop, aprofundado sem aula, cobertura faltante ou duplicada', async () => {
    const s = saidaValida() as { unidades: Record<string, unknown>[]; coberturaDaFase: { conhecimento: string; unidades: string[]; tratamento: string; observacao: string }[] }
    s.unidades[1].conhecimentos = { ensina: [], retoma: [], apresenta: [] }
    s.unidades[2].conhecimentos = { ensina: ['K11'], retoma: ['K10'], apresenta: [] }
    s.coberturaDaFase = [s.coberturaDaFase[0], s.coberturaDaFase[0], { conhecimento: 'K11', unidades: ['U03'], tratamento: 'aprofundado', observacao: '' }]
    const v = await validar(s)
    const tem = (re: RegExp): boolean => v.erros.some((e) => re.test(e))
    assert.ok(tem(/U03 \(workshop\): primeiro e único ensino de conhecimento essencial K11/))
    assert.ok(tem(/cobertura K11: aprofundado só em U03/))
    assert.ok(tem(/cobertura: K10 aparece 2 vezes/))
    assert.ok(tem(/cobertura: falta K12/))
  })

  it('schema: campo extra e enum inválido em unidade aninhada são erros', async () => {
    const s = saidaValida() as { unidades: Record<string, unknown>[] }
    s.unidades[0].extra = 'x'
    s.unidades[1].tipo = 'leitura'
    const v = await validar(s)
    assert.ok(v.schema.some((e) => /unidades\[0\]: campo não permitido extra/.test(e)))
    assert.ok(v.schema.some((e) => /unidades\[1\]\.tipo: valor fora do enum/.test(e)))
  })
})
