import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { isolateDb } from './helpers'

/**
 * Autoria externa (masterclass vNext, R2) com MOTOR FALSO: exportar o briefing da aula com o mesmo
 * recorte de produção (sem notas, gabaritos, memória), importar como versão nova imutável com
 * proveniência real, nunca sobrescrever, cerca de currículo, e a aula importada funcionando como
 * as geradas (prática da versão escolhida, tutor, revisão técnica, bundle) sem virar evidência.
 */
isolateDb('estudos-v2-autoria-externa')
process.env.RICKOS_ESTUDOS_V2_SEM_DESCOBERTA = '1'
const RAIZ = path.resolve(__dirname, '../../..')
const B = fs.readFileSync(path.join(RAIZ, 'server/estudos/__tests__/fixtures-v2/escopo-curto.curriculo.json'), 'utf8')
const REFERENCIA = fs.readFileSync(path.join(RAIZ, 'server/estudos/lab/r3/pacote-masterclass-vnext/referencia/terraform-introducao.md'), 'utf8')
const AULA_GERADA = `# Aula gerada\n\n${'Mecanismo de identidade explicado pelo motor. '.repeat(20)}`
const PRATICA = `## Preparação e competências\nx\n## Exercícios\n### E-1 — Remoção\nRemova b. O que acontece?\n## Gabarito comentado\n### E-1 — Remoção\nGABARITO-SECRETO: c passa ao índice 1.\n## Flashcards sugeridos\nNenhum.`

/* eslint-disable @typescript-eslint/consistent-type-imports */
let fluxo: typeof import('../v2/fluxo')
let fp: typeof import('../v2/fluxoPratica')
let f8: typeof import('../v2/fluxoF8')
let ex: typeof import('../v2/executor')
let au: typeof import('../v2/autoriaExterna')
let sql: typeof import('../sql')
let bundle: typeof import('../bundle')
const prompts: string[] = []

function responder(prompt: string): string {
  prompts.push(prompt)
  if (prompt.includes('revisar a qualidade de um artefato de ensino')) {
    const versaoId = prompt.match(/"versaoId": "(ar-[0-9a-f]+)"/)![1]
    return JSON.stringify({ versaoId, tipoArtefato: 'aula', veredito: 'aprovavel', justificativa: 'j', achados: [], pontosFortes: [], incertezas: [] })
  }
  if (prompt.includes('<aula_referencia>')) return PRATICA
  if (prompt.includes('conteudoMarkdown')) return JSON.stringify({ conteudoMarkdown: AULA_GERADA })
  return B
}

before(async () => {
  const { definirMotorDeTeste } = await import('../../ia/motores')
  definirMotorDeTeste((motor) => ({ id: motor, executar: async (req) => responder(req.prompt) }))
  fluxo = await import('../v2/fluxo')
  fp = await import('../v2/fluxoPratica')
  f8 = await import('../v2/fluxoF8')
  ex = await import('../v2/executor')
  au = await import('../v2/autoriaExterna')
  sql = await import('../sql')
  bundle = await import('../bundle')
})
after(async () => {
  const { definirMotorDeTeste } = await import('../../ia/motores')
  definirMotorDeTeste(null)
})

async function aguardar(i: import('../v2/executor').InicioV2): Promise<import('../v2/executor').RunV2> {
  assert.equal(i.tipo, 'execucao')
  const id = (i as { run: { id: number } }).run.id
  for (let k = 0; k < 400; k++) {
    const r = await ex.runV2(id)
    if (r.status !== 'running') return r
    await new Promise((ok) => setTimeout(ok, 10))
  }
  throw new Error('não terminou')
}
type Painel = import('../../../shared/estudosV2').PainelV2
const perfil = (): import('../v2/recortes').PerfilV2 => ({ idiomaExplicacao: 'pt-BR', tipoEstudo: 'engenharia', idiomaAlvo: null, pedidoOriginal: 'count', objetivoFormacao: 'revisar', perfil: { declarado: { conhecimentoEspecifico: 'nunca usei', conhecimentosAdjacentes: ['AWS'] }, evidencias: [], hipoteses: [] }, restricoes: { declaradas: [], decisoesReservadas: [] }, fontes: [] })

async function cenario(): Promise<{ topicId: number; curriculoId: number; unitUid: string; diagUid: string | null }> {
  const topicId = await fluxo.criarTopico({ nome: `ext${Math.random()}`, perfil: perfil() })
  const v = await fluxo.importarCurriculo(topicId, B, 'congelado')
  await fluxo.aprovar(topicId, v.id, null, true)
  const p = (await fluxo.painel(topicId)) as Painel
  const u = p.unidades.find((x) => x.localId === 'U02')!
  return { topicId, curriculoId: v.id, unitUid: u.uid, diagUid: p.unidades.find((x) => x.tipo !== 'aula')?.uid ?? null }
}

