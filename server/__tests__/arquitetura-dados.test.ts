import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { escritaAlheia, multiDominio, usos, violacoesDeDados, type UsoDeFuncao } from '../../scripts/arquitetura/dados'
import { arquivosDoRepo } from '../../scripts/arquitetura/grafo'
import { moduloPorId } from '../../scripts/arquitetura/mapa'
import { donoDoSetting, TABELAS } from '../../scripts/arquitetura/propriedade'
import { SENSITIVE_KEYS } from '../services/secrets'

/**
 * GUARDRAIL da propriedade dos dados (Fase 3, entrega 3.6; docs/arquitetura/propriedade-dados.md): toda tabela e
 * toda chave de settings têm dono; domínio só escreve nas próprias tabelas; operação que escreve em tabelas de
 * mais de um domínio fica num único tx(). O legado está em scripts/arquitetura/baseline-dados.json (só diminui).
 */
const ROOT = path.resolve(__dirname, '../..')
const BASELINE = path.join(ROOT, 'scripts/arquitetura/baseline-dados.json')
const DDL = ['server/database/schema.ts', 'server/database/schemaPlanejamento.ts', 'server/database/db.ts', 'server/links/migracao.ts']

describe('arquitetura · propriedade dos dados', () => {
  it('toda tabela do banco principal tem um dono, e todo dono é um módulo do mapa', () => {
    const tabelas = new Set<string>()
    for (const f of DDL) for (const m of fs.readFileSync(path.join(ROOT, f), 'utf8').matchAll(/CREATE TABLE IF NOT EXISTS\s+(\w+)/g)) tabelas.add(m[1])
    // migrações por módulo (manifestos) e qualquer outro DDL do servidor também precisam de dono
    for (const f of arquivosDoRepo(ROOT).filter((x) => x.startsWith('server/') && /\.ts$/.test(x) && !/__tests__|\/evals\/|\/lab\//.test(x)))
      for (const m of fs.readFileSync(path.join(ROOT, f), 'utf8').matchAll(/CREATE TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?"?(\w+)/gi)) if (m[1].toUpperCase() !== "IF") tabelas.add(m[1]) // nome dinâmico (${…}) não identifica tabela
    assert.deepEqual([...tabelas].filter((t) => !(t in TABELAS)), [], 'tabela nova sem dono: registre em scripts/arquitetura/propriedade.ts')
    assert.deepEqual(Object.keys(TABELAS).filter((t) => !tabelas.has(t)), [], 'dono registrado para tabela que não existe mais')
    assert.deepEqual([...new Set(Object.values(TABELAS).map((t) => t.dono))].filter((d) => !moduloPorId(d)), [])
  })

  it('toda chave de settings usada pelo servidor tem dono', () => {
    const chaves = new Set<string>()
    for (const f of arquivosDoRepo(ROOT).filter((x) => x.startsWith('server/') && !/__tests__/.test(x))) {
      const src = fs.readFileSync(path.join(ROOT, f), 'utf8')
      for (const m of src.matchAll(/(?:getSetting|setSetting)\(\s*['"`]([a-z][\w.]*)['"`]/g)) chaves.add(m[1])
    }
    for (const k of SENSITIVE_KEYS) chaves.add(k)
    const semDono = [...chaves].filter((k) => !donoDoSetting(k, SENSITIVE_KEYS))
    assert.deepEqual(semDono, [], 'chave de settings sem dono: prefixe com o módulo ou registre em PREFIXOS_SETTINGS')
    assert.equal(donoDoSetting('github_token', SENSITIVE_KEYS)?.natureza, 'credencial')
  })

  it('nenhuma violação nova de propriedade (escrita em tabela de outro domínio, operação multidomínio fora de tx)', () => {
    const baseline = new Set<string>(JSON.parse(fs.readFileSync(BASELINE, 'utf8')))
    const atuais = violacoesDeDados()
    assert.deepEqual(atuais.filter((k) => !baseline.has(k)), [], 'violações novas de propriedade de dados')
    assert.deepEqual([...baseline].filter((k) => !atuais.includes(k)), [], 'entrada morta na baseline-dados.json: apague a linha')
  })

  it('as regras pegam violações plantadas', () => {
    const u = (arquivo: string, modulo: string, escreve: string[], emTx: string[] = []): UsoDeFuncao => ({ arquivo, funcao: 'f', linha: 1, modulo, escreve, le: [], escreveEmTx: emTx })
    assert.deepEqual(escritaAlheia(u('server/links/repo.ts', 'links', ['todos'])), ['todos'])
    assert.deepEqual(escritaAlheia(u('server/links/repo.ts', 'links', ['links'])), [])
    assert.deepEqual(escritaAlheia(u('server/database/queries.ts', 'hub:queries', ['todos'])), [], 'hub legado não entra (é medido pelo ratchet de fronteiras)')
    assert.equal(multiDominio([u('server/links/repo.ts', 'links', ['links', 'todos'], ['links'])])[0].emUmTx, false)
    assert.equal(multiDominio([u('server/links/repo.ts', 'links', ['links', 'todos'], ['links', 'todos'])])[0].emUmTx, true)
  })

  it('o analisador enxerga SQL real do repositório (não está cego)', () => {
    const us = usos()
    assert.ok(us.some((x) => x.arquivo === 'server/entretenimento/repo.ts' && x.escreve.includes('ent_works')))
    assert.ok(us.some((x) => x.arquivo === 'server/projetos/repo.ts' && x.funcao === 'deleteProject' && x.escreveEmTx.includes('projects')))
  })

  it('tabela num `${t}` de lista constante é resolvida (for…of sobre a lista, inclusive com ...OUTRA)', () => {
    const f = (funcao: string): UsoDeFuncao | undefined => usos().find((x) => x.arquivo === 'server/projetos/repo.ts' && x.funcao === funcao)
    // absorbProject: `UPDATE ${t}` sobre PROJECT_OWN_REF_TABLES (só tabelas de Projetos; as alheias vão pelos donos)
    assert.ok(f('absorbProject')?.escreveEmTx.includes('project_milestones'))
    assert.ok(!f('absorbProject')?.escreve.includes('todos'))
    // projectRefCounts: `FROM ${t}` sobre PROJECT_REF_TABLES = [..., ...PROJECT_OWN_REF_TABLES, ...]
    assert.deepEqual(['ai_usage', 'project_notes', 'todos'].filter((t) => f('projectRefCounts')?.le.includes(t)), ['ai_usage', 'project_notes', 'todos'])
  })
})
