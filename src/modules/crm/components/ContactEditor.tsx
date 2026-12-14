import React, { useRef, useState } from 'react'
import type { Contact } from '../../../../shared/chats'
import { useContactStore } from '../store/contactStore'
import { COUNTRIES, BRAZIL_STATES, BRAZIL, norm } from '../geo'
import type { ChatLabel, PersonNetwork } from '../../../../shared/chats'
import { PersonNetworks } from '../../chats/components/PersonNetworks'
import { TagChip } from './TagsModal'
import { t as tr } from '../../../i18n'

/** Campo de país com busca por texto (sem acentos): digita, filtra a lista e escolhe. */
function CountryPicker({ value, onChange }: { value: string; onChange: (v: string) => void }): React.ReactElement {
  const [query, setQuery] = useState(value)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)

  const q = norm(query.trim())
  // com o país já escolhido no campo, mostra a lista inteira; senão, filtra (prefixo primeiro)
  const showAll = !q || query === value
  const options = showAll
    ? COUNTRIES
    : [...COUNTRIES.filter((c) => norm(c).startsWith(q)), ...COUNTRIES.filter((c) => !norm(c).startsWith(q) && norm(c).includes(q))]

  function pick(c: string): void {
    onChange(c)
    setQuery(c)
    setOpen(false)
  }

  function onBlur(): void {
    setOpen(false)
    // texto que não é um país: volta para o valor atual (ou limpa, se apagou tudo)
    if (!query.trim()) { if (value) onChange(''); return }
    const exact = COUNTRIES.find((c) => norm(c) === q)
    if (exact) pick(exact)
    else setQuery(value)
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>): void {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setOpen(true)
      const next = Math.max(0, Math.min(options.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1)))
      setActive(next)
      listRef.current?.children[next]?.scrollIntoView({ block: 'nearest' })
    } else if (e.key === 'Enter' && open && options[active]) {
      e.preventDefault()
      pick(options[active])
    } else if (e.key === 'Escape' && open) {
      e.stopPropagation()
      setOpen(false)
    }
  }

  return (
    <div style={{ position: 'relative' }}>
      <input
        value={query}
        placeholder={tr('crm.digiteParaBuscar')}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); setActive(0) }}
        onFocus={(e) => { e.target.select(); setOpen(true); setActive(Math.max(0, COUNTRIES.indexOf(value))) }}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
      />
      {open && (
        <div
          ref={listRef}
          style={{
            position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 20, marginTop: 2,
            maxHeight: 220, overflowY: 'auto', background: 'var(--bg-secondary)',
            border: '1px solid var(--border)', borderRadius: 6, boxShadow: '0 6px 18px rgba(0,0,0,0.25)'
          }}
        >
          {options.length === 0 && <div style={{ padding: '6px 10px', fontSize: 13, color: 'var(--text-secondary)' }}>{tr('crm.nenhumPaisEncontrado')}</div>}
          {options.map((c, i) => (
            <div
              key={c}
              // mousedown (não click) para escolher antes do blur do input
              onMouseDown={(e) => { e.preventDefault(); pick(c) }}
              onMouseEnter={() => setActive(i)}
              style={{
                padding: '6px 10px', fontSize: 13, cursor: 'pointer',
                background: i === active ? 'var(--bg-tertiary)' : undefined,
                color: c === value ? 'var(--accent)' : 'var(--text-primary)'
              }}
            >
              {c}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** Create (contact=null) or edit a personal-CRM contact. */
export function ContactEditor({
  contact,
  labels = [],
  currentTags = [],
  onManageTags,
  networks = [],
  onClose
}: {
  contact: Contact | null
  labels?: ChatLabel[]
  currentTags?: ChatLabel[]
  onManageTags?: () => void
  /** Conversas vinculadas a esta pessoa na Central de Mensagens. */
  networks?: PersonNetwork[]
  onClose: () => void
}): React.ReactElement {
  const { create, update } = useContactStore()
  const [name, setName] = useState(contact?.name ?? '')
  const [location, setLocation] = useState(contact?.location ?? '')
  const [country, setCountry] = useState(contact?.country ?? '')
  const [state, setState] = useState(contact?.state ?? '')
  const [birthday, setBirthday] = useState(contact?.birthday ?? '')
  const [interests, setInterests] = useState(contact?.interests ?? '')
  const [context, setContext] = useState(contact?.context ?? '')
  const [nextFollowUp, setNextFollowUp] = useState(contact?.nextFollowUp ?? '')
  const [pickingDate, setPickingDate] = useState(false)
  const [priority, setPriority] = useState<'alta' | 'normal' | 'baixa'>(contact?.priority ?? 'normal')
  const [vip, setVip] = useState(!!contact?.vip)
  const [tagIds, setTagIds] = useState<Set<number>>(() => new Set(currentTags.map((t) => t.id)))
  const toggleTag = (id: number): void =>
    setTagIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const isBrazil = country === BRAZIL

  function onCountryChange(value: string): void {
    setCountry(value)
    if (value !== BRAZIL) setState('') // limpa a UF se não for mais Brasil
  }

  async function save(): Promise<void> {
    if (!name.trim()) return
    const fields = {
      name: name.trim(),
      location: location.trim() || null,
      country: country || null,
      state: state.trim() || null,
      birthday: birthday.trim() || null,
      interests: interests.trim() || null,
      context: context.trim() || null,
      nextFollowUp: nextFollowUp || null
    }
    let id = contact?.id
    if (contact) await update({ ...contact, ...fields })
    else id = (await create(fields)).id
    // prioridade/VIP alimentam a priorização da Central de Mensagens e o radar
    if (id && (priority !== (contact?.priority ?? 'normal') || vip !== !!contact?.vip)) {
      await window.api.chats.setContactPriority(id, priority, vip)
      await useContactStore.getState().refresh()
    }
    if (id) {
      const before = new Set(currentTags.map((t) => t.id))
      // ignora tags apagadas no "gerenciar" enquanto o editor estava aberto
      const add = [...tagIds].filter((t) => !before.has(t) && labels.some((l) => l.id === t))
      const remove = [...before].filter((t) => !tagIds.has(t))
      if (add.length || remove.length) await window.api.chats.setLabels('contact', [id], add, remove)
    }
    onClose()
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ minWidth: 420, maxWidth: 560 }}>
        <h2>{contact ? tr('crm.editarContato') : tr('crm.novaPessoa')}</h2>
        {networks.length > 0 && (
          <div className="editor-field">
            <label>{tr('crm.redes')}</label>
            <PersonNetworks items={networks} variant="rows" onNavigate={onClose} />
          </div>
        )}
        <div className="editor-row">
          <div className="editor-field">
            <label>{tr('crm.nome')}</label>
            <input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </div>
          <div className="editor-field">
            <label>{tr('crm.cidade')}</label>
            <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder={tr('crm.exLisboa')} />
          </div>
        </div>
        <div className="editor-row">
          <div className="editor-field">
            <label>{tr('crm.pais')}</label>
            <CountryPicker value={country} onChange={onCountryChange} />
          </div>
          <div className="editor-field">
            <label>{tr('crm.estado')} {isBrazil ? tr('crm.uf') : ''}</label>
            {isBrazil ? (
              <select value={state} onChange={(e) => setState(e.target.value)}>
                <option value="">{tr('crm.selecione')}</option>
                {BRAZIL_STATES.map((s) => (
                  <option key={s.uf} value={s.uf}>{s.uf} — {s.name}</option>
                ))}
              </select>
            ) : (
              <input value={state} onChange={(e) => setState(e.target.value)} placeholder={tr('crm.exCalifornia')} />
            )}
          </div>
        </div>
        <div className="editor-row">
          <div className="editor-field">
            <label>{tr('crm.aniversario')}</label>
            <input value={birthday} onChange={(e) => setBirthday(e.target.value)} placeholder={tr('crm.mmDdOuAaaaMm')} />
          </div>
          <div className="editor-field">
            <label>{tr('crm.proximoFollowUp')}</label>
            {/* vazio = sem data. O Safari mostra a data de hoje num <input type="date"> vazio,
                então o campo só aparece quando há data ou quando o usuário pede para definir. */}
            {nextFollowUp || pickingDate ? (
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  type="date"
                  value={nextFollowUp}
                  autoFocus={pickingDate && !nextFollowUp}
                  onChange={(e) => setNextFollowUp(e.target.value)}
                  style={{ flex: 1, minWidth: 0 }}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setNextFollowUp('')
                    setPickingDate(false)
                  }}
                  title={tr('crm.removerOFollowUp')}
                >
                  {nextFollowUp ? tr('crm.limpar') : tr('crm.cancelar')}
                </button>
              </div>
            ) : (
              <button type="button" className="btn btn-secondary btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setPickingDate(true)}>
                {tr('crm.semFollowUpDefinirData')}
              </button>
            )}
          </div>
        </div>
        <div className="editor-row">
          <div className="editor-field">
            <label>{tr('crm.prioridadeDoRelacionamento')}</label>
            <select value={priority} onChange={(e) => setPriority(e.target.value as 'alta' | 'normal' | 'baixa')}>
              <option value="alta">{tr('crm.alta')}</option>
              <option value="normal">{tr('crm.normal')}</option>
              <option value="baixa">{tr('crm.baixa')}</option>
            </select>
          </div>
          <div className="editor-field" style={{ justifyContent: 'flex-end' }}>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center', textTransform: 'none', letterSpacing: 0, fontSize: 13, color: 'var(--text-primary)' }}>
              <input type="checkbox" checked={vip} onChange={(e) => setVip(e.target.checked)} style={{ width: 'auto' }} /> {tr('crm.vipNaoDeixarEsquecer')}
            </label>
          </div>
        </div>
        <div className="editor-field">
          <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>{tr('crm.tags')}</span>
            {onManageTags && (
              <button type="button" className="crm-linkbtn" onClick={onManageTags}>{tr('crm.gerenciar')}</button>
            )}
          </label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {labels.length === 0 && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{tr('crm.nenhumaTagCriada')}</span>}
            {labels.map((l) => (
              <TagChip key={l.id} tag={l} active={tagIds.has(l.id)} onClick={() => toggleTag(l.id)} />
            ))}
          </div>
        </div>
        <div className="editor-field">
          <label>{tr('crm.interesses')}</label>
          <input value={interests} onChange={(e) => setInterests(e.target.value)} placeholder={tr('crm.exEscaladaVinhoNaturalIa')} />
        </div>
        <div className="editor-field">
          <label>{tr('crm.contextoOQueEstaRolando')}</label>
          <textarea rows={4} value={context} onChange={(e) => setContext(e.target.value)} placeholder={tr('crm.exFariaUmExameSemana')} />
        </div>
        <div className="modal-actions">
          <button className="btn btn-secondary btn-sm" onClick={onClose}>{tr('crm.cancelar')}</button>
          <button className="btn btn-primary btn-sm" onClick={save}>{tr('crm.salvar')}</button>
        </div>
      </div>
    </div>
  )
}
