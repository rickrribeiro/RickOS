import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { isolateDb } from './helpers'

/**
 * Lesson Author de produção (sem IA): V1.1-json no app (Markdown enriquecido em {conteudoMarkdown}) e V1.1
 * Markdown para a autoria externa, as versões únicas. A V1.1-json é a V1.1 com a mesma troca de serialização
 * que gerou a antiga V1.0-json; as versões aposentadas (V1 e V1.0-json) ficam registradas na proveniência,
 * com o commit e o caminho no Git. Catálogo com motor/modelo/effort próprios e alternativa ChatGPT.
 */
isolateDb('estudos-masterclass-vnext')

/* eslint-disable @typescript-eslint/consistent-type-imports */
const RAIZ = path.resolve(__dirname, '../../..')
const sha = (b: Buffer | string): string => crypto.createHash('sha256').update(b).digest('hex')
const ler = (rel: string): string => fs.readFileSync(path.join(RAIZ, rel), 'utf8')
const FONTES = 'shared/prompts/estudos/v2/fontes'
const PR = `${FONTES}/prompts`

type Entrada = { situacao: string; sha256: string; arquivo?: string; derivadoDe?: { id: string; sha256: string }; commit?: string; caminhoNoCommit?: string; substituidaPor?: string; laboratorio?: { arquivo: string } | null }
const prov = (): Record<string, Entrada> => (JSON.parse(ler(`${FONTES}/PROVENIENCIA.json`)) as { prompts: Record<string, Entrada> }).prompts

const imp = async () => ({
  ext: await import('../../../shared/prompts/estudos/v2/externos.gerado'),
  ex: await import('../v2/executor'),
  cat: await import('../../../shared/prompts/catalogo'),
  gw: await import('../../ia/gateway'),
  autoria: await import('../../../shared/autoriaExterna')
})

describe('Lesson Author · versões de produção', () => {
  it('V1.1-json = V1.1 com a MESMA troca de serialização da V1.0-json; hashes vigentes intactos', () => {
    const regra = (base: string, de: string, para: string): string =>
      base
        .replace(`version: "${de}"\noutput: markdown\n`, `version: "${para}"\noutput: json\n`)
        .replace('Retorne exclusivamente a aula em Markdown livre, começando pelo título. Não retorne JSON,', 'Retorne exclusivamente um objeto JSON com um único campo, `conteudoMarkdown`, cujo valor é a aula em Markdown livre, começando pelo título. Não inclua outros campos,')
    assert.equal(regra(ler(`${PR}/aula-completa.v1.1.md`), '1.1.0', '1.1.0-json.1'), ler(`${PR}/aula-completa.v1.1-json.md`))
    const p = prov()
    assert.equal(p['aula-completa.v1.1-json'].sha256, sha(fs.readFileSync(path.join(RAIZ, PR, 'aula-completa.v1.1-json.md'))))
    assert.equal(p['aula-completa.v1.1-json'].derivadoDe?.sha256, p['aula-completa.v1.1'].sha256)
    assert.equal(p['aula-completa.v1.1'].sha256, 'ac89179922bd0245762d7116ae73a578133a8465c02bc630c64c5d1e7831a682')
  })

  it('versões aposentadas: fora da produção, com commit, caminho, substituta e cópia do laboratório conferida', async () => {
    const { ext } = await imp()
    const p = prov()
    for (const [id, nova] of [['aula-completa.v1-json', 'aula-completa.v1.1-json'], ['aula-completa.v1', 'aula-completa.v1.1']] as const) {
      const e = p[id]
      assert.equal(e.situacao, 'aposentada', id)
      assert.equal(e.substituidaPor, nova)
      assert.match(e.commit!, /^[0-9a-f]{40}$/)
      assert.ok(e.caminhoNoCommit!.startsWith(`${FONTES}/prompts/`))
      assert.ok(!(id in ext.PROMPTS_EXTERNOS), `${id} fora do módulo gerado`)
      assert.ok(!fs.existsSync(path.join(RAIZ, PR, `${id}.md`)))
      assert.equal(sha(fs.readFileSync(path.join(RAIZ, e.laboratorio!.arquivo))), e.sha256, `${id}: cópia do laboratório = hash histórico`)
    }
    assert.equal(p['aula-completa.v1-json'].sha256, '6b127b5dc27d5081faefa5d6c39821912971b74c145e2722f24076c854a4878c')
  })

  it('produção: aula só na V1.1-json; autoria externa só na V1.1; catálogo com perfil próprio e alternativa ChatGPT', async () => {
    const { ex, cat, autoria, ext } = await imp()
    assert.equal(ex.CHAMADAS_V2.aula, 'estudos.v2.aulaV11')
    assert.equal(ex.PROMPTS_V2.aula, 'aula-completa.v1.1-json')
    assert.equal(autoria.PROMPT_AUTORIA_EXTERNA, 'aula-completa.v1.1')
    assert.ok(!('estudos.v2.aula' in cat.DEFINICOES))
    const c = cat.DEFINICOES['estudos.v2.aulaV11']
    assert.equal(c.motor, 'codex')
    assert.equal(c.modelo.setting, 'study_v2_aula_v11_model')
    assert.equal(c.modelo.padrao, 'gpt-6.2-astra')
    assert.equal(c.effort?.setting, 'study_v2_aula_v11_effort')
    assert.equal(c.effort?.padrao, 'medium')
    assert.ok(c.alternativas?.chatgpt, 'alternativa ChatGPT mantida')
    assert.deepEqual(ext.PROMPTS_EXTERNOS['aula-completa.v1.1'].variaveis, ext.PROMPTS_EXTERNOS['aula-completa.v1.1-json'].variaveis)
    assert.equal(ext.PROMPTS_EXTERNOS['aula-completa.v1.1'].meta.output, 'markdown')
    assert.equal(ext.PROMPTS_EXTERNOS['aula-completa.v1.1-json'].meta.output, 'json')
  })

  it('a fixture monta o prompt da V1.1 com o envelope JSON e os recursos visuais', async () => {
    const { gw } = await imp()
    const fixture = JSON.parse(ler('server/estudos/__tests__/fixtures-v2/aula-v11.fixture.json')) as Record<string, unknown>
    const m = await gw.montarChamada('estudos.v2.aulaV11', fixture as never)
    assert.ok(m.prompt.includes('Por que Terraform existe?'))
    assert.ok(m.prompt.includes('rickos-lesson-renderer/1'))
    assert.ok(m.prompt.includes('`conteudoMarkdown`'))
    assert.ok(!m.prompt.startsWith('---'), 'frontmatter não vai ao motor')
  })
})