const importar = (c: { topicId: number; curriculoId: number; unitUid: string }, markdown: string, extra: Partial<Parameters<typeof au.importarAulaExterna>[0]> = {}) =>
  au.importarAulaExterna({ topicId: c.topicId, unitUid: c.unitUid, markdown, origemDeclarada: 'ChatGPT', curriculoIdEsperado: c.curriculoId, briefing: null, ...extra })

describe('v2 · autoria externa da aula', () => {
  it('exportar: mesmo recorte que o Lesson Author recebe, em Markdown puro; sem notas, gabaritos ou memória', async () => {
    const c = await cenario()
    // nota pessoal e prática com gabarito existem no tópico, mas não podem sair
    await aguardar(await fluxo.gerarAula(c.topicId, c.unitUid))
    const aulaId = ((await fluxo.painel(c.topicId)) as Painel).unidades.find((x) => x.uid === c.unitUid)!.materialAtual!.id
    await aguardar(await fp.gerarPratica(c.topicId, aulaId))
    await sql.tx((db) => {
      const no = sql.one<{ id: number }>(db, 'SELECT id FROM study_nodes WHERE topicId = ? AND v2EntityUid = ?', [c.topicId, c.unitUid])!
      sql.exec(db, 'INSERT INTO study_notes (topicId, nodeId, content, updatedAt) VALUES (?, ?, ?, ?)', [c.topicId, no.id, 'NOTA-PRIVADA-DO-ESTUDANTE', new Date().toISOString()])
    })
    const enviadoAoCodex = prompts.find((p) => p.includes('conteudoMarkdown'))!
    const b10 = await au.exportarBriefingAula(c.topicId, c.unitUid, { versao: '1.0' })
    const dados = (p: string): string => p.slice(p.indexOf('<configuracao>'))
    assert.equal(dados(b10.prompt), dados(enviadoAoCodex), 'os dados delimitados são os mesmos da geração interna')
    assert.ok(b10.prompt.includes('Retorne exclusivamente a aula em Markdown livre'), 'versão Markdown puro (sem envelope JSON)')
    for (const proibido of ['NOTA-PRIVADA', 'GABARITO-SECRETO', 'memória pessoal']) assert.ok(!b10.prompt.includes(proibido), proibido)
    const b11 = await au.exportarBriefingAula(c.topicId, c.unitUid)
    assert.equal(b11.meta.promptId, 'aula-completa.v1.1', 'padrão do export: Lesson Author 1.1')
    assert.ok(b11.prompt.includes('rickos-lesson-renderer/1'))
    assert.equal(dados(b11.prompt), dados(b10.prompt))
    assert.equal(b11.meta.curriculoId, c.curriculoId)
    assert.match(b11.meta.briefingSha256, /^[0-9a-f]{64}$/)
    assert.ok(b11.documento.endsWith(b11.prompt) && b11.documento.startsWith('<!--'))
    if (c.diagUid) await assert.rejects(() => au.exportarBriefingAula(c.topicId, c.diagUid!), /tipo aula/)
  })

  it('importar: versão nova com proveniência real (sem modelo/execução inventados); nunca sobrescreve', async () => {
    const c = await cenario()
    const r1 = await importar(c, '```markdown\n' + REFERENCIA + '\n```', { briefing: { promptId: 'aula-completa.v1.1', sha256: 'a'.repeat(64) } })
    assert.equal(r1.virouAtual, true, 'sem versão atual, a primeira vira a atual')
    assert.deepEqual(r1.ajustes, ['cerca-externa'])
    const a1 = await fluxo.abrirArtefato(r1.artifactId, false)
    assert.equal(a1.markdown, REFERENCIA.trim())
    assert.deepEqual({ ...a1.proveniencia, sha256: undefined }, { origem: 'importada', promptId: 'importacao-externa', origemDeclarada: 'ChatGPT', briefing: { promptId: 'aula-completa.v1.1', sha256: 'a'.repeat(64) }, sha256: undefined })
    const row = await sql.read((db) => sql.one<{ runId: number | null; promptId: string; inputHash: string }>(db, 'SELECT runId, promptId, inputHash FROM study_v2_artifacts WHERE id = ?', [r1.artifactId]))!
    assert.deepEqual(row, { runId: null, promptId: 'importacao-externa', inputHash: `externo:${'a'.repeat(64)}` })
    assert.equal(await sql.read((db) => sql.one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM study_v2_runs WHERE topicId = ?', [c.topicId])!.n), 0, 'nenhuma execução inventada')

    const dup = await importar(c, REFERENCIA)
    assert.equal(dup.duplicada, true)
    assert.equal(dup.artifactId, r1.artifactId)

    const r2 = await importar(c, REFERENCIA.replace('Por que Terraform existe?', 'Por que Terraform existe? (v2)'), { origemDeclarada: null })
    assert.equal(r2.versao, 2)
    assert.equal(r2.virouAtual, false, 'com versão atual, a importada espera a escolha explícita')
    const vs = await fluxo.versoesDaUnidade(c.unitUid, 'aula')
    assert.equal(vs.find((v) => v.atual)!.id, r1.artifactId)
    assert.ok(vs.every((v) => v.importada))
    assert.equal((await fluxo.abrirArtefato(r1.artifactId, false)).markdown, REFERENCIA.trim(), 'a versão anterior não mudou')
    await fluxo.selecionarVersao(r2.artifactId)
    assert.equal((await fluxo.versoesDaUnidade(c.unitUid, 'aula')).find((v) => v.atual)!.id, r2.artifactId)
    assert.equal((await fluxo.abrirArtefato(r2.artifactId, false)).proveniencia?.origemDeclarada, null)
  })

  it('recusa: currículo ativo mudou, unidade que não é aula, aula vazia ou curta demais', async () => {
    const c = await cenario()
    await assert.rejects(() => importar(c, REFERENCIA, { curriculoIdEsperado: c.curriculoId + 999 }), /currículo ativo mudou/)
    if (c.diagUid) await assert.rejects(() => importar({ ...c, unitUid: c.diagUid! }, REFERENCIA), /tipo aula/)
    await assert.rejects(() => importar(c, '   '), /Cole ou envie/)
    await assert.rejects(() => importar(c, '# Curta\n\nx'), /não pode ser importada/)
    assert.equal((await fluxo.versoesDaUnidade(c.unitUid, 'aula')).length, 0)
  })

  it('funciona como uma aula gerada: prática da versão escolhida (blocos em texto), tutor e revisão técnica; nada vira evidência', async () => {
    const c = await cenario()
    await aguardar(await fluxo.gerarAula(c.topicId, c.unitUid))
    const imp = await importar(c, REFERENCIA)
    assert.equal(imp.virouAtual, false)
    await fluxo.selecionarVersao(imp.artifactId)
    prompts.length = 0
    const run = await aguardar(await fp.gerarPratica(c.topicId, imp.artifactId))
    assert.equal(run.status, 'ok', run.error ?? '')
    const pp = prompts.find((p) => p.includes('<aula_referencia>'))!
    assert.ok(pp.includes('Por que Terraform existe?'), 'a prática nasce da aula importada')
    assert.ok(!pp.includes(AULA_GERADA.slice(0, 40)), 'e não da gerada')
    assert.ok(pp.includes('[Comparação visual: Duas formas de administrar infraestrutura]') && !pp.includes('```study-block'), 'study-block chega como texto')
    const praticas = await fp.versoesDaPratica((await fluxo.abrirArtefato(imp.artifactId, false)).uid)
    assert.equal(praticas.length, 1)
    const rt = await aguardar(await f8.revisarTecnicamente(c.topicId, imp.artifactId))
    assert.equal(rt.status, 'ok', rt.error ?? '')
    assert.equal((await f8.conversaTutor(imp.artifactId)).mensagens.length, 0)
    const p = (await fluxo.painel(c.topicId)) as Painel
    const un = p.unidades.find((x) => x.uid === c.unitUid)!
    assert.ok(un.criterios.every((k) => k.situacao === 'nao-avaliado'), 'importar não demonstra domínio')
    assert.equal(un.concluida, false)
  })

  it('exportação/restauração do estudo leva a aula importada e a proveniência, sem referência pendurada', async () => {
    const c = await cenario()
    const r = await importar(c, REFERENCIA)
    const uid = await sql.read((db) => sql.one<{ uid: string }>(db, 'SELECT uid FROM study_topics WHERE id = ?', [c.topicId])!.uid)
    const { files } = await bundle.exportAll()
    const dados = JSON.parse(String(files.find((f) => f.path.endsWith('/dados.json') && String(f.content).includes(uid))!.content)) as import('../bundle').TopicData
    const { deleteStudyTopic } = await import('../../database/queries')
    await deleteStudyTopic(c.topicId)
    const novo = (await bundle.restoreTopic(dados))!
    const a = await sql.read((db) => sql.one<{ id: number }>(db, "SELECT id FROM study_v2_artifacts WHERE topicId = ? AND promptId = 'importacao-externa'", [novo]))!
    assert.ok(a)
    const ab = await fluxo.abrirArtefato(a!.id, false)
    assert.equal(ab.proveniencia?.origem, 'importada')
    assert.equal(ab.proveniencia?.origemDeclarada, 'ChatGPT')
    assert.equal(ab.markdown, REFERENCIA.trim())
    assert.ok(r.artifactId)
  })
})
