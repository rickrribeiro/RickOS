import React, { useEffect, useState } from 'react'
import type { Investment, InvestmentHistory } from '../../../../shared/financas'
import type { InvestmentGroupDef } from '../../../../shared/finance'
import { useFinanceStore } from '../store/financeStore'
import { MonthNav } from '../components/MonthNav'
import { InvestmentSummary } from '../components/InvestmentSummary'
import { formatMoney, sumByCurrency, monthLabel, investmentValueAtMonth, shiftMonth, comparableInvestmentDelta } from '../util'
import { investmentGroup, resolveInvestmentGroup, type InvestmentDetails } from '../../../../shared/finance'
import { t, getLocale } from '../../../i18n'
import { emSegundoPlano } from '../../../utils/segundoPlano'

function parseDetails(raw: string | null | undefined): InvestmentDetails | null {
  if (!raw) return null
  try {
    return JSON.parse(raw) as InvestmentDetails
  } catch {
    return null
  }
}

/** "CDB · 100% CDI · vence 05/2027 · bruto R$ 1.234 · IR R$ 12" — para diferenciar investimentos de nome igual. */
function detailsLine(inv: Investment): string | null {
  const d = parseDetails(inv.details)
  if (!d) return null
  const parts: string[] = []
  if (d.code && d.code !== inv.name) parts.push(d.code)
  if (d.rateText) parts.push(d.rateText)
  if (d.dueDate) parts.push(`vence ${d.dueDate.slice(5, 7)}/${d.dueDate.slice(0, 4)}`)
  if (d.quantity != null && !['CDB', 'LCI', 'LCA', 'Tesouro'].includes(d.kind)) parts.push(`${d.quantity.toLocaleString(getLocale(), { maximumFractionDigits: 6 })} cotas`)
  if (d.gross != null && d.incomeTax) parts.push(`bruto ${formatMoney(d.gross, inv.currency)} · IR ${formatMoney(d.incomeTax, inv.currency)}`)
  if (d.iof) parts.push(`IOF ${formatMoney(d.iof, inv.currency)}`)
  return parts.join(' · ') || null
}

const CURRENCIES = ['BRL', 'USD', 'JPY', 'EUR']

/** Tag de variação vs. mês anterior: ▲ R$ 1.234,00 · +5,2% (some quando não houve mudança). */
function DeltaTag({ prev, curr, currency }: { prev: number | null; curr: number | null; currency: string }): React.ReactElement | null {
  if (prev == null || curr == null) return null
  const diff = curr - prev
  if (Math.abs(diff) < 0.005) return null
  const up = diff > 0
  const pct = prev !== 0 ? (diff / Math.abs(prev)) * 100 : null
  const pctText =
    pct != null
      ? ` · ${up ? '+' : '−'}${Math.abs(pct).toLocaleString(getLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`
      : ''
  return (
    <span className={`delta-tag ${up ? 'up' : 'down'}`} title={t('finance.variacaoEmRelacaoAoMes')}>
      {up ? '▲' : '▼'} {formatMoney(Math.abs(diff), currency)}
      {pctText}
    </span>
  )
}

