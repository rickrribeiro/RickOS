import React, { useMemo, useState } from 'react'
import { FINALIDADES, type DadosLink, type Finalidade, type LinkV2 } from '../../../../shared/links/tipos'
import { classificarRisco, redigir, validarUrl } from '../../../../shared/links/url'
import { t } from '../../../i18n'
import { useLinksStore } from '../store/linksStore'
import { TagPicker } from './TagPicker'
import { Modal, mensagemDe } from './ui'

/**
 * Cadastro completo / edição. Progressive disclosure: URL, título, finalidade, categoria e tags à vista;
 * descrição, anotação, motivo, projetos e "marcado" em "Mais detalhes". Nada aqui chama IA.
 */
export function LinkEditor({ link, urlInicial, onClose, onSalvo }: { link?: LinkV2; urlInicial?: string; onClose: () => void; onSalvo?: (l: LinkV2) => void }): React.ReactElement {
  const { categorias, projetos } = useLinksStore()
  const [url, setUrl] = useState(link?.url ?? urlInicial ?? '')
  const [title, setTitle] = useState(link?.title ?? '')
  const [purpose, setPurpose] = useState<Finalidade>(link?.purpose ?? 'inbox')
  const [categoryId, setCategoryId] = useState<number | null>(link?.categoryId ?? null)
  const [tags, setTags] = useState<string[]>(link?.tags.map((x) => x.name) ?? [])
  const [description, setDescription] = useState(link?.description ?? '')
  const [note, setNote] = useState(link?.note ?? '')
  const [reason, setReason] = useState(link?.reason ?? '')
  const [projectIds, setProjectIds] = useState<number[]>(link?.projects.map((p) => p.id) ?? [])
  const [checked, setChecked] = useState(link?.checked ?? false)
  const [detalhes, setDetalhes] = useState(!!(link?.description || link?.note || link?.reason || link?.projects.length))
  const [verUrl, setVerUrl] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  const validacao = useMemo(() => (url.trim() ? validarUrl(url) : null), [url])
  const risco = useMemo(() => (validacao?.ok ? classificarRisco(url) : null), [url, validacao])
  // projetos encerrados só aparecem se já estiverem vinculados (ciclo de vida respeitado)
  const projetosVisiveis = projetos.filter((p) => !['encerrado', 'concluido'].includes(p.status ?? '') || projectIds.includes(p.id))

  async function salvar(): Promise<void> {
    if (!validacao?.ok) {
      setErro(t('links.erro.urlInvalida'))
      return
    }
    setSalvando(true)
    setErro(null)
    const dados: DadosLink = {
      url,
      title: title.trim() || null,
      purpose,
      categoryId,
      tags,
      description: description.trim() || null,
      note: note.trim() || null,
      reason: reason.trim() || null,
      projectIds,
      checked
    }
    try {
      const salvo = link ? await window.api.links.edit(link.id, dados) : await window.api.links.add(dados)
      onSalvo?.(salvo)
      onClose()
    } catch (e) {
      setErro(mensagemDe(e))
      setSalvando(false)
    }
  }

  return (
    <Modal titulo={link ? t('links.editor.editar') : t('links.editor.novo')} onClose={onClose} largo>
      <div className="lk-form" onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && void salvar()}>
        <label className="editor-field">
          <span>{t('links.campo.url')}</span>
          {link && risco?.sensivel && !verUrl ? (
            <div className="lk-url-redigida">
              <code>{redigir(url)}</code>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setVerUrl(true)}>
                {t('links.acao.verUrlCompleta')}
              </button>
            </div>
          ) : (
            <input value={url} onChange={(e) => setUrl(e.target.value)} autoFocus={!link} inputMode="url" autoComplete="off" spellCheck={false} />
          )}
          {validacao && !validacao.ok && <small className="lk-erro">{t(`links.urlInvalida.${validacao.motivo}`)}</small>}
          {risco?.sensivel && <small className="lk-aviso">🔒 {t('links.aviso.sensivel')}</small>}
          {risco?.interno && <small className="lk-aviso">🏠 {t('links.aviso.interno')}</small>}
        </label>
        <label className="editor-field">
          <span>{t('links.campo.titulo')}</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('links.campo.tituloPlaceholder')} autoFocus={!!link} />
        </label>
        <div className="lk-form-linha">
          <label className="editor-field">
            <span>{t('links.campo.finalidade')}</span>
            <select value={purpose} onChange={(e) => setPurpose(e.target.value as Finalidade)}>
              {FINALIDADES.map((f) => (
                <option key={f} value={f}>
                  {t(`links.finalidade.${f}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="editor-field">
            <span>{t('links.campo.categoria')}</span>
            <select value={categoryId ?? ''} onChange={(e) => setCategoryId(e.target.value ? Number(e.target.value) : null)}>
              <option value="">{t('links.categoria.nenhuma')}</option>
              {categorias.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.icon ? `${c.icon} ` : ''}
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="editor-field">
          <span>{t('links.campo.tags')}</span>
          <TagPicker value={tags} onChange={setTags} />
        </div>

        <button type="button" className="lk-disclosure" aria-expanded={detalhes} onClick={() => setDetalhes(!detalhes)}>
          {detalhes ? '▾' : '▸'} {t('links.editor.maisDetalhes')}
        </button>
        {detalhes && (
          <>
            <label className="editor-field">
              <span>{t('links.campo.descricao')}</span>
              <input value={description} onChange={(e) => setDescription(e.target.value)} />
            </label>
            <label className="editor-field">
              <span>{t('links.campo.motivo')}</span>
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('links.campo.motivoPlaceholder')} />
            </label>
            <label className="editor-field">
              <span>{t('links.campo.anotacao')}</span>
              <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
            </label>
            {projetosVisiveis.length > 0 && (
              <fieldset className="editor-field lk-projetos">
                <legend>{t('links.campo.projetos')}</legend>
                {projetosVisiveis.map((p) => (
                  <label key={p.id} className="lk-check">
                    <input
                      type="checkbox"
                      checked={projectIds.includes(p.id)}
                      onChange={(e) => setProjectIds(e.target.checked ? [...projectIds, p.id] : projectIds.filter((x) => x !== p.id))}
                    />
                    {p.name}
                  </label>
                ))}
              </fieldset>
            )}
            <label className="lk-check">
              <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
              {t('links.campo.marcado')}
            </label>
          </>
        )}

        {erro && (
          <p className="lk-erro" role="alert">
            {erro}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {t('links.acao.cancelar')}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void salvar()} disabled={salvando || !validacao?.ok}>
            {salvando ? t('links.acao.salvando') : t('links.acao.salvar')}
          </button>
        </div>
      </div>
    </Modal>
  )
}
