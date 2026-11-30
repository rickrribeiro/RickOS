import React, { useState } from 'react'
import type { LinkV2 } from '../../../../shared/links/tipos'
import { t } from '../../../i18n'
import { timeAgo } from '../../../utils/dates'
import { useLinksStore } from '../store/linksStore'
import { ItemMenu, Popover } from './Popover'
import { Avatar } from './ui'
import { rotuloRegra } from './Rotina'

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
  onSugerirIa,
  onAcao,
  onConcluir,
  onColecoes,
  extras,
  card = false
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
  /** Ação no servidor com erro tratado pela página (fila, consumo). */
  onAcao?: (fn: () => Promise<unknown>) => void
  onConcluir?: () => void
  onColecoes?: () => void
  /** Ações extras do menu ⋯ (ícone, rótulo, ação). */
  extras?: Array<[string, string, () => void]>
  /** Apresentação em card (L2b). */
  card?: boolean
}): React.ReactElement {
  const categoria = useLinksStore((s) => s.categorias.find((c) => c.id === link.categoryId))
  const { densidade, mostrar, visao } = useLinksStore()
  const visto = link.lastOpenedAt ? timeAgo(link.lastOpenedAt) : null
  const maxTags = card ? 3 : densidade === 'compacta' ? 2 : 6
  // renomear no lugar: duplo clique no nome (Enter salva, Esc cancela)
  const [renomeando, setRenomeando] = useState<string | null>(null)
  function salvarNome(): void {
    const novo = renomeando?.trim()
    setRenomeando(null)
    if (!novo || novo === link.title) return
    const fn = (): Promise<unknown> => window.api.links.edit(link.id, { title: novo })
    if (onAcao) onAcao(fn)
    else void fn().catch((e) => onAviso(e instanceof Error ? e.message : String(e)))
  }

  async function copiar(): Promise<void> {
    try {
      await navigator.clipboard.writeText(link.url)
      onAviso(link.sensivel ? t('links.linha.copiadoSensivel') : t('links.linha.copiado'))
    } catch {
      onAviso(t('links.linha.copiarFalhou'))
    }
  }

  return (
    <div className={`lk-linha ${card ? 'lk-card' : `lk-d-${densidade}`} ${selecionado ? 'selecionada' : ''} ${link.archivedAt ? 'arquivada' : ''}`}>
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
          {renomeando !== null ? (
            <input
              className="lk-renomear"
              value={renomeando}
              autoFocus
              maxLength={500}
              onChange={(e) => setRenomeando(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') salvarNome()
                if (e.key === 'Escape') setRenomeando(null)
              }}
              onBlur={salvarNome}
              aria-label={t('links.linha.renomear')}
            />
          ) : (
            <button type="button" className="lk-titulo" onClick={onAbrir} onDoubleClick={(e) => (e.preventDefault(), setRenomeando(link.title))} disabled={!link.abrir} title={`${link.urlExibicao}\n${t('links.linha.renomearDica')}`}>
              {link.title}
            </button>
          )}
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
          {mostrar.tags && link.tags.length > maxTags && (
            <Popover rotulo={t('links.linha.maisTags', { count: link.tags.length - maxTags })} conteudo={`+${link.tags.length - maxTags}`} className="lk-mais-tags">
              {(fechar) => (
                <div className="lk-tags-todas">
                  {link.tags.slice(maxTags).map((tg) => (
                    <button
                      key={tg.id}
                      type="button"
                      className="lk-chip lk-chip-tag"
                      onClick={() => {
                        fechar()
                        onFiltrarTag(tg.id)
                      }}
                    >
                      {tg.name}
                    </button>
                  ))}
                </div>
              )}
            </Popover>
          )}
          {link.recurrence && link.purpose === 'primary' && <span className="lk-rotina" title={t('links.rec.titulo')}>🔁 {rotuloRegra(link.recurrence)}</span>}
          {link.consumeIntent && <span className="lk-chip lk-intencao">{t(`links.consumo.intencao.${link.consumeIntent}`)}</span>}
          {link.consumeState === 'in_progress' && <span className="lk-estado-consumo">▶ {t('links.consumo.estado.in_progress')}</span>}
          {link.consumeState === 'done' && <span className="lk-estado-consumo feito">✓ {t('links.consumo.estado.done')}</span>}
          {link.queuePosition !== null && <span className="lk-rotina" title={t('links.fila.titulo')}>⏫ {t('links.fila.naFila')}</span>}
          {link.resumo && (
            <span className="lk-rotina" title={link.resumo.summary}>
              📝
            </span>
          )}
        </div>
      </div>
      {mostrar.acesso && (
        <span className="lk-visto" title={visto ? t('links.linha.aberturas', { count: link.openCount }) : t('links.linha.nuncaAbertoDica')}>
          {visto ?? (densidade === 'compacta' ? '—' : t('links.linha.nuncaAberto'))}
        </span>
      )}
      <div className="lk-acoes">
        <button type="button" className="btn btn-secondary btn-sm lk-editar" onClick={onEditar} aria-label={t('links.acao.editar')} title={t('links.acao.editar')}>
          ✏️
        </button>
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
              {extras?.map(([ico, rot, fn]) => (
                <ItemMenu
                  key={rot}
                  onClick={() => {
                    fechar()
                    fn()
                  }}
                >
                  {ico} {rot}
                </ItemMenu>
              ))}
              {onColecoes && (
                <ItemMenu
                  onClick={() => {
                    fechar()
                    onColecoes()
                  }}
                >
                  🧺 {t('links.col.menu')}
                </ItemMenu>
              )}
              {onAcao && (
                <ItemMenu
                  onClick={() => {
                    fechar()
                    onAcao(() => (link.queuePosition === null ? window.api.links.filaAdicionar([link.id]) : window.api.links.filaRemover([link.id])))
                  }}
                >
                  ⏫ {link.queuePosition === null ? t('links.fila.adicionar') : t('links.fila.remover')}
                </ItemMenu>
              )}
              {onAcao && link.consumeState !== 'in_progress' && link.consumeState !== 'done' && link.purpose !== 'library' && (
                <ItemMenu
                  onClick={() => {
                    fechar()
                    onAcao(() => window.api.links.edit(link.id, { consumeState: 'in_progress' }))
                  }}
                >
                  ▶ {t('links.consumo.iniciar')}
                </ItemMenu>
              )}
              {onConcluir && link.consumeState !== 'done' && (
                <ItemMenu
                  onClick={() => {
                    fechar()
                    onConcluir()
                  }}
                >
                  ✓ {t('links.consumo.concluir')}
                </ItemMenu>
              )}
              {onAcao && link.consumeState === 'done' && (
                <ItemMenu
                  onClick={() => {
                    fechar()
                    onAcao(() => window.api.links.edit(link.id, { consumeState: 'pending' }))
                  }}
                >
                  ↩ {t('links.consumo.reabrir')}
                </ItemMenu>
              )}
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
