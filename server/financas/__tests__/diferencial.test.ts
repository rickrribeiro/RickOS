/**
 * Diferencial de Finanças (Fase 5, complemento B): roteiro representativo das operações do domínio (contas, contas
 * externas, categorias, regras e sugestões de regra, transações manuais e importadas, tipo/forma de pagamento,
 * ignorar, estornos, recorrência, orçamentos, investimentos, grupos, movimentos, saldo separado, reset do
 * importado) e das leituras, sobre banco sintético novo com relógio, fuso e IDs fixos. Valores monetários de
 * propósito difíceis (0,1 + 0,2, centavos, negativos, milhões): o armazenamento e o arredondamento não podem mudar.
 * Dump do arquivo + hash das leituras = referência gerada ANTES de mover o código. Regerar só com mudança
 * intencional: RICKOS_GRAVAR_REFERENCIA=1.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { it } from 'node:test'
import { compararComReferencia, dumpDoArquivo, dumpEmbutido, fixarRelogioEIds, leiturasNoDump } from '../../__tests__/fixtures/diferencial'

process.env.TZ = 'UTC'
const REFERENCIA = path.join(__dirname, 'fixtures', 'diferencial.json')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-fin-diferencial-'))
process.env.RICKOS_DATA_DIR = dir
fixarRelogioEIds('2026-04-20T12:00:00.000Z')

/** Funções do domínio, de onde estiverem (o roteiro não muda quando o código muda de arquivo). */
async function fin() {
  return { ...(await import('../../database/queries')), ...(await import('../repo')) }
}

