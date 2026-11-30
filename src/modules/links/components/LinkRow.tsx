import React from 'react'
import type { LinkV2 } from '../../../../shared/links/tipos'
import { t } from '../../../i18n'
import { timeAgo } from '../../../utils/dates'
import { useLinksStore } from '../store/linksStore'
import { Avatar } from './ui'

/**
 * Linha compacta. Duas marcações DIFERENTES:
 *  - caixa à esquerda = seleção temporária para operações em massa;
 *  - ★ = "marcado" persistente (conjunto do "Abrir marcados").
 */
export function LinkRow({
  link,
  selecionado,
  onSelecionar,
  onAbrir,
  onEditar,
  onArquivar,
  onExcluir,
  onMarcar,
  onFiltrarTag
}: {
  link: LinkV2
  selecionado: boolean
  onSelecionar: () => void
  onAbrir: () => void
  onEditar: () => void
  onArquivar: () => void
  onExcluir: () => void
  onMarcar: () => void
  onFiltrarTag: (tagId: number) => void
}): React.ReactElement {
  const categoria = useLinksStore((s) => s.categorias.find((c) => c.id === link.categoryId))
  const visto = link.lastOpenedAt ? t('links.linha.abertoHa', { tempo: timeAgo(link.lastOpenedAt) }) : t('links.linha.nuncaAberto')
  return (
    <div className={`lk-linha ${selecionado ? 'selecionada' : ''} ${link.archivedAt ? 'arquivada' : ''}`}>
      <input type="checkbox" className="lk-sel" checked={selecionado} onChange={onSelecionar} aria-label={t('links.linha.selecionar', { titulo: link.title })} />
      <button
        type="button"
        className={`lk-estrela ${link.checked ? 'on' : ''}`}
        onClick={onMarcar}
        aria-pressed={link.checked}
        title={link.checked ? t('links.linha.desmarcar') : t('links.linha.marcar')}
        aria-label={link.checked ? t('links.linha.desmarcar') : t('links.linha.marcar')}
      >
        {link.checked ? '★' : '☆'}
      </button>
      <Avatar dominio={link.domain} titulo={link.title} />
      <div className="lk-linha-corpo">
        <button type="button" className="lk-titulo" onClick={onAbrir} disabled={!link.abrir} title={link.urlExibicao}>
          {link.title}
        </button>
        <div className="lk-linha-meta">
          <span className="lk-dominio" title={link.urlExibicao}>
            {link.sensivel && <span aria-label={t('links.aviso.sensivel')}>🔒 </span>}
            {link.domain ?? link.urlExibicao}
          </span>
          {link.purpose !== 'inbox' && <span className={`lk-fin lk-fin-${link.purpose}`}>{t(`links.finalidade.${link.purpose}`)}</span>}
          {categoria && (
            <span className="lk-cat" style={{ borderColor: categoria.color }}>
              {categoria.icon ? `${categoria.icon} ` : ''}
              {categoria.name}
            </span>
          )}
          {link.tags.slice(0, 4).map((tg) => (
            <button key={tg.id} type="button" className="lk-chip lk-chip-tag" onClick={() => onFiltrarTag(tg.id)} title={t('links.linha.filtrarTag', { nome: tg.name })}>
              {tg.name}
            </button>
          ))}
          {link.tags.length > 4 && <span className="lk-mais">+{link.tags.length - 4}</span>}
          <span className="lk-visto" title={link.lastOpenedAt ? t('links.linha.aberturas', { count: link.openCount }) : t('links.linha.nuncaAbertoDica')}>
            {visto}
          </span>
        </div>
      </div>
      <div className="lk-acoes">
        <button type="button" className="btn btn-secondary btn-sm" onClick={onAbrir} disabled={!link.abrir}>
          {t('links.acao.abrir')}
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onEditar}>
          {t('links.acao.editar')}
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onArquivar} title={link.archivedAt ? t('links.acao.restaurar') : t('links.acao.arquivar')}>
          {link.archivedAt ? '↩' : '🗄'}
          <span className="lk-sr">{link.archivedAt ? t('links.acao.restaurar') : t('links.acao.arquivar')}</span>
        </button>
        <button type="button" className="btn btn-danger btn-sm" onClick={onExcluir} aria-label={t('links.acao.excluir')} title={t('links.acao.excluir')}>
          ✕
        </button>
      </div>
    </div>
  )
}
