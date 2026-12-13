import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import path from 'node:path'
import { foraDoEscopo, traducoesDoModulo } from '../../scripts/arquitetura/escopo'

/** Guardrail de escopo (Fase 3, entrega 3.8): tarefa de um módulo só muda arquivos dele. */
describe('arquitetura · escopo de uma tarefa de módulo', () => {
  const fora = (arquivos: string[], autorizados: string[] = []) => foraDoEscopo('entretenimento', arquivos, autorizados).map((f) => `${f.arquivo} ${f.categoria}:${f.dono}`)

  it('arquivos do módulo (servidor, front, shared, prompts, docs) e as traduções declaradas passam', () => {
    assert.deepEqual(
      fora([
        'server/entretenimento/rpc.ts',
        'server/entretenimento/__tests__/contrato.test.ts',
        'src/modules/entretenimento/manifesto.ts',
        'shared/entretenimentoContrato.ts',
        'shared/prompts/entretenimento/radar.ts',
        'docs/entretenimento.md',
        'src/i18n/locales/pt-BR/entretenimento.ts',
        'server/i18n/locales/es/entretenimento.ts'
      ]),
      []
    )
  })

  it('violações plantadas: outro domínio, hubs, shell, plataforma, tradução de outro módulo e arquivo sem dono', () => {
    assert.deepEqual(
      fora([
        'server/links/repo.ts',
        'server/database/queries.ts',
        'src/api/createApi.ts',
        'src/App.tsx',
        'server/database/db.ts',
        'src/i18n/locales/pt-BR/links.ts',
        'arquivo-solto.txt'
      ]),
      [
        'server/links/repo.ts dominio:links',
        'server/database/queries.ts hub:hub:queries',
        'src/api/createApi.ts hub:hub:api',
        'src/App.tsx shell:shell',
        'server/database/db.ts plataforma:plataforma:banco',
        'src/i18n/locales/pt-BR/links.ts plataforma:plataforma:i18n',
        'arquivo-solto.txt -:sem dono'
      ]
    )
  })

  it('autorização explícita: caminho exato ou pasta terminada em /; nada além disso', () => {
    const arquivos = ['shared/prompts/catalogo.ts', 'server/ia/__tests__/guardrails.test.ts', 'server/ia/gateway.ts']
    assert.deepEqual(fora(arquivos, ['shared/prompts/catalogo.ts', 'server/ia/__tests__/']), ['server/ia/gateway.ts plataforma:plataforma:ia'])
    assert.deepEqual(fora(['shared/prompts/catalogo.tsx'], ['shared/prompts/catalogo.ts']).length, 1, 'prefixo sem / não autoriza vizinho')
  })

  it('módulo desconhecido é erro (não "tudo fora")', () => {
    assert.throws(() => foraDoEscopo('nao-existe', ['x']), /módulo desconhecido/)
  })

  it('traduções do módulo: as que o manifesto do front declara (não só <id>.ts)', () => {
    const raiz = path.resolve(__dirname, '..', '..')
    assert.deepEqual(traducoesDoModulo(raiz, 'entretenimento'), ['entretenimento'])
    const fora = foraDoEscopo('habitos', ['src/i18n/locales/en/habits.ts', 'src/i18n/locales/en/todo.ts'], [], ['habits', 'goals']).map((f) => f.arquivo)
    assert.deepEqual(fora, ['src/i18n/locales/en/todo.ts'])
  })
})
