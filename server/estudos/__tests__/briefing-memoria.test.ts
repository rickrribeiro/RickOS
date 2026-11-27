import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'

/**
 * Isolamento: a Memória Pessoal só ajuda a PREENCHER o briefing do estudo guiado (política
 * `estudos.briefing`, em server/memory). Nenhuma chamada pedagógica (Architect, Reviewer, Lesson
 * Author, Practice/Diagnostic/Workshop Designer, Assessor, Technical Reviewer, Tutor) nem a IA do
 * Estudo livre tem acesso direto: só recebem o perfil que o usuário aprovou.
 */
const RAIZ = path.resolve(__dirname, '../../..')

function arquivos(dir: string): string[] {
  const out: string[] = []
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) {
      if (e.name !== '__tests__' && e.name !== 'node_modules') out.push(...arquivos(p))
    } else if (/\.tsx?$/.test(e.name)) out.push(p)
  }
  return out
}

const MEMORIA = /from ['"][./]*(server\/)?memory\/|from ['"]\.\.\/memory|from ['"]\.\.\/\.\.\/memory|getMemoryContext|getMemoryCandidates|window\.api\.memory/

describe('Estudos × Memória Pessoal: só o briefing, nunca as chamadas pedagógicas', () => {
  it('nenhum arquivo de server/estudos nem dos prompts de Estudos toca a memória', () => {
    const alvos = [...arquivos(path.join(RAIZ, 'server/estudos')), ...arquivos(path.join(RAIZ, 'shared/prompts/estudos'))]
    const tocam = alvos.filter((f) => MEMORIA.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(RAIZ, f))
    assert.deepEqual(tocam, [])
  })

  it('no front de Estudos, só o formulário do estudo guiado chama o briefing', () => {
    const tocam = arquivos(path.join(RAIZ, 'src/modules/estudos'))
      .filter((f) => /window\.api\.memory/.test(fs.readFileSync(f, 'utf8')))
      .map((f) => path.relative(RAIZ, f))
    assert.deepEqual(tocam, ['src/modules/estudos/v2/BriefingMemoria.tsx'])
    const usos = fs.readFileSync(path.join(RAIZ, 'src/modules/estudos/v2/BriefingMemoria.tsx'), 'utf8').match(/window\.api\.memory\.\w+/g) ?? []
    assert.deepEqual([...new Set(usos)].sort(), ['window.api.memory.briefingEstudo', 'window.api.memory.briefingEstudoIa'])
  })

  it('a política estudos.briefing só consome (não produz), sem instruções pessoais e sem sensíveis', async () => {
    const { getPolicy } = await import('../../memory/policy')
    const p = getPolicy('estudos.briefing')!
    assert.equal(p.produce, false)
    assert.ok(p.consume)
    assert.equal(p.consume.instructions, false)
    assert.equal(p.consume.maxSensitivity, 'NORMAL')
    assert.ok(Array.isArray(p.consume.categories) && !p.consume.categories.some((c) => ['saude', 'financas', 'relacionamentos', 'historia', 'identidade'].includes(c)))
  })
})