/** A single investment row with an editable value for the selected month. */
function InvestmentRow({
  investment,
  value,
  prevValue,
  isExplicit,
  onSave,
  onRemove,
  onRename,
  groups,
  groupKey,
  onGroupChange
}: {
  investment: Investment
  onRename: (name: string) => void
  groups: InvestmentGroupDef[]
  groupKey: string // grupo efetivo
  onGroupChange: (key: string) => void
  value: number | null // carried-forward value for the month (null if none yet)
  prevValue: number | null // carried-forward value for the previous month
  isExplicit: boolean // true if there's a snapshot for this exact month
  onSave: (amount: number) => void
  onRemove: () => void
}): React.ReactElement {
  const [draft, setDraft] = useState(value != null ? String(value) : '')
  useEffect(() => {
    setDraft(value != null ? String(value) : '')
  }, [value, isExplicit])

  const [editingName, setEditingName] = useState(false)
  const [nameDraft, setNameDraft] = useState(investment.name)
  useEffect(() => setNameDraft(investment.name), [investment.name])

  function commitName(): void {
    setEditingName(false)
    // vazio = volta ao nome que veio do banco (se for do Open Finance)
    const n = nameDraft.trim() || investment.externalName?.trim() || ''
    if (n && n !== investment.name) onRename(n)
    else setNameDraft(investment.name)
  }

  const parsed = parseFloat(draft)
  const dirty = draft.trim() !== '' && !isNaN(parsed) && (value == null || parsed !== value)

  function commit(): void {
    if (isNaN(parsed)) return
    onSave(parsed)
  }

  return (
    <div className="list-row" style={{ flexWrap: 'wrap' }}>
      <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: '1 1 220px' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          {editingName ? (
            <input
              autoFocus
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              onFocus={(e) => e.target.select()}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                if (e.key === 'Escape') {
                  setNameDraft(investment.name)
                  setEditingName(false)
                }
              }}
              placeholder={investment.externalName ?? t('finance.nomeDoInvestimento')}
              title={t('finance.enterSalvaEscCancelaVazio')}
              style={{ flex: 1, minWidth: 0, fontSize: 14, padding: '2px 6px' }}
            />
          ) : (
            <>
              <span
                className="list-row-title"
                style={{ flex: '0 1 auto', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', cursor: 'text' }}
                title={t('finance.cliqueDuasVezesParaRenomear', { p0: investment.externalName ?? investment.name })}
                onDoubleClick={() => setEditingName(true)}
              >
                {investment.name}
              </span>
              <button
                className="btn btn-secondary btn-sm"
                style={{ padding: '0 6px', flexShrink: 0, alignSelf: 'center', lineHeight: 1.4 }}
                title={t('finance.renomearExNomeDaCaixinha')}
                onClick={() => setEditingName(true)}
              >
                ✎
              </button>
            </>
          )}
        </span>
        {detailsLine(investment) && <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{detailsLine(investment)}</span>}
      </div>
      {investment.type && <span className="project-chip">{investment.type}</span>}
      <select
        value={groupKey}
        onChange={(e) => onGroupChange(e.target.value)}
        title={t('finance.moverParaOutroGrupo')}
        style={{ fontSize: 11, padding: '1px 4px', maxWidth: 150 }}
      >
        {groups.map((g) => (
          <option key={g.key} value={g.key}>
            {g.icon} {g.label}
          </option>
        ))}
      </select>
      {investment.externalId && (
        <span
          className="project-chip"
          title={t('finance.sincronizadoDoOpenFinance', { p0: parseDetails(investment.details)?.syncedAt ? ' em ' + new Date(parseDetails(investment.details)!.syncedAt).toLocaleString(getLocale()) : '', p1: investment.externalName && investment.externalName !== investment.name ? ` · nome no banco: ${investment.externalName}` : '' })}
        >
          🏦
        </span>
      )}
      <span style={{ fontSize: 11, color: isExplicit ? 'var(--success)' : 'var(--text-muted)' }}>
        {isExplicit ? t('finance.registrado') : value != null ? t('finance.mantido') : t('finance.semValor')}
      </span>
      <DeltaTag prev={prevValue} curr={value} currency={investment.currency} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 'auto' }}>
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{investment.currency}</span>
        <input
          type="number"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && commit()}
          style={{ width: 110, textAlign: 'right' }}
          placeholder={t('finance.valor2')}
        />
        <button className="btn btn-primary btn-sm" onClick={commit} disabled={!dirty}>
          {t('finance.salvar')}
        </button>
        <button className="btn btn-danger btn-sm" onClick={onRemove} title={t('finance.encerrarAPartirDesteMes')}>
          ✕
        </button>
      </div>
    </div>
  )
}

/** Registro mais recente do investimento até `month` (inclusive), ou null. */
function latestAt(history: InvestmentHistory[], investmentId: number, month: string): InvestmentHistory | null {
  let best: InvestmentHistory | null = null
  for (const h of history) {
    if (h.investmentId === investmentId && h.month <= month && (!best || h.month > best.month)) best = h
  }
  return best
}

