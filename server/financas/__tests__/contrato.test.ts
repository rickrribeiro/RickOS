import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, describe, it } from 'node:test'
import { validarArgs } from '../../../shared/contratos/rpc'
import { CONTRATOS_DE_FINANCAS, contratoCategories, contratoFinanceRules, contratoInvestments, contratoTransactions } from '../../../shared/financasContrato'

/** Contratos de Finanças: mesmos canais e aridade do legado; consultas não gravam; criar é estrito, editar aceita o gravado. */
process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-financas-contrato-'))

type Fn = (e: unknown, ...a: unknown[]) => unknown

/** Canais legados de server/rpc.ts ("IPC: Finance" e "IPC: Open Finance") → número de parâmetros do handler. */
const LEGADO: Record<string, number> = {
  'accounts:getAll': 0, 'accounts:create': 3, 'accounts:update': 4, 'accounts:delete': 1,
  'accounts:balanceHistory': 0, 'accounts:reservedHistory': 0, 'accounts:setReserved': 3,
  'categories:getAll': 0, 'categories:create': 3, 'categories:update': 3, 'categories:setFixedIncome': 2, 'categories:delete': 1,
  'transactions:getAll': 1, 'transactions:create': 7, 'transactions:update': 8, 'transactions:delete': 1,
  'transactions:recurringOverrides': 0, 'transactions:recurringSuggestions': 0, 'transactions:setRecurring': 2,
  'transactions:setIgnored': 2, 'transactions:setPaymentMethod': 2, 'transactions:setKind': 2, 'transactions:bulk': 1,
  'finance:resetImportedData': 0,
  'financeRules:getAll': 0, 'financeRules:create': 2, 'financeRules:update': 4, 'financeRules:delete': 1, 'financeRules:move': 2,
  'financeRules:preview': 1, 'financeRules:apply': 1, 'financeRules:suggestions': 0, 'financeRules:analyzing': 0,
  'financeRules:suggest': 1, 'financeRules:approveSuggestion': 3, 'financeRules:rejectSuggestion': 1,
  'budgets:getForMonth': 1, 'budgets:set': 3,
  'investments:getAll': 0, 'investments:history': 0, 'investments:create': 6, 'investments:setGroup': 2, 'investments:setValue': 3,
  'investments:delete': 1, 'investments:close': 2, 'investments:rename': 2, 'investments:movements': 0,
  'investmentGroups:getAll': 0, 'investmentGroups:create': 2, 'investmentGroups:update': 3, 'investmentGroups:delete': 1, 'investmentGroups:move': 2,
  'pluggy:sync': 1, 'pluggy:status': 0, 'pluggy:reclassifyInvestments': 0, 'pluggy:syncInvestments': 0, 'pluggy:connectToken': 0
}

const TABELAS = [
  'accounts', 'account_balance_history', 'account_reserved_history', 'categories', 'transactions', 'recurring_overrides', 'finance_rules',
  'finance_rule_suggestions', 'budgets', 'investments', 'investment_history', 'investment_movements', 'investment_groups', 'settings'
]

