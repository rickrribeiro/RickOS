import React, { useEffect, useRef, useState } from 'react'
import { FINALIDADES, type Finalidade } from '../../../../shared/links/tipos'
import { validarUrl } from '../../../../shared/links/url'
import { t } from '../../../i18n'
import { useLinksStore } from '../store/linksStore'
import { mensagemDe } from './ui'

/**
 * Captura rápida: colar a URL → Enter → continuar. Só a URL é obrigatória. O destino (finalidade) aparece
 * SEMPRE escrito ao lado do botão: na visão de uma finalidade ele começa nela, à vista e trocável; nunca há
 * classificação silenciosa. Categoria é opcional. Nada de IA nem busca de conteúdo.
 * Ao lado: "Importar…" (várias URLs, OneTab, favoritos, JSON — LK-304).
 */
export function CapturaRapida({ finalidadeInicial, categoriaInicial, onSalvo, onDetalhes, onImportar, onExportar, onCapturarSafari, autoFocus }: {
  finalidadeInicial?: Finalidade
  categoriaInicial?: number | null
  onSalvo: (mensagem: string) => void
  onDetalhes: (url: string) => void
  /** Abre a importação de várias URLs / OneTab / favoritos / JSON (LK-304). */
  onImportar?: () => void
  onExportar?: () => void
  /** Captura de abas do Safari: só aparece no app desktop do macOS (LK-308). */
  onCapturarSafari?: () => void
  autoFocus?: boolean
}): React.ReactElement {
  const categorias = useLinksStore((s) => s.categorias)
  const [url, setUrl] = useState('')
  const [nome, setNome] = useState('')
  const [finalidade, setFinalidade] = useState<Finalidade>(finalidadeInicial ?? 'inbox')
  const [categoria, setCategoria] = useState<number | null>(categoriaInicial ?? null)
  const [opcoes, setOpcoes] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const ref = useRef<HTMLInputElement>(null)

  // trocou de visão: o destino acompanha (à vista), sem herdar escolhas de outra visão
  useEffect(() => setFinalidade(finalidadeInicial ?? 'inbox'), [finalidadeInicial])
  useEffect(() => setCategoria(categoriaInicial ?? null), [categoriaInicial])

  async function salvar(): Promise<void> {
    const v = validarUrl(url)
    if (!v.ok) {
      setErro(t(`links.urlInvalida.${v.motivo}`))
      return
    }
    setSalvando(true)
    setErro(null)
    try {
      await window.api.links.add({ url, title: nome.trim() || null, purpose: finalidade, categoryId: categoria })
      setUrl('') // só limpa depois de salvo: erro nunca perde o que foi colado
      setNome('')
      onSalvo(t('links.captura.salvoEm', { destino: t(`links.finalidade.${finalidade}`) }))
      ref.current?.focus()
    } catch (e) {
      setErro(mensagemDe(e))
    } finally {
      setSalvando(false)
    }
  }

  const categoriaAtual = categorias.find((c) => c.id === categoria)
  return (
    <div className="lk-captura-bloco">
      <div className="lk-captura">
        <input
          ref={ref}
          value={url}
          autoFocus={autoFocus}
          onChange={(e) => {
            setUrl(e.target.value)
            setErro(null)
          }}
          onKeyDown={(e) => e.key === 'Enter' && !salvando && void salvar()}
          placeholder={t('links.captura.placeholder')}
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          aria-label={t('links.captura.rotulo')}
          aria-invalid={!!erro}
          aria-describedby="lk-captura-destino"
        />
        {/* nome opcional: aparece quando há URL (sem ele, o título provisório é o endereço) */}
        {url.trim() && (
          <input
            className="lk-captura-nome"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !salvando && void salvar()}
            placeholder={t('links.captura.nomePlaceholder')}
            aria-label={t('links.captura.nomeRotulo')}
            maxLength={500}
          />
        )}
        <button type="button" className="btn btn-primary" onClick={() => void salvar()} disabled={!url.trim() || salvando}>
          {t('links.captura.salvar')}
        </button>
      </div>
      <div className="lk-captura-linha2">
        <span id="lk-captura-destino" className="lk-captura-destino">
          {t('links.captura.destino', { destino: t(`links.finalidade.${finalidade}`) })}
          {categoriaAtual && ` · ${categoriaAtual.icon ? `${categoriaAtual.icon} ` : ''}${categoriaAtual.name}`}
        </span>
        <button type="button" className="lk-link" aria-expanded={opcoes} onClick={() => setOpcoes(!opcoes)}>
          {opcoes ? t('links.captura.menosOpcoes') : t('links.captura.opcoes')}
        </button>
        <button type="button" className="lk-link" onClick={() => onDetalhes(url)}>
          {t('links.captura.detalhes')}
        </button>
        {onImportar && (
          <button type="button" className="lk-link lk-importar" onClick={onImportar}>
            ⇪ {t('links.imp.botao')}
          </button>
        )}
        {onExportar && (
          <button type="button" className="lk-link lk-importar" onClick={onExportar}>
            ⇩ {t('links.exp.botao')}
          </button>
        )}
        {onCapturarSafari && window.desktop?.safari && (
          <button type="button" className="lk-link lk-importar" onClick={onCapturarSafari}>
            🧭 {t('links.saf.botao')}
          </button>
        )}
      </div>
      {opcoes && (
        <div className="lk-captura-opcoes">
          <div className="lk-seg" role="radiogroup" aria-label={t('links.campo.finalidade')}>
            {FINALIDADES.map((f) => (
              <button key={f} type="button" role="radio" aria-checked={finalidade === f} className={finalidade === f ? 'on' : ''} onClick={() => setFinalidade(f)}>
                {t(`links.finalidade.${f}`)}
              </button>
            ))}
          </div>
          <select value={categoria ?? ''} onChange={(e) => setCategoria(e.target.value ? Number(e.target.value) : null)} aria-label={t('links.campo.categoria')}>
            <option value="">{t('links.categoria.nenhuma')}</option>
            {categorias.map((c) => (
              <option key={c.id} value={c.id}>
                {c.icon ? `${c.icon} ` : ''}
                {c.name}
              </option>
            ))}
          </select>
        </div>
      )}
      {erro && (
        <p className="lk-erro" role="alert">
          {erro}
        </p>
      )}
    </div>
  )
}