/** Investimento encerrado neste mês ou antes: permite reabrir com um valor ou excluir de vez. */
function ClosedRow({
  investment,
  closedSince,
  onReopen,
  onDeleteAll
}: {
  investment: Investment
  closedSince: string
  onReopen: (amount: number) => void
  onDeleteAll: () => void
}): React.ReactElement {
  const [draft, setDraft] = useState('')
  const parsed = parseFloat(draft)
  const ok = draft.trim() !== '' && !isNaN(parsed)
  return (
    <div className="list-row" style={{ opacity: 0.75 }}>
      <span className="list-row-title">{investment.name}</span>
      {investment.type && <span className="project-chip">{investment.type}</span>}
      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('finance.encerradoDesde')} {monthLabel(closedSince)}</span>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 'auto' }}>
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{investment.currency}</span>
        <input
          type="number"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && ok && onReopen(parsed)}
          style={{ width: 110, textAlign: 'right' }}
          placeholder={t('finance.valor2')}
        />
        <button className="btn btn-secondary btn-sm" onClick={() => onReopen(parsed)} disabled={!ok} title={t('finance.reabrirComEsteValorNeste')}>
          {t('finance.reabrir')}
        </button>
        <button className="btn btn-danger btn-sm" onClick={onDeleteAll} title={t('finance.excluirDeTodosOsMeses')}>
          🗑
        </button>
      </div>
    </div>
  )
}

/** Gerenciar grupos: renomear/trocar ícone/reordenar todos; criar e excluir os seus (os padrão ficam). */
function GroupsModal({ groups, counts, onChanged, onClose }: {
  groups: InvestmentGroupDef[]
  counts: Record<string, number>
  onChanged: () => Promise<void>
  onClose: () => void
}): React.ReactElement {
  const [newLabel, setNewLabel] = useState('')
  const [newIcon, setNewIcon] = useState('')

  async function create(): Promise<void> {
    if (!newLabel.trim()) return
    await window.api.investmentGroups.create(newLabel.trim(), newIcon.trim() || '📦')
    setNewLabel('')
    setNewIcon('')
    await onChanged()
  }
  async function save(g: InvestmentGroupDef, label: string, icon: string): Promise<void> {
    const l = label.trim()
    const ic = icon.trim() || '📦'
    if (!l || (l === g.label && ic === g.icon)) return
    await window.api.investmentGroups.update(g.key, l, ic)
    await onChanged()
  }
  async function move(g: InvestmentGroupDef, dir: -1 | 1): Promise<void> {
    await window.api.investmentGroups.move(g.key, dir)
    await onChanged()
  }
  async function remove(g: InvestmentGroupDef): Promise<void> {
    const n = counts[g.key] ?? 0
    const extra = n ? ' ' + t('finance.investimentosVoltamAoGrupo', { n }) : ''
    if (!confirm(t('finance.excluirOGrupo', { label: g.label, extra }))) return
    await window.api.investmentGroups.delete(g.key)
    await onChanged()
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ minWidth: 320, maxWidth: 520 }}>
        <h2>{t('finance.gruposDeInvestimento')}</h2>
        <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10 }}>
          {t('finance.osPadraoRecebemOsInvestimentos')}
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 380, overflowY: 'auto' }}>
          {groups.map((g, i) => (
            <div key={`${g.key}|${g.label}|${g.icon}`} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <div style={{ display: 'flex', flexDirection: 'column', fontSize: 10, lineHeight: 1 }}>
                <button className="btn btn-secondary btn-sm" style={{ padding: '1px 5px', minHeight: 0, lineHeight: 1 }} disabled={i === 0} onClick={() => move(g, -1)} title={t('finance.subir')}>▲</button>
                <button className="btn btn-secondary btn-sm" style={{ padding: '1px 5px', minHeight: 0, lineHeight: 1 }} disabled={i === groups.length - 1} onClick={() => move(g, 1)} title={t('finance.descer')}>▼</button>
              </div>
              <input
                defaultValue={g.icon}
                onBlur={(e) => save(g, g.label, e.target.value)}
                style={{ width: 40, flexShrink: 0, textAlign: 'center', padding: '4px 2px' }}
                title={t('finance.iconeEmoji')}
              />
              <input
                defaultValue={g.label}
                onBlur={(e) => save(g, e.target.value, g.icon)}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                style={{ flex: 1, minWidth: 0 }}
              />
              <span
                style={{ fontSize: 11, color: 'var(--text-muted)', width: 40, flexShrink: 0, textAlign: 'right', lineHeight: 1.2 }}
                title={g.builtin ? t('finance.grupoPadraoNaoPodeSer') : undefined}
              >
                {counts[g.key] ?? 0} {(counts[g.key] ?? 0) === 1 ? t('finance.item') : t('finance.itens')}
                {!!g.builtin && <><br />{t('finance.padrao')}</>}
              </span>
              {!g.builtin && (
                <button className="btn btn-danger btn-sm" style={{ flexShrink: 0 }} onClick={() => remove(g)} title={t('finance.excluirGrupo')}>✕</button>
              )}
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 6, marginTop: 12 }}>
          <input placeholder="🪙" value={newIcon} onChange={(e) => setNewIcon(e.target.value)} style={{ width: 44, textAlign: 'center' }} title={t('finance.iconeEmoji')} />
          <input
            placeholder={t('finance.novoGrupoExPrevidencia')}
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && create()}
            style={{ flex: 1, minWidth: 0 }}
          />
          <button className="btn btn-primary btn-sm" onClick={create} disabled={!newLabel.trim()}>{t('finance.criar')}</button>
        </div>
        <div className="modal-actions">
          <button className="btn btn-secondary btn-sm" onClick={onClose}>{t('finance.fechar')}</button>
        </div>
      </div>
    </div>
  )
}

