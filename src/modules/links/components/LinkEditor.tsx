import React, { useMemo, useState } from 'react'
import { FINALIDADES, INTENCOES, type DadosLink, type Finalidade, type IntencaoConsumo, type LinkV2 } from '../../../../shared/links/tipos'
import type { RegraRecorrencia } from '../../../../shared/links/recorrencia'
import { CamposRecorrencia } from './Rotina'
import { ResumoBloco } from './Enriquecimento'
import { classificarRisco, redigir, validarUrl } from '../../../../shared/links/url'
import { t } from '../../../i18n'
import { useLinksStore } from '../store/linksStore'
import { BuscarTitulo } from './BuscarTitulo'
import { TagPicker } from './TagPicker'
import { Modal, mensagemDe } from './ui'

/**
 * Cadastro completo / edição. Essencial à vista (URL, título, finalidade, categoria, tags, anotação); o resto em
 * "Mais detalhes" (descrição, motivo, projetos, marcado) — campos de fases futuras entram nessa área.
 * Erros (validação ou servidor) nunca descartam o que foi digitado; fechar com alterações pede confirmação.
 * Nada aqui chama IA.
 */
export function LinkEditor({ link, urlInicial, finalidadeInicial, onClose, onSalvo, onResumir }: {
  link?: LinkV2
  urlInicial?: string
  finalidadeInicial?: Finalidade
  onClose: () => void
  onSalvo?: (l: LinkV2) => void
  /** L7: pedir (com confirmação) para gerar/atualizar o resumo. */
  onResumir?: () => void
}): React.ReactElement {
  const { categorias, projetos, carregarApoio } = useLinksStore()
  const inicial = useMemo(
    () => ({
      url: link?.url ?? urlInicial ?? '',
      title: link?.title ?? '',
      purpose: link?.purpose ?? finalidadeInicial ?? ('inbox' as Finalidade),
      categoryId: link?.categoryId ?? null,
      tags: link?.tags.map((x) => x.name) ?? [],
      note: link?.note ?? '',
      description: link?.description ?? '',
      reason: link?.reason ?? '',
      projectIds: link?.projects.map((p) => p.id) ?? [],
      checked: link?.checked ?? false,
      recurrence: link?.recurrence ?? (null as RegraRecorrencia | null),
      consumeIntent: link?.consumeIntent ?? (null as IntencaoConsumo | null)
    }),
    [link?.id]
  )
  const [f, setF] = useState(inicial)
  const set = <K extends keyof typeof inicial>(k: K, v: (typeof inicial)[K]): void => setF((x) => ({ ...x, [k]: v }))
  const [detalhes, setDetalhes] = useState(!!(link?.description || link?.reason || link?.projects.length))
  const [verUrl, setVerUrl] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [confirmandoSaida, setConfirmandoSaida] = useState(false)
  const [novaCategoria, setNovaCategoria] = useState<string | null>(null)

  const sujo = JSON.stringify(f) !== JSON.stringify(inicial)
  const validacao = useMemo(() => (f.url.trim() ? validarUrl(f.url) : null), [f.url])
  const risco = useMemo(() => (validacao?.ok ? classificarRisco(f.url) : null), [f.url, validacao])
  // projetos encerrados só aparecem se já estiverem vinculados (ciclo de vida respeitado)
  const projetosVisiveis = projetos.filter((p) => !['encerrado', 'concluido'].includes(p.status ?? '') || f.projectIds.includes(p.id))

  const fechar = (): void => (sujo && !salvando ? setConfirmandoSaida(true) : onClose())

  async function salvar(): Promise<void> {
    if (!validacao?.ok) {
      setErro(validacao ? t(`links.urlInvalida.${validacao.motivo}`) : t('links.urlInvalida.vazia'))
      return
    }
    setSalvando(true)
    setErro(null)
    const dados: DadosLink = {
      url: f.url,
      title: f.title.trim() || null,
      purpose: f.purpose,
      categoryId: f.categoryId,
      tags: f.tags,
      note: f.note.trim() || null,
      description: f.description.trim() || null,
      reason: f.reason.trim() || null,
      projectIds: f.projectIds,
      checked: f.checked,
      // recorrência só vale para Primários: mudar de finalidade remove a regra
      recurrence: f.purpose === 'primary' ? f.recurrence : null,
      consumeIntent: f.consumeIntent
    }
    try {
      const salvo = link ? await window.api.links.edit(link.id, dados) : await window.api.links.add(dados)
      onSalvo?.(salvo)
      onClose()
    } catch (e) {
      setErro(mensagemDe(e)) // o formulário fica como está
      setSalvando(false)
    }
  }

  async function criarCategoria(): Promise<void> {
    if (!novaCategoria?.trim()) return
    try {
      const c = await window.api.links.categoryCreate({ name: novaCategoria })
      await carregarApoio()
      set('categoryId', c.id)
      setNovaCategoria(null)
    } catch (e) {
      setErro(mensagemDe(e))
    }
  }

  return (
    <Modal titulo={link ? t('links.editor.editar') : t('links.editor.novo')} onClose={fechar} largo>
      <div className="lk-form" onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && void salvar()}>
        <label className="editor-field">
          <span>{t('links.campo.url')}</span>
          {link && risco?.sensivel && !verUrl ? (
            <div className="lk-url-redigida">
              <code>{redigir(f.url)}</code>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setVerUrl(true)}>
                {t('links.acao.verUrlCompleta')}
              </button>
            </div>
          ) : (
            <input
              value={f.url}
              onChange={(e) => set('url', e.target.value)}
              autoFocus={!link}
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={!!validacao && !validacao.ok}
            />
          )}
          {validacao && !validacao.ok && <small className="lk-erro">{t(`links.urlInvalida.${validacao.motivo}`)}</small>}
          {risco?.sensivel && <small className="lk-aviso">🔒 {t('links.aviso.sensivel')}</small>}
          {risco?.interno && <small className="lk-aviso">🏠 {t('links.aviso.interno')}</small>}
        </label>
        <label className="editor-field">
          <span>{t('links.campo.titulo')}</span>
          <input value={f.title} onChange={(e) => set('title', e.target.value)} placeholder={t('links.campo.tituloPlaceholder')} autoFocus={!!link} />
          {validacao?.ok && <BuscarTitulo alvo={link && f.url === link.url ? { id: link.id } : { url: f.url }} atual={f.title} interno={risco?.interno} onUsar={(x) => set('title', x)} />}
        </label>

        <div className="editor-field">
          <span id="lk-ed-fin">{t('links.campo.finalidade')}</span>
          <div className="lk-seg" role="radiogroup" aria-labelledby="lk-ed-fin">
            {FINALIDADES.map((x) => (
              <button key={x} type="button" role="radio" aria-checked={f.purpose === x} className={f.purpose === x ? 'on' : ''} onClick={() => set('purpose', x)}>
                {t(`links.finalidade.${x}`)}
              </button>
            ))}
          </div>
        </div>

        {link && onResumir && <ResumoBloco link={link} onAtualizar={onResumir} onAviso={(m) => setErro(m)} />}
        {f.purpose === 'primary' && <CamposRecorrencia valor={f.recurrence} onChange={(r) => set('recurrence', r)} />}
        {f.purpose !== 'library' && (
          <label className="editor-field">
            <span>{t('links.consumo.intencaoRotulo')}</span>
            <select value={f.consumeIntent ?? ''} onChange={(e) => set('consumeIntent', (e.target.value || null) as IntencaoConsumo | null)}>
              <option value="">{t('links.consumo.semIntencao')}</option>
              {INTENCOES.map((x) => (
                <option key={x} value={x}>
                  {t(`links.consumo.intencao.${x}`)}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="editor-field">
          <span>{t('links.campo.categoria')}</span>
          {novaCategoria === null ? (
            <div className="lk-linha-campo">
              <select value={f.categoryId ?? ''} onChange={(e) => set('categoryId', e.target.value ? Number(e.target.value) : null)} aria-label={t('links.campo.categoria')}>
                <option value="">{t('links.categoria.nenhuma')}</option>
                {categorias.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.icon ? `${c.icon} ` : ''}
                    {c.name}
                  </option>
                ))}
              </select>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setNovaCategoria('')}>
                {t('links.editor.novaCategoria')}
              </button>
            </div>
          ) : (
            <div className="lk-linha-campo">
              <input
                value={novaCategoria}
                autoFocus
                onChange={(e) => setNovaCategoria(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    e.stopPropagation()
                    void criarCategoria()
                  } else if (e.key === 'Escape') {
                    e.stopPropagation()
                    setNovaCategoria(null)
                  }
                }}
                placeholder={t('links.organizar.novaCategoria')}
                aria-label={t('links.organizar.novaCategoria')}
              />
              <button type="button" className="btn btn-primary btn-sm" disabled={!novaCategoria.trim()} onClick={() => void criarCategoria()}>
                {t('links.acao.adicionar')}
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setNovaCategoria(null)}>
                {t('links.acao.cancelar')}
              </button>
            </div>
          )}
        </div>

        <div className="editor-field">
          <span>{t('links.campo.tags')}</span>
          <TagPicker value={f.tags} onChange={(v) => set('tags', v)} />
        </div>
        <label className="editor-field">
          <span>{t('links.campo.anotacao')}</span>
          <textarea value={f.note} onChange={(e) => set('note', e.target.value)} rows={2} placeholder={t('links.campo.anotacaoPlaceholder')} />
        </label>

        <button type="button" className="lk-disclosure" aria-expanded={detalhes} onClick={() => setDetalhes(!detalhes)}>
          {detalhes ? '▾' : '▸'} {t('links.editor.maisDetalhes')}
        </button>
        {detalhes && (
          <div className="lk-form-detalhes">
            <label className="editor-field">
              <span>{t('links.campo.descricao')}</span>
              <input value={f.description} onChange={(e) => set('description', e.target.value)} />
            </label>
            <label className="editor-field">
              <span>{t('links.campo.motivo')}</span>
              <input value={f.reason} onChange={(e) => set('reason', e.target.value)} placeholder={t('links.campo.motivoPlaceholder')} />
            </label>
            {projetosVisiveis.length > 0 && (
              <fieldset className="editor-field lk-projetos">
                <legend>{t('links.campo.projetos')}</legend>
                {projetosVisiveis.map((p) => (
                  <label key={p.id} className="lk-check">
                    <input
                      type="checkbox"
                      checked={f.projectIds.includes(p.id)}
                      onChange={(e) => set('projectIds', e.target.checked ? [...f.projectIds, p.id] : f.projectIds.filter((x) => x !== p.id))}
                    />
                    {p.name}
                  </label>
                ))}
              </fieldset>
            )}
            <label className="lk-check">
              <input type="checkbox" checked={f.checked} onChange={(e) => set('checked', e.target.checked)} />
              {t('links.campo.marcado')}
            </label>
          </div>
        )}

        {erro && (
          <p className="lk-erro" role="alert">
            {erro}
          </p>
        )}
        {confirmandoSaida ? (
          <div className="lk-sair" role="alert">
            <span>{t('links.editor.descartarPergunta')}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setConfirmandoSaida(false)}>
              {t('links.editor.continuarEditando')}
            </button>
            <button type="button" className="btn btn-danger btn-sm" onClick={onClose}>
              {t('links.editor.descartar')}
            </button>
          </div>
        ) : (
          <div className="modal-actions">
            <span className="lk-atalho">{t('links.editor.atalhoSalvar')}</span>
            <button type="button" className="btn btn-secondary" onClick={fechar}>
              {t('links.acao.cancelar')}
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void salvar()} disabled={salvando || !validacao?.ok}>
              {salvando ? t('links.acao.salvando') : t('links.acao.salvar')}
            </button>
          </div>
        )}
      </div>
    </Modal>
  )
}
