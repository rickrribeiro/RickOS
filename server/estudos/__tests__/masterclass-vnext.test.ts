import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { isolateDb } from './helpers'

/**
 * Masterclass vNext (sem IA): pacote conferido, bases dos prompts com as hashes exigidas, diffs do
 * pacote reproduzindo os derivados, Lesson Author 1.1 serializado em {conteudoMarkdown} pela mesma
 * regra da 1.0, candidatos no catálogo sem trocar a produção, e os demais prompts intactos.
 */
isolateDb('estudos-masterclass-vnext')

/* eslint-disable @typescript-eslint/consistent-type-imports */
const RAIZ = path.resolve(__dirname, '../../..')
const sha = (b: Buffer | string): string => crypto.createHash('sha256').update(b).digest('hex')
const ler = (rel: string): string => fs.readFileSync(path.join(RAIZ, rel), 'utf8')
const PAC = 'server/estudos/lab/r3/pacote-masterclass-vnext'
const BASE_ARQ = 'server/estudos/lab/r3/derivados/curriculum-architect-v1.1/curriculum-architect.v1.1.md'
const BASE_AULA = 'server/estudos/lab/prompts/v1-externo/aula-completa.v1.md'
const JSON11 = 'server/estudos/lab/r3/derivados/aula-completa-v1.1-json'

/** Aplica um diff unificado (só hunks com contexto exato; qualquer divergência é erro). */
function aplicarPatch(base: string, patch: string): string {
  const linhas = base.split('\n')
  const out: string[] = []
  let pos = 0
  const hunks = patch.split('\n@@ ').slice(1)
  for (const h of hunks) {
    const m = /^-(\d+)(?:,\d+)? \+\d+(?:,\d+)? @@/.exec(h)
    if (!m) throw new Error('hunk inválido')
    const inicio = Number(m[1]) - 1
    while (pos < inicio) out.push(linhas[pos++])
    const corpo = h.split('\n').slice(1)
    for (const l of corpo) {
      if (l === '' && corpo.indexOf(l) === corpo.length - 1) continue
      const tipo = l[0]
      const texto = l.slice(1)
      if (tipo === ' ' || tipo === '-') {
        if (linhas[pos] !== texto) throw new Error(`contexto não confere na linha ${pos + 1}: ${texto}`)
        if (tipo === ' ') out.push(texto)
        pos++
      } else if (tipo === '+') out.push(texto)
      else if (tipo === '\\') continue
    }
  }
  while (pos < linhas.length) out.push(linhas[pos++])
  return out.join('\n')
}

const imp = async () => ({
  pac: await import('../lab/r3/pacote'),
  ext: await import('../../../shared/prompts/estudos/v2/externos.gerado'),
  base: await import('../../../shared/prompts/estudos/v2/base'),
  ex: await import('../v2/executor'),
  cat: await import('../../../shared/prompts/catalogo'),
  gw: await import('../../ia/gateway')
})