describe('finanças · contrato', () => {
  let handlers: Map<string, Fn>
  const chamar = (canal: string, ...args: unknown[]) => handlers.get(canal)!(null, ...args)

  before(async () => {
    const { registerFinancasRpc } = await import('../rpc')
    handlers = new Map()
    registerFinancasRpc((c, fn) => handlers.set(c, fn as Fn))
  })

  it('mesmos canais e aridade dos handlers legados', () => {
    const atuais = Object.fromEntries(CONTRATOS_DE_FINANCAS.flatMap((c) => Object.entries(c.canais).map(([k, d]) => [`${c.ns}:${k}`, d.args.length])))
    assert.deepEqual(atuais, LEGADO)
    assert.deepEqual([...handlers.keys()].sort(), Object.keys(LEGADO).sort())
  })

  it('consultas não gravam', async () => {
    const repo = await import('../repo')
    const { ler } = await import('../../database/sql')
    const conta = await repo.createAccount('Conta sintética', 'BRL', 10.5)
    await repo.setAccountReserved(conta.id, '2026-03', 1.25)
    await repo.createTransaction(conta.id, null, -0.3, 'BRL', 'expense', 'MERCADO EXEMPLO', '2026-03-02')
    await repo.createFinanceRule(1, 'mercado')
    await repo.setBudget(1, '2026-03', 300)
    await repo.createInvestment('CDB sintético', 'CDB', 1000.01, 'BRL', '2026-03')
    const exemplos: Record<string, unknown[]> = { 'budgets:getForMonth': ['2026-03'], 'transactions:getAll': ['2026-03'], 'financeRules:preview': ['2026-03'] }
    const consultas = CONTRATOS_DE_FINANCAS.flatMap((c) => Object.entries(c.canais).filter(([, d]) => d.tipo === 'consulta').map(([k, d]) => [`${c.ns}:${k}`, d] as const))
    assert.deepEqual(consultas.filter(([k, d]) => !(k in exemplos) && !validarArgs(d, []).ok).map(([k]) => k), [], 'consulta nova com argumento obrigatório: dê um exemplo aqui')
    const foto = () => ler((c) => TABELAS.map((t) => JSON.stringify(c.all(`SELECT * FROM ${t}`))).join('\n'))
    const antes = await foto()
    for (const [k] of consultas) await chamar(k, ...(exemplos[k] ?? []))
    for (const [k, d] of consultas) if (k in exemplos && validarArgs(d, []).ok) await chamar(k) // mês omitido = todos
    assert.equal(await foto(), antes)
  })

  it('fronteira: criar exige o que a interface oferece; editar aceita o valor gravado', () => {
    const { create: criarCat } = contratoCategories.canais
    assert.equal(validarArgs(criarCat, ['Mercado', 'expense', '#22c55e']).ok, true)
    assert.equal(validarArgs(criarCat, ['Mercado', 'transfer', '#22c55e']).ok, false)

    const { create, update, setKind, setRecurring, getAll, bulk } = contratoTransactions.canais
    assert.equal(validarArgs(create, [null, null, 12.34, 'BRL', 'income', null, '2026-03-01']).ok, true)
    assert.equal(validarArgs(create, [1, 2, -0.1, 'BRL', 'expense', 'x', '2026-03-01']).ok, true, 'valor negativo e decimal')
    assert.equal(validarArgs(create, [1, 2, 1, 'BRL', 'refund', 'x', '2026-03-01']).ok, false, 'tipo novo fora de income|expense')
    assert.equal(validarArgs(create, [1, 2, '1', 'BRL', 'expense', 'x', '2026-03-01']).ok, false, 'valor como texto')
    assert.equal(validarArgs(create, [0, 2, 1, 'BRL', 'expense', 'x', '2026-03-01']).ok, false, 'conta 0 não existe')
    assert.equal(validarArgs(update, [1, null, null, 1e9 + 0.01, 'XYZ', 'tipo-antigo', null, '2026-03-01']).ok, true, 'linha antiga com tipo fora da lista continua editável')
    assert.equal(validarArgs(setKind, [1, 'transfer']).ok, true)
    assert.equal(validarArgs(setKind, [1, 'outro']).ok, false)
    assert.equal(validarArgs(setRecurring, ['mercado|expense', null]).ok && validarArgs(setRecurring, ['mercado|expense', true]).ok, true)
    assert.equal(validarArgs(getAll, []).ok && validarArgs(getAll, ['2026-03']).ok, true, 'mês opcional')
    assert.equal(validarArgs(bulk, [[{ accountId: null, categoryId: 6, amount: -9.99, currency: 'BRL', type: 'expense', description: null, date: '2026-03-01' }]]).ok, true)
    assert.equal(validarArgs(bulk, [[{ amount: '9.99' }]]).ok, false, 'campo com tipo errado')
    assert.equal(validarArgs(bulk, [{}]).ok, false, 'lista esperada')

    const { move, apply } = contratoFinanceRules.canais
    assert.equal(validarArgs(move, [1, -1]).ok && validarArgs(move, [1, 1]).ok, true)
    assert.equal(validarArgs(move, [1, 2]).ok, false)
    assert.equal(validarArgs(apply, [[{ id: 1, categoryId: 2 }]]).ok, true)

    const { create: criarInv } = contratoInvestments.canais
    assert.equal(validarArgs(criarInv, ['CDB', null, 100, 'BRL']).ok, true, 'mês e grupo omitidos')
    assert.equal(validarArgs(criarInv, ['CDB', null, 100, 'BRL', '2026-03', null]).ok, true, 'grupo null')
  })

  it('handlers: recusam argumento inválido antes do domínio e gravam valores sem arredondar', async () => {
    assert.throws(() => chamar('categories:create', 'x', 'outro', '#fff'))
    const t = (await chamar('transactions:create', null, null, 0.1 + 0.2, 'BRL', 'expense', 'Sintética', '2026-03-05')) as { id: number; amount: number }
    assert.equal(t.amount, 0.1 + 0.2)
    await chamar('transactions:update', t.id, null, null, -1234567.891, 'BRL', 'tipo-antigo', null, '2026-03-05')
    const lista = (await chamar('transactions:getAll', '2026-03')) as { id: number; amount: number; type: string }[]
    const editada = lista.find((x) => x.id === t.id)!
    assert.deepEqual([editada.amount, editada.type], [-1234567.891, 'tipo-antigo'])
  })
})