export function InvestmentsPage(): React.ReactElement {
  const {
    investments,
    investmentHistory,
    investmentGroups,
    month,
    refresh,
    addInvestment,
    setInvestmentValue,
    removeInvestment,
    closeInvestment,
    renameInvestment,
    setInvestmentGroup
  } = useFinanceStore()
  const groupKeys = new Set(investmentGroups.map((g) => g.key))
  const groupOf = (i: Investment): string => resolveInvestmentGroup(i, groupKeys)
  const [groupsOpen, setGroupsOpen] = useState(false)
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set())
  const toggleGroup = (g: string): void =>
    setOpenGroups((cur) => {
      const next = new Set(cur)
      if (next.has(g)) next.delete(g)
      else next.add(g)
      return next
    })
  const [pluggyReady, setPluggyReady] = useState(false)
  const [syncBusy, setSyncBusy] = useState(false)
  const [syncMsg, setSyncMsg] = useState<{ text: string; ok: boolean } | null>(null)

  useEffect(() => {
    window.api.pluggy.status().then(setPluggyReady).catch(() => setPluggyReady(false))
  }, [])

  async function syncFromBank(): Promise<void> {
    setSyncBusy(true)
    setSyncMsg(null)
    try {
      const r = await window.api.pluggy.syncInvestments()
      let closedGone = 0
      if (r.vanished.length) {
        const list = r.vanished.slice(0, 10).map((v) => `• ${v.name}`).join('\n')
        const more = r.vanished.length > 10 ? `\n… e mais ${r.vanished.length - 10}` : ''
        if (confirm(t('finance.investimentoSNaoAparecemMais', { count: r.vanished.length, list, more }))) {
          const cur = new Date()
          const m = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}`
          for (const v of r.vanished) await window.api.investments.close(v.id, m)
          closedGone = r.vanished.length
        }
      }
      await refresh()
      const parts = [t('finance.inv.novos', { n: r.created }), t('finance.inv.atualizados', { n: r.updated }), t('finance.inv.encerrados', { n: r.closed + closedGone }), t('finance.inv.movimentacoes', { n: r.movements ?? 0 })]
      setSyncMsg({ text: t('finance.openFinanceValoresRegistradosNo', { p0: parts.join(', ') }), ok: true })
    } catch (e) {
      setSyncMsg({ text: e instanceof Error ? e.message : String(e), ok: false })
    } finally {
      setSyncBusy(false)
    }
  }
  const [name, setName] = useState('')
  const [group, setGroup] = useState('')
  const [amount, setAmount] = useState('')
  const [currency, setCurrency] = useState('BRL')

  useEffect(() => {
    emSegundoPlano(refresh())
  }, [])

  async function handleAdd(): Promise<void> {
    const v = parseFloat(amount)
    if (!name.trim() || isNaN(v) || !group) return
    await addInvestment(name.trim(), null, v, currency, group)
    setName('')
    setGroup('')
    setAmount('')
  }

  // per-currency total for the selected month (carry-forward values)
  const monthItems = investments.map((i) => ({
    currency: i.currency,
    amount: investmentValueAtMonth(investmentHistory, i.id, month) ?? 0
  }))
  const totals = sumByCurrency(monthItems)
  const grandTotal = monthItems.reduce((s2, i) => s2 + i.amount, 0)

  // por mês: ativos (têm valor), encerrados (último registro é um encerramento) e futuros (ainda não existiam → ocultos)
  const active: Investment[] = []
  const closed: { investment: Investment; since: string }[] = []
  for (const i of investments) {
    const last = latestAt(investmentHistory, i.id, month)
    if (!last) continue
    if (last.closed) closed.push({ investment: i, since: last.month })
    else active.push(i)
  }

  function handleClose(i: Investment): void {
    if (!confirm(t('finance.encerrarAPartirDeOs', { name: i.name, p1: monthLabel(month) }))) return
    emSegundoPlano(closeInvestment(i.id, month))
  }

  function handleDeleteAll(i: Investment): void {
    if (!confirm(t('finance.excluirDeTodosOsMeses2', { name: i.name }))) return
    emSegundoPlano(removeInvestment(i.id))
  }
  return (
    <div className="module-page">
      <div className="module-header">
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 700 }}>{t('finance.investimentos')}</h2>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            {t('finance.total3', { p0: monthLabel(month) })}{' '}
            {Object.entries(totals)
              .map(([c, v]) => formatMoney(v, c))
              .join(' · ') || formatMoney(0)}
          </p>
        </div>
        <MonthNav />
      </div>

      <InvestmentSummary />

      <div className="chart-section" style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <input placeholder={t('finance.nome')} value={name} onChange={(e) => setName(e.target.value)} style={{ flex: 1, minWidth: 120 }} />
          <select value={group} onChange={(e) => setGroup(e.target.value)} title={t('finance.grupoDoInvestimento')}>
            <option value="">{t('finance.grupo')}</option>
            {investmentGroups.map((g) => (
              <option key={g.key} value={g.key}>
                {g.icon} {g.label}
              </option>
            ))}
          </select>
          <input type="number" placeholder={t('finance.valorInicial')} value={amount} onChange={(e) => setAmount(e.target.value)} style={{ width: 120 }} />
          <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <button className="btn btn-primary btn-sm" onClick={handleAdd} disabled={!name.trim() || !group || isNaN(parseFloat(amount))}>
            {t('finance.adicionar')}
          </button>
          <button className="btn btn-secondary btn-sm" onClick={() => setGroupsOpen(true)} title={t('finance.criarRenomearEReordenarGrupos')}>
            {t('finance.grupos')}
          </button>
        </div>
        {pluggyReady && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 10 }}>
            <button className="btn btn-secondary btn-sm" onClick={syncFromBank} disabled={syncBusy} title={t('finance.buscaSeusInvestimentosNoBanco')}>
              {syncBusy ? t('finance.atualizando') : t('finance.atualizarDoOpenFinance')}
            </button>
            {syncMsg && <span style={{ fontSize: 12, color: syncMsg.ok ? 'var(--success)' : 'var(--danger)' }}>{syncMsg.text}</span>}
          </div>
        )}
        <p style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 8 }}>
          {t('finance.registreOValorDeCada')}
        </p>
      </div>

      <div className="list-stack">
        {active.length === 0 && <div className="empty-hint">{t('finance.nenhumInvestimentoNesteMes')}</div>}
        {investmentGroups.map((g) => {
          const items = active.filter((i) => groupOf(i) === g.key)
          if (!items.length && g.key === 'outros') return null
          const prevMonthKey = shiftMonth(month, -1)
          const val = (i: Investment, m: string): number => investmentValueAtMonth(investmentHistory, i.id, m) ?? 0
          const total = items.reduce((s2, i) => s2 + val(i, month), 0)
          // variação do grupo só entre itens com valor nos dois meses
          const cmpG = comparableInvestmentDelta(
            [...items, ...closed.map((c) => c.investment).filter((ci) => groupOf(ci) === g.key)].map((i) => i.id),
            investmentHistory,
            month
          )
          const share = grandTotal > 0 ? (total / grandTotal) * 100 : 0
          const open = openGroups.has(g.key)
          return (
            <div key={g.key} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <button
                className="list-row"
                style={{ cursor: items.length ? 'pointer' : 'default', textAlign: 'left', width: '100%', opacity: items.length ? 1 : 0.55, font: 'inherit', color: 'inherit' }}
                onClick={() => items.length && toggleGroup(g.key)}
                disabled={!items.length}
                title={items.length ? (open ? t('finance.fecharDetalhes') : t('finance.verCadaInvestimento')) : t('finance.nenhumInvestimentoNesteGrupo')}
              >
                <span style={{ fontSize: 18 }}>{g.icon}</span>
                <span className="list-row-title" style={{ fontWeight: 600 }}>
                  {g.label}
                  <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--text-muted)', marginLeft: 6 }}>
                    {items.length} {items.length === 1 ? t('finance.item') : t('finance.itens')}
                  </span>
                </span>
                {items.length > 0 && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{share.toLocaleString(getLocale(), { maximumFractionDigits: 1 })}%</span>}
                {cmpG && items.length > 0 && <DeltaTag prev={cmpG.prev} curr={cmpG.now} currency="BRL" />}
                <span style={{ marginLeft: 'auto', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{formatMoney(total)}</span>
                <span style={{ width: 16, textAlign: 'center', color: 'var(--text-muted)' }}>{items.length ? (open ? '▲' : '▼') : ''}</span>
              </button>
              {open && (
                <div className="list-stack" style={{ marginLeft: 14, paddingLeft: 10, borderLeft: '2px solid var(--border)' }}>
                  {items
                    .slice()
                    .sort((a, b) => val(b, month) - val(a, month))
                    .map((i) => {
                      const explicit = investmentHistory.some((h) => h.investmentId === i.id && h.month === month)
                      const value = investmentValueAtMonth(investmentHistory, i.id, month)
                      const prevValue = investmentValueAtMonth(investmentHistory, i.id, prevMonthKey)
                      return (
                        <InvestmentRow
                          key={`${i.id}|${month}`}
                          investment={i}
                          value={value}
                          prevValue={prevValue}
                          isExplicit={explicit}
                          onSave={(v) => setInvestmentValue(i.id, month, v)}
                          onRemove={() => handleClose(i)}
                          onRename={(n) => renameInvestment(i.id, n)}
                          groups={investmentGroups}
                          groupKey={groupOf(i)}
                          // voltar ao grupo do tipo limpa a escolha (segue a inferência)
                          onGroupChange={(k) => setInvestmentGroup(i.id, k === investmentGroup(i.type, i.name) ? null : k)}
                        />
                      )
                    })}
                </div>
              )}
            </div>
          )
        })}
        {active.length > 0 && (
          <button className="btn btn-secondary btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setOpenGroups(openGroups.size ? new Set() : new Set(investmentGroups.map((g) => g.key)))}>
            {openGroups.size ? t('finance.fecharTodos') : t('finance.verDetalhesDeTodos')}
          </button>
        )}
      </div>

      {groupsOpen && (
        <GroupsModal
          groups={investmentGroups}
          counts={investments.reduce<Record<string, number>>((acc, i) => {
            const k = groupOf(i)
            acc[k] = (acc[k] ?? 0) + 1
            return acc
          }, {})}
          onChanged={refresh}
          onClose={() => setGroupsOpen(false)}
        />
      )}

      {closed.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
            {t('finance.encerrados', { count: closed.length })}
          </div>
          <div className="list-stack">
            {closed.map(({ investment, since }) => (
              <ClosedRow
                key={`${investment.id}|${month}`}
                investment={investment}
                closedSince={since}
                onReopen={(v) => setInvestmentValue(investment.id, month, v)}
                onDeleteAll={() => handleDeleteAll(investment)}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
