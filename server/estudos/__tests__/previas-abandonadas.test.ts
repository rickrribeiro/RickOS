import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'

/**
 * Limpeza das prévias Git abandonadas (Fase 7D): relatório por padrão; exclusão só com a configuração confirmada
 * neste computador; arquivos-canário (dados essenciais, backups, cópias pré-migração, checkouts com trabalho,
 * divergências, links simbólicos) nunca entram na lista.
 */
const DADOS = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-previas-'))
process.env.RICKOS_DATA_DIR = DADOS
const FORA = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-previas-fora-'))
const VELHO = Date.now() - 3 * 86_400_000

function arquivo(rel: string, conteudo = 'x'): string {
  const p = path.join(DADOS, rel)
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, conteudo)
  return p
}
function envelhecer(rel: string): void {
  const p = path.join(DADOS, rel)
  fs.utimesSync(p, VELHO / 1000, VELHO / 1000)
}

describe('estudos · prévias Git abandonadas', () => {
  it('só prévia real, com nome exato e parada há mais de 24 h; canários ficam fora; apaga só com configuração local', async () => {
    const { getDb } = await import('../../database/db')
    await getDb()
    // canários
    const canarios = [
      'snapshots/2026-01-01.db',
      'backup/estado.json',
      'pre-migracao-20260101.db',
      'pre-substituicao-importar-20260101.db',
      'estudos/repo/notas/trabalho.md',
      'estudos/repo-antigo-1700000000000/notas/antigo.md',
      'estudos/divergencias/2026-01-01T00-00-00-000Z/nota.md',
      'estudos/anexos/1/imagem.png',
      'estudos/preview-curto/arquivo',
      'estudos/preview-ABCDEF012345/arquivo'
    ].map((r) => arquivo(r))
    for (const d of ['estudos/repo', 'estudos/repo-antigo-1700000000000', 'estudos/divergencias', 'estudos/preview-curto', 'estudos/preview-ABCDEF012345']) envelhecer(d)
    // link simbólico com nome de prévia apontando para fora da pasta de dados
    fs.writeFileSync(path.join(FORA, 'nao-apagar'), 'x')
    fs.symlinkSync(FORA, path.join(DADOS, 'estudos', 'preview-000000000000'))
    // prévia recente (em uso) e prévia abandonada
    arquivo('estudos/preview-111111111111/.git/HEAD', 'ref')
    arquivo('estudos/preview-222222222222/.git/HEAD', 'ref: refs/heads/main')
    envelhecer('estudos/preview-222222222222')

    const { previasAbandonadas, limparPreviasAbandonadas, CHAVE_LIMPEZA_DE_PREVIAS } = await import('../previas')
    assert.deepEqual(previasAbandonadas().map((p) => p.nome), ['preview-222222222222'])

    // padrão: só relatório
    let r = await limparPreviasAbandonadas()
    assert.equal(r.modo, 'relatorio')
    assert.ok(r.bytes > 0)
    assert.ok(fs.existsSync(path.join(DADOS, 'estudos/preview-222222222222')))

    // valor gravado sem confirmação local (ex.: banco antigo ou outro cliente): continua só relatório
    const { setSetting } = await import('../../configuracoes')
    await setSetting(CHAVE_LIMPEZA_DE_PREVIAS, '1')
    r = await limparPreviasAbandonadas()
    assert.equal(r.modo, 'relatorio')

    // confirmado neste computador: apaga só a prévia abandonada
    const { confirmarLocal } = await import('../../confirmacaoLocal')
    await confirmarLocal('valor-privilegiado', `${CHAVE_LIMPEZA_DE_PREVIAS}=1`)
    r = await limparPreviasAbandonadas()
    assert.equal(r.modo, 'apagou')
    assert.equal(fs.existsSync(path.join(DADOS, 'estudos/preview-222222222222')), false)
    assert.ok(fs.existsSync(path.join(DADOS, 'estudos/preview-111111111111/.git/HEAD')), 'prévia recente fica')
    for (const c of [...canarios, path.join(DADOS, 'timetracker.db')]) assert.ok(fs.existsSync(c), c)
    assert.ok(fs.existsSync(path.join(FORA, 'nao-apagar')), 'o alvo do link nunca é tocado')
    assert.ok(fs.lstatSync(path.join(DADOS, 'estudos', 'preview-000000000000')).isSymbolicLink())
  })

  it('gravar a configuração ligada é privilegiado: exige chamada local', async () => {
    const { VALORES_PRIVILEGIADOS } = await import('../../confirmacaoLocal')
    const { CHAVE_LIMPEZA_DE_PREVIAS } = await import('../previas')
    assert.equal(VALORES_PRIVILEGIADOS[CHAVE_LIMPEZA_DE_PREVIAS]?.('1'), true)
    assert.equal(VALORES_PRIVILEGIADOS[CHAVE_LIMPEZA_DE_PREVIAS]?.('0'), false)
  })
})
