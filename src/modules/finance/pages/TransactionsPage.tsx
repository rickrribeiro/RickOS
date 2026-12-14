import React, { useEffect, useRef, useState } from 'react'
import type { Transaction } from '../../../../shared/financas'
import { useFinanceStore } from '../store/financeStore'
import { MonthNav } from '../components/MonthNav'
import { TransactionEditor } from '../components/TransactionEditor'
import { formatMoney, parseBankCsv, transactionsToCsv, matchCategoryId, monthLabel, sumByCurrency, installmentOf } from '../util'
import { localDateStr } from '../../../utils/dates'
import { finishPluggySync } from '../pluggySync'
import { detectInvestmentMove, detectOwnTransfer, detectPaymentMethod, countsInTotals, normalizeText, PAYMENT_METHODS, paymentMethodLabel, recurringKey, isRefund } from '../../../../shared/finance'
import { t as tr } from '../../../i18n'
import { emSegundoPlano } from '../../../utils/segundoPlano'

const CURRENCIES = ['BRL', 'USD', 'JPY', 'EUR']

export function TransactionsPage(): React.ReactElement {
  const {
    transactions,
    monthListing,
    categories,
    accounts,
    month,
    refresh,
    addTransaction,
    removeTransaction,
    markTransactionValid,
    ignoreTransaction,
    setTransactionKind,
    setRecurring,
    recurringSuggestions,
    importTransactions,
    categoryName,
    defaultAccountId
  } = useFinanceStore()
  const fileRef = useRef<HTMLInputElement>(null)

  const [type, setType] = useState<'income' | 'expense'>('expense')
  const [amount, setAmount] = useState('')
  const [currency, setCurrency] = useState('BRL')
  const [categoryId, setCategoryId] = useState<number | ''>('')
  const [accountId, setAccountId] = useState<number | ''>('')
  useEffect(() => {
    if (defaultAccountId != null) setAccountId((cur) => (cur === '' ? defaultAccountId : cur))
  }, [defaultAccountId])
  const [description, setDescription] = useState('')
  const [date, setDate] = useState(localDateStr(new Date()))
  const [editing, setEditing] = useState<Transaction | null>(null)
  const [pluggyReady, setPluggyReady] = useState(false)
  const [pluggyBusy, setPluggyBusy] = useState(false)
  const [pluggyMsg, setPluggyMsg] = useState<{ text: string; ok: boolean } | null>(null)
  // filtros da lista
  const [fType, setFType] = useState<'' | 'income' | 'expense' | 'investment' | 'transfer' | 'recurring'>('')
  const [fCategory, setFCategory] = useState<'' | 'none' | number>('')
  const [fText, setFText] = useState('')
  const [showSuggestions, setShowSuggestions] = useState(false)
  const suggestedKeys = new Set(recurringSuggestions.map((s) => s.key))
  const [fPayment, setFPayment] = useState<string>('') // '' = todas, 'none' = não identificada
  const [allMonths, setAllMonths] = useState(false)
  const [everything, setEverything] = useState<Transaction[] | null>(null) // todas as transações (busca em todos os meses)

  useEffect(() => {
    if (!allMonths) return
    let alive = true
    emSegundoPlano(window.api.transactions.getAll().then((all) => alive && setEverything(all)))
    return () => {
      alive = false
    }
  }, [allMonths, monthListing]) // recarrega quando a lista do mês muda (edição/exclusão)
  const source = allMonths ? (everything ?? []) : monthListing

  /** Busca: todas as palavras precisam aparecer (descrição, categoria, data ou valor), sem diferenciar maiúsculas/acentos. */
  const terms = normalizeText(fText).split(' ').filter(Boolean)
  const matchesText = (t: Transaction): boolean => {
    if (!terms.length) return true
    const hay = normalizeText(
      [t.description ?? '', categoryName(t.categoryId), t.paymentMethod ? paymentMethodLabel(t.paymentMethod) : '', t.date, t.date.split('-').reverse().join('/'), t.amount.toFixed(2), t.amount.toFixed(2).replace('.', ',')].join(' ')
    )
    return terms.every((w) => hay.includes(w))
  }

  const filtered = source.filter(
    (t) =>
      (fType === '' ||
        (fType === 'investment' ? !!t.investment : fType === 'transfer' ? !!t.transfer : fType === 'recurring' ? !!t.recurring : t.type === fType)) &&
      (fCategory === '' || (fCategory === 'none' ? t.categoryId == null : t.categoryId === fCategory)) &&
      (fPayment === '' || (fPayment === 'none' ? !t.paymentMethod : t.paymentMethod === fPayment)) &&
      matchesText(t)
  )
  const filtering = fType !== '' || fCategory !== '' || fPayment !== '' || terms.length > 0
  const fmtTotals = (items: Transaction[]): string =>
    Object.entries(sumByCurrency(items))
      .map(([c, v]) => formatMoney(v, c))
      .join(' · ') || formatMoney(0)
  const counted = filtered.filter(countsInTotals)
  const inTotal = fmtTotals(counted.filter((t) => t.type === 'income'))
  const outTotal = fmtTotals(counted.filter((t) => t.type === 'expense'))

  useEffect(() => {
    emSegundoPlano(refresh())
    window.api.pluggy.status().then(setPluggyReady).catch(() => setPluggyReady(false))
  }, [])

  useEffect(() => {
    setPluggyMsg(null)
  }, [month])

  async function handlePluggy(): Promise<void> {
    setPluggyBusy(true)
    setPluggyMsg(null)
    try {
      const r = await window.api.pluggy.sync(month)
      const text = await finishPluggySync(r, `${monthLabel(month)}: `)
      await refresh()
      setPluggyMsg({ text, ok: true })
    } catch (e) {
      setPluggyMsg({ text: e instanceof Error ? e.message : String(e), ok: false })
    } finally {
      setPluggyBusy(false)
    }
  }

  async function handleAdd(): Promise<void> {
    const value = parseFloat(amount)
    if (isNaN(value) || value <= 0) return
    await addTransaction({
      accountId: accountId === '' ? null : Number(accountId),
      categoryId: categoryId === '' ? null : Number(categoryId),
      amount: value,
      currency,
      type,
      description: description.trim() || null,
      date
    })
    setAmount('')
    setDescription('')
  }

  async function handleCsv(e: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = e.target.files?.[0]
    if (!file) return
    const text = await file.text()
    const rows = parseBankCsv(text)
    if (rows.length === 0) {
      alert(tr('finance.naoConseguiReconhecerOCsv'))
      return
    }
    // Duplicatas: idêntica (data+valor+tipo+descrição) é sempre pulada; mesma data+valor+tipo com descrição
    // diferente é "provável" (o Open Finance descreve diferente do CSV) e o usuário decide.
    const existing = await window.api.transactions.getAll()
    const exact = new Set(existing.map((t) => `${t.date}|${t.amount.toFixed(2)}|${t.type}|${normalizeText(t.description ?? '')}`))
    const loose = new Map<string, number>()
    for (const t of existing) {
      const k = `${t.date}|${t.amount.toFixed(2)}|${t.type}`
      loose.set(k, (loose.get(k) ?? 0) + 1)
    }
    const fresh = rows.filter((r) => !exact.has(`${r.date}|${r.amount.toFixed(2)}|${r.type}|${normalizeText(r.description)}`))
    const exactDupes = rows.length - fresh.length
    const probable = fresh.filter((r) => (loose.get(`${r.date}|${r.amount.toFixed(2)}|${r.type}`) ?? 0) > 0)
    const dates = rows.map((r) => r.date).sort()
    const categorized = fresh.filter((r) => matchCategoryId(r.description, categories) !== null).length
    if (
      !confirm(
        tr('finance.import.noArquivo', { n: rows.length, from: dates[0], to: dates[dates.length - 1], card: rows[0]?.card ? tr('finance.import.faturaCartao') : '' }) + '\n' +
          (exactDupes ? tr('finance.import.jaExistem', { n: exactDupes }) + '\n' : '') +
          tr('finance.import.confirmar', { n: fresh.length, categorized })
      )
    )
      return
    let toImport = fresh
    if (probable.length && confirm(tr('finance.parecemJaExistirMesmaData', { count: probable.length }))) {
      const skip = new Set(probable)
      toImport = fresh.filter((r) => !skip.has(r))
    }
    const billPayment = (d: string): boolean => /\b(pagamento|pagto|pgto)\.? (de |da )?fatura\b|^\s*pagamento recebido\b/i.test(d)
    await importTransactions(
      toImport.map((r) => ({
        accountId: accountId === '' ? null : Number(accountId),
        categoryId: matchCategoryId(r.description, categories) ?? 6, // fallback "Outros" seed
        amount: r.amount,
        currency: r.currency ?? currency,
        type: r.type,
        description: r.description || null,
        date: r.date,
        investment: detectInvestmentMove(r.description) ? 1 : 0,
        transfer: !detectInvestmentMove(r.description) && detectOwnTransfer(r.description) ? 1 : 0,
        paymentMethod: r.card ? 'credito' : detectPaymentMethod(r.description),
        ignoredReason: billPayment(r.description) ? 'Pagamento de fatura do cartão' : null
      }))
    )
    if (fileRef.current) fileRef.current.value = ''
  }

  function handleExport(): void {
    const csv = transactionsToCsv(transactions, categoryName)
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `transacoes-${month}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="module-page">
      <div className="module-header">
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 700 }}>{tr('finance.transacoes')}</h2>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            {tr('finance.noMes', { count: transactions.length })}
            {monthListing.length > transactions.length && tr('finance.ignoradaS', { p0: monthListing.length - transactions.length })}
          </p>
        </div>
        <MonthNav />
      </div>

      <div className="chart-section" style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <select
            value={type}
            onChange={(e) => {
              const v = e.target.value as 'income' | 'expense'
              setType(v)
              if (categoryId !== '' && categories.find((c) => c.id === categoryId)?.type !== v) setCategoryId('')
            }}
          >
            <option value="expense">{tr('finance.despesa')}</option>
            <option value="income">{tr('finance.receita')}</option>
          </select>
          <input type="number" placeholder={tr('finance.valor')} value={amount} onChange={(e) => setAmount(e.target.value)} style={{ width: 100 }} />
          <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select value={categoryId} onChange={(e) => setCategoryId(e.target.value === '' ? '' : Number(e.target.value))}>
            <option value="">{tr('finance.categoria2')}</option>
            {categories.filter((c) => c.type === type).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select value={accountId} onChange={(e) => setAccountId(e.target.value === '' ? '' : Number(e.target.value))}>
            <option value="">{tr('finance.conta2')}</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <input placeholder={tr('finance.descricao')} value={description} onChange={(e) => setDescription(e.target.value)} style={{ flex: 1, minWidth: 120 }} />
          <button className="btn btn-primary btn-sm" onClick={handleAdd}>{tr('finance.adicionar')}</button>
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          {pluggyReady && (
            <button
              className="btn btn-secondary btn-sm"
              onClick={handlePluggy}
              disabled={pluggyBusy}
              title={tr('finance.importaDoOpenFinancePluggy', { p0: monthLabel(month) })}
            >
              {pluggyBusy ? tr('finance.importando') : tr('finance.importarDoOpenFinanceMes')}
            </button>
          )}
          <input ref={fileRef} type="file" accept=".csv" onChange={handleCsv} style={{ display: 'none' }} />
          <button className="btn btn-secondary btn-sm" onClick={() => fileRef.current?.click()}>{tr('finance.importarCsv')}</button>
          <button className="btn btn-secondary btn-sm" onClick={handleExport} disabled={transactions.length === 0}>{tr('finance.exportarCsv')}</button>
        </div>
        {pluggyMsg && (
          <div style={{ marginTop: 8, fontSize: 12, color: pluggyMsg.ok ? 'var(--success)' : 'var(--danger)' }}>
            {pluggyMsg.text}
          </div>
        )}
      </div>

      <div className="tx-filters" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
        <input
          type="search"
          placeholder={tr('finance.buscarDescricaoCategoriaValor')}
          value={fText}
          onChange={(e) => setFText(e.target.value)}
          style={{ flex: '1 1 340px', minWidth: 160 }}
        />
        <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, whiteSpace: 'nowrap', cursor: 'pointer' }}>
          <input type="checkbox" checked={allMonths} onChange={(e) => setAllMonths(e.target.checked)} />
          {tr('finance.todosOsMeses')}
        </label>
        <select
          value={fType}
          onChange={(e) => {
            const v = e.target.value as '' | 'income' | 'expense' | 'investment' | 'transfer' | 'recurring'
            setFType(v)
            // categoria escolhida é do outro tipo → some do select; limpa para não esconder tudo
            if ((v === 'income' || v === 'expense') && typeof fCategory === 'number' && categories.find((c) => c.id === fCategory)?.type !== v) setFCategory('')
          }}
        >
          <option value="">{tr('finance.entradasESaidas')}</option>
          <option value="income">{tr('finance.soEntradas')}</option>
          <option value="expense">{tr('finance.soSaidas')}</option>
          <option value="investment">{tr('finance.soInvestimentosAplicacaoResgate')}</option>
          <option value="transfer">{tr('finance.soTransferenciasEntreContas')}</option>
          <option value="recurring">{tr('finance.soRecorrentes')}</option>
        </select>
        <select
          value={fCategory === '' ? '' : String(fCategory)}
          onChange={(e) => {
            const v = e.target.value
            setFCategory(v === '' ? '' : v === 'none' ? 'none' : Number(v))
          }}
        >
          <option value="">{tr('finance.todasAsCategorias')}</option>
          <option value="none">{tr('finance.semCategoria')}</option>
          {categories
            .filter((c) => fType !== 'income' && fType !== 'expense' ? true : c.type === fType)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
        </select>
        <select value={fPayment} onChange={(e) => setFPayment(e.target.value)}>
          <option value="">{tr('finance.todasAsFormasDePagamento')}</option>
          {PAYMENT_METHODS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.icon} {p.label}
            </option>
          ))}
          <option value="none">{tr('finance.naoIdentificada')}</option>
        </select>
        {filtering && (
          <button className="btn btn-secondary btn-sm" onClick={() => { setFType(''); setFCategory(''); setFPayment(''); setFText('') }}>
            {tr('finance.limparFiltros')}
          </button>
        )}
        <span style={{ fontSize: 12, color: 'var(--text-secondary)', marginLeft: 'auto' }}>
          {filtering && tr('finance.de', { count: filtered.length, count2: source.length, p2: allMonths ? tr('finance.todosOsMesesParen') : '' })}
          <span style={{ color: 'var(--success)' }}>+{inTotal}</span> ·{' '}
          <span style={{ color: 'var(--danger)' }}>−{outTotal}</span>
        </span>
      </div>

      {recurringSuggestions.length > 0 && (
        <div className="chart-section" style={{ marginBottom: 8, padding: '10px 14px' }}>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => setShowSuggestions((v) => !v)}
            title={tr('finance.oAppAchouPadroesDe')}
          >
            💡 {recurringSuggestions.length} {recurringSuggestions.length === 1 ? tr('finance.possivelRecorrente') : tr('finance.possiveisRecorrentes')} {showSuggestions ? '▲' : '▼'}
          </button>
          {showSuggestions && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 10 }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {tr('finance.repetemTodoMesComValor')}
              </div>
              {recurringSuggestions.map((s) => (
                <div key={s.key} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 13 }}>
                  <span style={{ flex: '1 1 200px', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={s.label}>
                    {s.label}
                  </span>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {s.type === 'income' ? '+' : '−'}{tr('finance.ultima', { p0: formatMoney(s.avgAmount, s.currency), count: s.count })} {s.lastDate.split('-').reverse().join('/')}
                  </span>
                  <button className="btn btn-primary btn-sm" onClick={() => setRecurring(s.key, true)}>{tr('finance.confirmar')}</button>
                  <button className="btn btn-secondary btn-sm" onClick={() => setRecurring(s.key, false)}>{tr('finance.naoE')}</button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="list-stack">
        {source.length === 0 && <div className="empty-hint">{allMonths ? tr('finance.nenhumaTransacao') : tr('finance.nenhumaTransacaoNesteMes')}</div>}
        {source.length > 0 && filtered.length === 0 && <div className="empty-hint">{tr('finance.nenhumaTransacaoComEssesFiltros')}</div>}
        {filtered.map((t: Transaction) => t.ignoredReason ? (
          <div key={t.id} className="list-row" style={{ opacity: 0.55 }} title={tr('finance.naoEntraEmNenhumCalculo')}>
            <span className="due-badge due-future">{allMonths ? t.date.split('-').reverse().join('/') : t.date.slice(5)}</span>
            <span className="list-row-title" style={{ color: 'var(--text-muted)' }}>{t.description || categoryName(t.categoryId)}</span>
            <span className="project-chip" style={{ color: 'var(--text-muted)' }}>{tr('finance.ignorada')} {t.ignoredReason}</span>
            <span style={{ fontWeight: 600, color: 'var(--text-muted)', minWidth: 90, textAlign: 'right', textDecoration: 'line-through' }}>
              {t.type === 'income' ? '+' : '−'}{formatMoney(t.amount, t.currency)}
            </span>
            <button className="btn btn-secondary btn-sm" onClick={() => markTransactionValid(t.id)}>{tr('finance.marcarComoTransacaoValida')}</button>
            <button className="btn btn-danger btn-sm" onClick={() => removeTransaction(t.id)}>✕</button>
          </div>
        ) : (
          <div key={t.id} className="list-row">
            <span className="due-badge due-future">{allMonths ? t.date.split('-').reverse().join('/') : t.date.slice(5)}</span>
            <span className="list-row-title">{t.description || categoryName(t.categoryId)}</span>
            <span className="project-chip">{categoryName(t.categoryId)}</span>
            {t.paymentMethod ? (
              <span className="project-chip" title={paymentMethodLabel(t.paymentMethod)}>
                {PAYMENT_METHODS.find((p) => p.id === t.paymentMethod)?.icon} {paymentMethodLabel(t.paymentMethod)}
              </span>
            ) : null}
            {t.investment ? (
              <button
                className="project-chip"
                style={{ color: 'var(--accent)', cursor: 'pointer', border: 'none' }}
                title={tr('finance.movimentacaoDeInvestimentoForaDe')}
                onClick={() => {
                  if (confirm(tr(t.type === 'income' ? 'finance.desmarcarInvestimentoReceita' : 'finance.desmarcarInvestimentoGasto')))
                    emSegundoPlano(setTransactionKind(t.id, 'normal'))
                }}
              >
                📈 {t.type === 'income' ? tr('finance.resgate') : tr('finance.aplicacao')}
              </button>
            ) : null}
            {t.transfer ? (
              <button
                className="project-chip"
                style={{ color: 'var(--accent)', cursor: 'pointer', border: 'none' }}
                title={tr('finance.transferenciaEntreSuasContasFora')}
                onClick={() => {
                  if (confirm(tr(t.type === 'income' ? 'finance.desmarcarTransferenciaReceita' : 'finance.desmarcarTransferenciaGasto')))
                    emSegundoPlano(setTransactionKind(t.id, 'normal'))
                }}
              >
                {tr('finance.transferencia')}
              </button>
            ) : null}
            {isRefund(t) ? (
              <span className="project-chip" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--warning)' }} title={tr('finance.estornoSemACompraOriginal')}>
                {tr('finance.estornoSemCompra')}
                <button
                  className="btn btn-sm"
                  style={{ padding: '0 4px', lineHeight: 1.2, background: 'transparent', border: 'none', color: 'var(--text-secondary)' }}
                  title={tr('finance.ignorarEsteEstornoTirarDos')}
                  onClick={() => {
                    if (confirm(tr('finance.ignorarEsteEstornoEleSai')))
                      emSegundoPlano(ignoreTransaction(t.id, 'Estorno (decidido à mão)'))
                  }}
                >
                  {tr('finance.ignorar')}
                </button>
              </span>
            ) : null}
            {t.installmentTotal && t.installmentNumber && !installmentOf(t.description) ? (
              <span className="project-chip" title={tr('finance.parcelaInformadaPeloBanco')}>
                {t.installmentNumber}/{t.installmentTotal}
              </span>
            ) : null}
            {t.recurring ? (
              <button
                className="project-chip"
                style={{ color: 'var(--accent)', cursor: 'pointer', border: 'none' }}
                title={tr('finance.recorrenteSeRepeteTodoMes')}
                onClick={() => {
                  const key = recurringKey(t.description, t.type)
                  if (key && confirm(tr('finance.desmarcarComoRecorrenteValePara', { description: t.description })))
                    emSegundoPlano(setRecurring(key, false))
                }}
              >
                {tr('finance.recorrente2')}
              </button>
            ) : suggestedKeys.has(recurringKey(t.description, t.type)) ? (
              <span className="project-chip" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }} title={tr('finance.possivelRecorrenteConfirmeOuDescarte')}>
                {tr('finance.recorrente3')}
                <button
                  className="btn btn-sm"
                  style={{ padding: '0 4px', lineHeight: 1.2, color: 'var(--success)', background: 'transparent', border: 'none' }}
                  title={tr('finance.confirmarComoRecorrente')}
                  onClick={() => setRecurring(recurringKey(t.description, t.type), true)}
                >
                  ✓
                </button>
                <button
                  className="btn btn-sm"
                  style={{ padding: '0 4px', lineHeight: 1.2, color: 'var(--danger)', background: 'transparent', border: 'none' }}
                  title={tr('finance.naoERecorrente')}
                  onClick={() => setRecurring(recurringKey(t.description, t.type), false)}
                >
                  ✕
                </button>
              </span>
            ) : null}
            {t.pending ? (
              <span className="project-chip" style={{ color: 'var(--warning)' }} title={tr('finance.pendenteNoBancoValorE')}>
                {tr('finance.pendente')}
              </span>
            ) : null}
            <span style={{ fontWeight: 600, color: t.type === 'income' ? 'var(--success)' : 'var(--danger)', minWidth: 90, textAlign: 'right' }}>
              {t.type === 'income' ? '+' : '−'}{formatMoney(t.amount, t.currency)}
            </span>
            <button className="btn btn-secondary btn-sm" onClick={() => setEditing(t)}>{tr('finance.editar')}</button>
            <button className="btn btn-danger btn-sm" onClick={() => removeTransaction(t.id)}>✕</button>
          </div>
        ))}
      </div>

      {editing && <TransactionEditor tx={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
