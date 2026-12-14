// Fase 6C.1 · camadas da suíte: a separação rápida/lenta não pode tirar nenhum teste da suíte completa, nem deixar a
// camada lenta esquecida (scripts/testes/camadas.ts).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { CAMADA_LENTA, camadaLenta, camadaRapida, todosOsTestes } from '../../scripts/testes/camadas'

const RAIZ = path.resolve(import.meta.dirname, '..', '..')

describe('camadas da suíte', () => {
  it('cada arquivo da camada lenta existe e tem motivo', () => {
    for (const [f, motivo] of Object.entries(CAMADA_LENTA)) {
      assert.ok(fs.existsSync(path.join(RAIZ, f)), `${f} não existe: tire da lista ou corrija o caminho`)
      assert.ok(motivo.trim().length > 5, `${f} sem motivo`)
    }
  })

  it('rápida + lenta = todos os testes, sem sobreposição', () => {
    const todos = todosOsTestes(RAIZ)
    const r = camadaRapida(RAIZ)
    const l = camadaLenta(RAIZ)
    assert.deepEqual([...r, ...l].sort(), todos)
    assert.equal(r.filter((f) => l.includes(f)).length, 0)
    assert.equal(l.length, Object.keys(CAMADA_LENTA).length)
  })

  it('a suíte completa (npm test) continua com os dois globs inteiros; as camadas têm script próprio', () => {
    const scripts = (JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts
    assert.match(scripts.test, /server\/__tests__\/\*\.test\.ts server\/\*\/__tests__\/\*\.test\.ts/)
    assert.match(scripts['test:rapida'], /rodar-camada\.ts rapida/)
    assert.match(scripts['test:lenta'], /rodar-camada\.ts lenta/)
  })

  it('o verificar roda a camada rápida inteira junto com os relacionados', () => {
    const v = fs.readFileSync(path.join(RAIZ, 'scripts/verificar.ts'), 'utf8')
    assert.match(v, /camadaRapida\(raiz\)/)
  })
})
