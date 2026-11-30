import React, { useEffect, useId, useMemo, useRef, useState } from 'react'
import { nomeExibido, nomeKey, normalizarTexto } from '../../../../shared/links/url'
import type { SugestaoTag } from '../../../../shared/links/tipos'
import { t } from '../../../i18n'
import { sugestoesIniciaisDeTags } from '../lib/sugestoes'
import { useLinksStore } from '../store/linksStore'

interface Opcao {
  nome: string
  existente: boolean
  dica?: string
}

/**
 * Seletor de tags: chips + autocomplete determinístico (prefixo, contém, co-ocorrência, frequência — servidor),
 * criação rápida ("Criar …"), sugestões iniciais genéricas mostradas só como opção de criar (nada é semeado),
 * teclado (↑ ↓ Enter Tab Backspace Esc). Trabalha com NOMES; o servidor reaproveita por nameKey.
 */
export function TagPicker({ value, onChange, autoFocus }: { value: string[]; onChange: (nomes: string[]) => void; autoFocus?: boolean }): React.ReactElement {
  const [rascunho, setRascunho] = useState('')
  const [aberto, setAberto] = useState(false)
  const [ativo, setAtivo] = useState(0)
  const [sugestoes, setSugestoes] = useState<SugestaoTag[]>([])
  const listaId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const escolhidas = useMemo(() => new Set(value.map(nomeKey)), [value])
  const todas = useLinksStore((s) => s.tags)

  // Sem texto: pede ao servidor as que costumam andar junto das escolhidas (co-ocorrência) e as mais usadas.
  // Com texto: filtra NA HORA as tags já carregadas (sem esperar a rede), para que Enter nunca crie uma tag
  // nova quando já existe uma parecida (mesma regra do servidor: prefixo, depois contém, por uso).
  useEffect(() => {
    if (!aberto || rascunho.trim()) return
    let vivo = true
    const selecionadas = todas.filter((x) => escolhidas.has(nomeKey(x.name))).map((x) => x.id)
    window.api.links
      .tagSuggest({ selecionadas, limite: 8 })
      .then((s) => vivo && setSugestoes(s))
      .catch(() => vivo && setSugestoes([]))
    return () => {
      vivo = false
    }
  }, [rascunho, aberto, value.length])

  const locais: SugestaoTag[] = useMemo(() => {
    const pref = normalizarTexto(rascunho)
    if (!pref) return []
    const porUso = (a: { count: number; name: string }, b: { count: number; name: string }): number => b.count - a.count || a.name.localeCompare(b.name)
    const comeca = todas.filter((x) => nomeKey(x.name).startsWith(pref)).sort(porUso)
    const contem = todas.filter((x) => !nomeKey(x.name).startsWith(pref) && nomeKey(x.name).includes(pref)).sort(porUso)
    return [...comeca, ...contem].map((x) => ({ id: x.id, name: x.name, count: x.count, motivo: 'prefixo' as const }))
  }, [rascunho, todas])

  const opcoes: Opcao[] = useMemo(() => {
    const out: Opcao[] = []
    const vistos = new Set(escolhidas)
    const add = (o: Opcao): void => {
      const k = nomeKey(o.nome)
      if (!k || vistos.has(k)) return
      vistos.add(k)
      out.push(o)
    }
    for (const s of rascunho.trim() ? locais : sugestoes) add({ nome: s.name, existente: true, dica: String(s.count) })
    const r = nomeExibido(rascunho)
    if (r) add({ nome: r, existente: false })
    const pref = nomeKey(rascunho)
    for (const n of sugestoesIniciaisDeTags()) if (!pref || nomeKey(n).includes(pref)) add({ nome: n, existente: false, dica: t('links.tags.sugestao') })
    return out.slice(0, 10)
  }, [sugestoes, locais, rascunho, escolhidas])

  useEffect(() => setAtivo(0), [opcoes.length])

  function escolher(nome: string): void {
    const n = nomeExibido(nome)
    if (!n || escolhidas.has(nomeKey(n))) return
    onChange([...value, n])
    setRascunho('')
    inputRef.current?.focus()
  }

  function teclado(e: React.KeyboardEvent<HTMLInputElement>): void {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setAberto(true)
      setAtivo((a) => Math.min(a + 1, Math.max(0, opcoes.length - 1)))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setAtivo((a) => Math.max(0, a - 1))
    } else if (e.key === 'Enter' || (e.key === 'Tab' && rascunho.trim()) || e.key === ',') {
      if (!rascunho.trim() && e.key !== 'Enter') return
      if (!aberto && !rascunho.trim()) return
      e.preventDefault()
      const o = opcoes[ativo]
      escolher(o && aberto ? o.nome : rascunho)
    } else if (e.key === 'Backspace' && !rascunho && value.length) {
      onChange(value.slice(0, -1))
    } else if (e.key === 'Escape' && aberto) {
      e.stopPropagation()
      setAberto(false)
    }
  }

  return (
    <div className="lk-tagpicker" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setAberto(false)}>
      <div className="lk-tagpicker-campo" onClick={() => inputRef.current?.focus()}>
        {value.map((n) => (
          <span key={nomeKey(n)} className="lk-chip">
            {n}
            <button type="button" onClick={() => onChange(value.filter((x) => x !== n))} aria-label={t('links.tags.remover', { nome: n })}>
              ✕
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          value={rascunho}
          autoFocus={autoFocus}
          onChange={(e) => {
            setRascunho(e.target.value)
            setAberto(true)
          }}
          onFocus={() => setAberto(true)}
          onKeyDown={teclado}
          placeholder={value.length ? '' : t('links.tags.placeholder')}
          role="combobox"
          aria-expanded={aberto}
          aria-controls={listaId}
          aria-autocomplete="list"
          aria-activedescendant={aberto && opcoes[ativo] ? `${listaId}-${ativo}` : undefined}
          aria-label={t('links.campo.tags')}
        />
      </div>
      {aberto && opcoes.length > 0 && (
        <ul className="lk-tagpicker-lista" id={listaId} role="listbox">
          {opcoes.map((o, i) => (
            <li
              key={o.nome}
              id={`${listaId}-${i}`}
              role="option"
              aria-selected={i === ativo}
              className={i === ativo ? 'ativo' : ''}
              onMouseDown={(e) => {
                e.preventDefault()
                escolher(o.nome)
              }}
              onMouseEnter={() => setAtivo(i)}
            >
              <span>{o.existente ? o.nome : t('links.tags.criar', { nome: o.nome })}</span>
              {o.dica && <small>{o.dica}</small>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