describe('masterclass vNext · pacote e prompts candidatos', () => {
  it('pacote espelhado confere com o SHA256SUMS (sem extras)', async () => {
    const { pac } = await imp()
    const c = pac.conferirPacote(pac.DIR_PACOTE_MASTERCLASS)
    assert.ok(c.ok, JSON.stringify(c.arquivos.filter((a) => !a.ok)))
    assert.equal(c.arquivos.length, 10)
  })

  it('as bases têm as hashes que o pacote exige (Architect 1.1 e Lesson 1.0)', () => {
    assert.equal(sha(fs.readFileSync(path.join(RAIZ, BASE_ARQ))), '1c5d669aeac87d14f1f1bc3303452efb9920725c1d123f35c137c4b8699d1d20')
    assert.equal(sha(fs.readFileSync(path.join(RAIZ, BASE_AULA))), '694500e8d50adc5c9bead5823301e91392ea70886ab388b9ed622cce1ef830e7')
  })

  it('os diffs do pacote aplicados às bases reproduzem os derivados byte a byte', () => {
    assert.equal(aplicarPatch(ler(BASE_ARQ), ler(`${PAC}/diffs/curriculum-architect.v1.2.patch`)), ler(`${PAC}/prompts/curriculum-architect.v1.2.md`))
    assert.equal(aplicarPatch(ler(BASE_AULA), ler(`${PAC}/diffs/aula-completa.v1.1.patch`)), ler(`${PAC}/prompts/aula-completa.v1.1.md`))
  })

  it('Lesson Author 1.1-json = 1.1 com a MESMA troca de serialização que gerou a 1.0-json', () => {
    const regra = (base: string, de: string, para: string): string =>
      base
        .replace(`version: "${de}"\noutput: markdown\n`, `version: "${para}"\noutput: json\n`)
        .replace('Retorne exclusivamente a aula em Markdown livre, começando pelo título. Não retorne JSON,', 'Retorne exclusivamente um objeto JSON com um único campo, `conteudoMarkdown`, cujo valor é a aula em Markdown livre, começando pelo título. Não inclua outros campos,')
    assert.equal(regra(ler(BASE_AULA), '1.0.0', '1.0.0-json.1'), ler('server/estudos/lab/prompts/v1-externo-json/aula-completa.v1-json.md'), 'a regra reproduz a derivação antiga')
    assert.equal(regra(ler(`${PAC}/prompts/aula-completa.v1.1.md`), '1.1.0', '1.1.0-json.1'), ler(`${JSON11}/aula-completa.v1.1-json.md`))
    const man = JSON.parse(ler(`${JSON11}/manifesto.json`)) as { sha256: string; derivadoDe: { sha256: string }; diff: { sha256: string } }
    assert.equal(man.sha256, sha(fs.readFileSync(path.join(RAIZ, JSON11, 'aula-completa.v1.1-json.md'))))
    assert.equal(man.derivadoDe.sha256, sha(fs.readFileSync(path.join(RAIZ, PAC, 'prompts/aula-completa.v1.1.md'))))
    assert.equal(man.diff.sha256, sha(fs.readFileSync(path.join(RAIZ, JSON11, 'aula-completa.v1.1-json.diff'))))
  })

  it('mesmas variáveis e blocos; contratos e demais prompts intactos', async () => {
    const { ext } = await imp()
    const P = ext.PROMPTS_EXTERNOS
    assert.deepEqual(P['curriculum-architect.v1.2'].variaveis, P['curriculum-architect.v1.1'].variaveis)
    assert.deepEqual(P['curriculum-architect.v1.2'].blocos, P['curriculum-architect.v1.1'].blocos)
    for (const id of ['aula-completa.v1.1-json', 'aula-completa.v1.1', 'aula-completa.v1'] as const) {
      assert.deepEqual(P[id].variaveis, P['aula-completa.v1-json'].variaveis, id)
      assert.deepEqual(P[id].blocos, P['aula-completa.v1-json'].blocos, id)
    }
    assert.equal(P['curriculum-architect.v1.1'].sha256, '1c5d669aeac87d14f1f1bc3303452efb9920725c1d123f35c137c4b8699d1d20')
    assert.equal(P['aula-completa.v1-json'].sha256, '6b127b5dc27d5081faefa5d6c39821912971b74c145e2722f24076c854a4878c')
    assert.equal(P['aula-completa.v1.1'].meta.output, 'markdown')
    assert.equal(P['aula-completa.v1.1-json'].meta.output, 'json')
    // Practice Designer, Reviewer, Tutor etc. não mudaram nesta etapa
    for (const [id, fonte] of [['material-pratica.v1', 'server/estudos/lab/prompts/v1-externo/material-pratica.v1.md'], ['technical-reviewer.v1', 'server/estudos/lab/r3/pacote-f8/prompts/technical-reviewer.v1.md'], ['interactive-tutor.v1', 'server/estudos/lab/r3/pacote-f8/prompts/interactive-tutor.v1.md'], ['curriculum-reviewer.v1', 'server/estudos/lab/r3/pacote/prompts/curriculum-reviewer.v1.md']] as const)
      assert.equal(P[id].sha256, sha(fs.readFileSync(path.join(RAIZ, fonte))), id)
  })

  it('produção segue padrão; candidatos só por escolha (catálogo com motor/modelo/effort próprios)', async () => {
    const { ex, cat } = await imp()
    assert.deepEqual(Object.keys(ex.VERSOES_PROMPT_V2.arquiteto)[0], '1.1')
    assert.deepEqual(Object.keys(ex.VERSOES_PROMPT_V2.aula)[0], '1.0')
    assert.equal(ex.VERSOES_PROMPT_V2.arquiteto['1.1'].chamada, ex.CHAMADAS_V2.arquiteto)
    assert.equal(ex.VERSOES_PROMPT_V2.aula['1.0'].chamada, ex.CHAMADAS_V2.aula)
    const c = cat.DEFINICOES
    assert.equal(c['estudos.v2.aulaV11'].motor, 'codex')
    assert.equal(c['estudos.v2.aulaV11'].modelo.setting, 'study_v2_aula_v11_model')
    assert.equal(c['estudos.v2.aulaV11'].effort?.setting, 'study_v2_aula_v11_effort')
    assert.equal(c['estudos.v2.aulaV11'].effort?.padrao, 'medium')
    assert.equal(c['estudos.v2.arquitetoV12'].modelo.setting, c['estudos.v2.arquiteto'].modelo.setting)
  })

  it('a fixture do pacote monta o prompt da 1.1 com o envelope JSON e os recursos visuais', async () => {
    const { gw } = await imp()
    const fixture = JSON.parse(ler(`${PAC}/referencia/fixture-aula.json`)) as Record<string, unknown>
    const m = await gw.montarChamada('estudos.v2.aulaV11', fixture as never)
    assert.ok(m.prompt.includes('Por que Terraform existe?'))
    assert.ok(m.prompt.includes('rickos-lesson-renderer/1'))
    assert.ok(m.prompt.includes('`conteudoMarkdown`'))
    assert.ok(!m.prompt.startsWith('---'), 'frontmatter não vai ao motor')
    const m10 = await gw.montarChamada('estudos.v2.aula', fixture as never)
    assert.ok(!m10.prompt.includes('rickos-lesson-renderer/1'))
  })
})
