import React from 'react'
import type { LinkV2 } from '../../../../shared/links/tipos'
import { t } from '../../../i18n'
import { timeAgo } from '../../../utils/dates'
import { useLinksStore } from '../store/linksStore'
import { ItemMenu, Popover } from './Popover'
import { Avatar } from './ui'

/**
 * Linha da lista (densidade compacta ou confortável, colunas conforme as preferências de exibição).
 * Duas marcações DIFERENTES e visualmente distintas:
 *  - caixa à esquerda = seleção temporária para operações em massa;
 *  - ★ = "marcado" persistente (conjunto do "Abrir marcados").
 * URL completa fica no menu ⋯ (redigida) e em "Copiar URL"; a lista mostra só o domínio.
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
  onFiltrarTag,
  onAviso,
  onSugerirIa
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
  onAviso: (msg: string) => void
  onSugerirIa?: () => void
}): React.ReactElement {
  const categoria = useLinksStore((s) => s.categorias.find((c) => c.id === link.categoryId))
  const { densidade, mostrar, visao } = useLinksStore()
  const visto = link.lastOpenedAt ? timeAgo(link.lastOpenedAt) : null
  const maxTags = densidade === 'compacta' ? 2 : 6

  async function copiar(): Promise<void> {
    try {
      await navigator.clipboard.writeText(link.url)
      onAviso(link.sensivel ? t('links.linha.copiadoSensivel') : t('links.linha.copiado'))
    } catch {
      onAviso(t('links.linha.copiarFalhou'))
    }
  }

  return (
    <div className={`lk-linha lk-d-${densidade} ${selecionado ? 'selecionada' : ''} ${link.archivedAt ? 'arquivada' : ''}`}>
      <input type="checkbox" className="lk-sel" checked={selecionado} onChange={onSelecionar} aria-label={t('links.linha.selecionar', { titulo: link.title })} title={t('links.linha.selecaoDica')} />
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
        <div className="lk-linha-titulo">
          <button type="button" className="lk-titulo" onClick={onAbrir} disabled={!link.abrir} title={link.urlExibicao}>
            {link.title}
          </button>
          <span className="lk-dominio" title={link.urlExibicao}>
            {link.sensivel && <span aria-label={t('links.aviso.sensivel')}>🔒 </span>}
            {link.interno && <span aria-label={t('links.aviso.interno')}>🏠 </span>}
            {link.domain ?? link.urlExibicao}
          </span>
        </div>
        <div className="lk-linha-meta">
          {mostrar.finalidade && visao !== link.purpose && <span className={`lk-fin lk-fin-${link.purpose}`}>{t(`links.finalidade.${link.purpose}`)}</span>}
          {mostrar.categoria && categoria && (
            <span className="lk-cat" style={{ borderColor: categoria.color }}>
              {categoria.icon ? `${categoria.icon} ` : ''}
              {categoria.name}
            </span>
          )}
          {mostrar.tags &&
            link.tags.slice(0, maxTags).map((tg) => (
              <button key={tg.id} type="button" className="lk-chip lk-chip-tag" onClick={() => onFiltrarTag(tg.id)} title={t('links.linha.filtrarTag', { nome: tg.name })}>
                {tg.name}
              </button>
            ))}
          {mostrar.tags && link.tags.length > maxTags && <span className="lk-mais">+{link.tags.length - maxTags}</span>}
        </div>
      </div>
      {mostrar.acesso && (
        <span className="lk-visto" title={visto ? t('links.linha.aberturas', { count: link.openCount }) : t('links.linha.nuncaAbertoDica')}>
          {visto ?? (densidade === 'compacta' ? '—' : t('links.linha.nuncaAberto'))}
        </span>
      )}
      <div className="lk-acoes">
        <button type="button" className="btn btn-secondary btn-sm lk-abrir" onClick={onAbrir} disabled={!link.abrir} aria-label={t('links.acao.abrirTitulo', { titulo: link.title })} title={t('links.acao.abrir')}>
          ↗<span className="lk-abrir-txt"> {t('links.acao.abrir')}</span>
        </button>
        <Popover rotulo={t('links.linha.acoes', { titulo: link.title })} titulo={t('links.linha.maisAcoes')} conteudo="⋯" className="lk-mais-acoes">
          {(fechar) => (
            <>
              <ItemMenu
                onClick={() => {
                  fechar()
                  onEditar()
                }}
              >
                ✏️ {t('links.acao.editar')}
              </ItemMenu>
              <ItemMenu
                onClick={() => {
                  fechar()
                  void copiar()
                }}
              >
                📋 {t('links.linha.copiarUrl')}
              </ItemMenu>
              {onSugerirIa && (
                <ItemMenu
                  onClick={() => {
                    fechar()
                    onSugerirIa()
                  }}
                >
                  ✨ {t('links.ia.sugerirEste')}
                </ItemMenu>
              )}
              <div className="lk-pop-url" role="note" aria-label={t('links.linha.urlCompleta')}>
                {link.urlExibicao}
              </div>
              <ItemMenu
                onClick={() => {
                  fechar()
                  onArquivar()
                }}
              >
                {link.archivedAt ? `↩ ${t('links.acao.restaurar')}` : `🗄 ${t('links.acao.arquivar')}`}
              </ItemMenu>
              <ItemMenu
                perigo
                onClick={() => {
                  fechar()
                  onExcluir()
                }}
              >
                ✕ {t('links.acao.excluir')}
              </ItemMenu>
            </>
          )}
        </Popover>
      </div>
    </div>
  )
}