it('Finanças: mesmo roteiro → mesmo arquivo gravado e mesmas leituras (valores monetários incluídos)', async () => {
  const q = await fin()
  const leituras: unknown[] = []
  const ler = async (nome: string, f: () => Promise<unknown>): Promise<void> => void leituras.push([nome, await f()])

  // contas
  const corrente = await q.createAccount('Conta Sintética', 'BRL', 1234.56)
  const apagar = await q.createAccount('Conta Temporária', 'USD', 0.1)
  await q.updateAccount(corrente.id, 'Conta Corrente Sintética', 'BRL', 1234.57)
  const externa = await q.upsertExternalAccount('ext-conta-1', 'Banco Exemplo', 'BRL', 9876543.21)
  await q.upsertExternalAccount('ext-conta-1', 'Banco Exemplo (renomeado)', 'BRL', 9876543.2)
  await q.setAccountReserved(corrente.id, '2026-04', 500.05)
  await q.setAccountReserved(corrente.id, '2026-04', 499.95) // substitui

  // categorias
  const mercado = await q.createCategory('Mercado Sintético', 'expense', '#22aa22')
  const salario = await q.createCategory('Salário Sintético', 'income', '#2222aa')
  const temp = await q.createCategory('Categoria Temporária', 'expense', '#aaaaaa')
  await q.updateCategory(mercado.id, 'Supermercado Sintético', '#33bb33')
  await q.setCategoryFixedIncome(salario.id, true)

  // regras e sugestões
  await q.createFinanceRule(mercado.id, 'mercado, padaria')
  await q.createFinanceRule(temp.id, 'temporaria')
  const regras = await q.getFinanceRules()
  await q.updateFinanceRule(regras[0].id, mercado.id, 'mercado, padaria, feira', true)
  await q.moveFinanceRule(regras[1].id, -1)
  const sug = await q.insertRuleSuggestion({ categoryId: mercado.id, keywords: 'hortifruti', reason: 'sintético', matches: 3, uncategorized: 2, examples: '["Hortifruti Exemplo"]' })
  await q.updateRuleSuggestion(sug, { keywords: 'hortifruti, sacolao', reason: 'sintético 2', matches: 4, uncategorized: 2, examples: '[]' })
  const sug2 = await q.insertRuleSuggestion({ categoryId: temp.id, keywords: 'x', reason: null, matches: 0, uncategorized: 0, examples: '[]' })
  await q.setRuleSuggestionStatus(sug2, 'rejected')

  // transações manuais
  const t1 = await q.createTransaction(corrente.id, mercado.id, 0.1, 'BRL', 'expense', 'Padaria Exemplo', '2026-04-01')
  const t2 = await q.createTransaction(corrente.id, mercado.id, 0.2, 'BRL', 'expense', 'Mercado Exemplo', '2026-04-02')
  const t3 = await q.createTransaction(corrente.id, salario.id, 10000.01, 'BRL', 'income', 'Salário Exemplo', '2026-04-05')
  const t4 = await q.createTransaction(corrente.id, null, 59.9, 'BRL', 'expense', 'Compra Exemplo', '2026-04-06')
  const t5 = await q.createTransaction(corrente.id, null, 59.9, 'BRL', 'income', 'Estorno Compra Exemplo', '2026-04-07')
  const t6 = await q.createTransaction(apagar.id, null, 3.333, 'USD', 'expense', 'Assinatura Exemplo', '2026-03-15')
  await q.updateTransaction(t4.id, corrente.id, temp.id, 59.99, 'BRL', 'expense', 'Compra Exemplo (editada)', '2026-04-06')
  await q.setTransactionsCategory([{ id: t1.id, categoryId: mercado.id }, { id: t4.id, categoryId: mercado.id }])
  await q.setTransactionPaymentMethod(t1.id, 'pix')
  await q.setTransactionPaymentMethod(t2.id, null)
  await q.setTransactionInvestmentFlag(t2.id, true)
  await q.setTransactionKind(t2.id, 'transfer')
  await q.setTransactionKind(t3.id, 'normal')
  await q.setTransactionIgnored(t6.id, 'duplicada')
  await q.setTransactionIgnored(t6.id, null)
  await q.applyRefundPairs([[t5.id, t4.id]], 'estorno', 'estornada')
  await q.setRecurringOverride('assinatura exemplo', true)
  await q.setRecurringOverride('padaria exemplo', false)
  await q.setRecurringOverride('padaria exemplo', null)
  await q.setTransactionsRecurring(new Set([t6.id]))

  // importadas
  const base = { accountId: externa.id, categoryId: null, currency: 'BRL', pending: 0, investment: 0, transfer: 0, recurring: 0, refundOf: null, ignoredReason: null, paymentMethod: null, installmentNumber: null, installmentTotal: null }
  await q.bulkInsertTransactions([
    { ...base, amount: 1999.99, type: 'expense', description: 'Loja Exemplo Parcelada', date: '2026-04-10', externalId: 'ext-t-1', externalSig: 'sig-1', installmentNumber: 1, installmentTotal: 10 },
    { ...base, amount: 0.01, type: 'expense', description: 'Tarifa Exemplo', date: '2026-04-11', externalId: 'ext-t-2', externalSig: 'sig-2', pending: 1 },
    { ...base, amount: 250, type: 'income', description: 'Pix Recebido Exemplo', date: '2026-04-12', externalId: 'ext-t-3', externalSig: 'sig-3', paymentMethod: 'pix' }
  ])
  const importadas = (await q.getTransactions('2026-04')).filter((t) => t.externalId)
  const parcela = importadas.find((t) => t.externalId === 'ext-t-1')!
  await q.applyExternalTransactionUpdate(parcela.id, { amount: 1999.98, description: 'Loja Exemplo Parcelada (banco)' }, 'ext-t-1', 'sig-1b', 0)
  await q.deleteTransaction(t2.id)

  // orçamentos
  await q.setBudget(mercado.id, '2026-04', 800)
  await q.setBudget(mercado.id, '2026-04', 750.5) // substitui
  await q.setBudget(salario.id, '2026-05', 0.3)

  // investimentos e grupos
  const grupo = await q.createInvestmentGroup('Grupo Sintético', '🧪')
  await q.updateInvestmentGroup(grupo.key, 'Grupo Sintético Editado', '🔬')
  await q.moveInvestmentGroup(grupo.key, -1)
  const cdb = await q.createInvestment('CDB Exemplo', 'renda-fixa', 10000, 'BRL', '2026-02')
  const acoes = await q.createInvestment('Ações Exemplo', 'acoes', 0.3, 'BRL', undefined, grupo.key)
  await q.setInvestmentValue(cdb.id, '2026-03', 10100.1)
  await q.setInvestmentValue(cdb.id, '2026-04', 10200.2)
  await q.setInvestmentValue(cdb.id, '2026-04', 10200.21) // substitui
  await q.renameInvestment(acoes.id, 'Ações Exemplo Renomeadas')
  await q.setInvestmentGroup(acoes.id, null)
  await q.setInvestmentGroup(cdb.id, grupo.key)
  await q.setInvestmentExternal(cdb.id, 'ext-inv-1', 'CDB BANCO EXEMPLO', '{"issuer":"Exemplo"}', 'renda-fixa', 'CDB Exemplo (banco)')
  await q.closeInvestment(acoes.id, '2026-04')
  const efemero = await q.createInvestment('Efêmero', null, 1, 'BRL')
  await q.deleteInvestment(efemero.id)
  await q.upsertInvestmentMovements([
    { externalId: 'mov-1', externalInvestmentId: 'ext-inv-1', investmentName: 'CDB Exemplo', investmentKind: 'FIXED_INCOME', date: '2026-04-03', type: 'BUY', movementType: 'APLICACAO', amount: 1000.1, netAmount: 1000.1, quantity: 1 },
    { externalId: 'mov-1', externalInvestmentId: 'ext-inv-1', investmentName: 'CDB Exemplo', investmentKind: 'FIXED_INCOME', date: '2026-04-03', type: 'BUY', movementType: 'APLICACAO', amount: 1000.2, netAmount: null, quantity: null }
  ])

  await ler('contas', () => q.getAccounts())
  await ler('categorias', () => q.getCategories())
  await ler('regras', () => q.getFinanceRules())
  await ler('sugestoesPendentes', () => q.getRuleSuggestions('pending'))
  await ler('sugestoesRecusadas', () => q.getRuleSuggestions('rejected'))
  await ler('sugestao', () => q.getRuleSuggestion(sug))
  await ler('transacoesAbril', () => q.getTransactions('2026-04'))
  await ler('transacoesTodas', () => q.getTransactions())
  await ler('recorrencias', () => q.getRecurringOverrides())
  await ler('orcamentosAbril', () => q.getBudgets('2026-04'))
  await ler('investimentos', () => q.getInvestments())
  await ler('historico', () => q.getInvestmentHistory())
  await ler('ultimo', () => q.getInvestmentLatest(cdb.id))
  await ler('grupos', () => q.getInvestmentGroups())
  await ler('movimentos', () => q.getInvestmentMovements())
  await ler('separado', () => q.getAccountReservedHistory())
  await ler('saldos', () => q.getAccountBalanceHistory())

  // o arquivo inteiro antes das exclusões e do reset (que esvazia contas, transações e investimentos)
  leituras.push(['dumpAntesDasExclusoes', await dumpEmbutido(path.join(dir, 'timetracker.db'))])

  // exclusões e reset do importado (destrutivas, por último)
  await q.deleteRuleSuggestion(sug)
  await q.deleteFinanceRule(regras[1].id)
  await q.deleteCategory(temp.id)
  await q.deleteInvestmentGroup(grupo.key)
  await q.deleteAccount(apagar.id)
  await ler('semContaVinculada', () => q.assignAccountToUnlinked(corrente.id))
  await ler('reset', () => q.resetFinanceImportedData())
  await ler('transacoesDepoisDoReset', () => q.getTransactions())

  const dump = await dumpDoArquivo(path.join(dir, 'timetracker.db'))
  leiturasNoDump(dump, '__leituras', leituras)
  compararComReferencia(dump, REFERENCIA)
})
