import React, { useState } from 'react'
import type { Finalidade, LinkV2 } from '../../../../shared/links/tipos'
import { t } from '../../../i18n'
import { timeAgo } from '../../../utils/dates'
import { useLinksStore } from '../store/linksStore'
import type { AcoesLista } from './ListaLinks'
import { CapturaRapida } from './CapturaRapida'
import { Avatar, mensagemDe } from './ui'
import { Fila, ParaHoje, Radar } from './Rotina'
import { ColecoesFavoritas } from './Colecoes'

/**
 * Visão geral: superfície de AÇÃO, não relatório. Só dados reais (nada é inventado para preencher blocos);
 * bloco sem dados some ou vira um estado vazio que diz o que fazer.
 * Ordem pelo uso diário: Primários (acesso rápido) → Para abrir hoje → Fila → Inbox → Radar → Categorias → Recentes.
 * Coleções favoritas (L5) ficam entre Fila e Inbox, só quando houver favoritas.
 */
export function VisaoGeral({ acoes, onOrganizar }: { acoes: AcoesLista; onOrganizar: () => void }): React.ReactElement {
  const { geral, contagens, categorias, setVisao, setFiltros, abrirCategoria } = useLinksStore()
  const [busca, setBusca] = useState('')
  const semLinks = contagens !== null && contagens.total === 0
  const inbox = contagens?.porFinalidade.inbox ?? 0

  function buscar(valor: string): void {
    setBusca(valor)
    if (!valor.trim()) return
    setFiltros({ termo: valor })
    setVisao('ativos', { manterFiltros: true })
  }
  async function classificar(l: LinkV2, f: Finalidade | 'arquivar'): Promise<void> {
    try {
      if (f === 'arquivar') await window.api.links.archive(l.id, true)
      else await window.api.links.edit(l.id, { purpose: f })
      acoes.aviso(f === 'arquivar' ? t('links.geral.arquivado', { titulo: l.title }) : t('links.geral.movido', { titulo: l.title, destino: t(`links.finalidade.${f}`) }))
    } catch (e) {
      acoes.aviso(mensagemDe(e))
    }
  }

  return (
    <div className="lk-geral">
      <input
        type="search"
        className="lk-geral-busca"
        value={busca}
        onChange={(e) => buscar(e.target.value)}
        placeholder={t('links.geral.buscar')}
        aria-label={t('links.busca.rotulo')}
      />
      <CapturaRapida onSalvo={acoes.aviso} onDetalhes={acoes.detalhes} onImportar={acoes.importar} onExportar={acoes.exportar} onCapturarSafari={acoes.capturarSafari} />

      {semLinks ? (
        <section className="lk-bloco lk-boas-vindas">
          <h3>{t('links.geral.boasVindasTitulo')}</h3>
          <p>{t('links.geral.boasVindasTexto')}</p>
          {categorias.length === 0 && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onOrganizar}>
              {t('links.organizar.sugeridas')}
            </button>
          )}
        </section>
      ) : (
        <>
          {/* Primários: acesso rápido em um toque */}
          <section className="lk-bloco">
            <div className="lk-bloco-topo">
              <h3>{t('links.geral.primarios')}</h3>
              {geral && geral.totalPrimarios > 0 && (
                <button type="button" className="lk-link" onClick={() => setVisao('primary')}>
                  {t('links.geral.verTodos', { count: geral.totalPrimarios })}
                </button>
              )}
            </div>
            {geral && geral.primarios.length === 0 && <p className="lk-bloco-vazio">{t('links.geral.semPrimarios')}</p>}
            <div className="lk-tiles">
              {geral?.primarios.map((l) => (
                <span key={l.id} className="lk-tile-caixa">
                  <button type="button" className="lk-tile" onClick={() => acoes.abrir([l])} disabled={!l.abrir} title={l.urlExibicao}>
                    <Avatar dominio={l.domain} titulo={l.title} />
                    <span className="lk-tile-titulo">{l.title}</span>
                    <span className="lk-tile-dominio">{l.domain}</span>
                  </button>
                  <button type="button" className="lk-tile-editar" onClick={() => acoes.editar(l)} aria-label={t('links.acao.editar')} title={t('links.acao.editar')}>
                    ✏️
                  </button>
                </span>
              ))}
            </div>
          </section>

          {geral && <ParaHoje itens={geral.hoje} acoes={acoes} />}
          {geral && geral.fila.length > 0 && <Fila links={geral.fila} acoes={acoes} limite={5} />}
          <ColecoesFavoritas acoes={acoes} />

          {/* Aguardando organização: classificar à mão, um clique, sem IA */}
          <section className="lk-bloco">
            <div className="lk-bloco-topo">
              <h3>
                {t('links.geral.aguardando')} {inbox > 0 && <span className="lk-nav-n destaque">{inbox}</span>}
              </h3>
              {inbox > 0 && (
                <span className="lk-bloco-links">
                  <button type="button" className="lk-link" onClick={() => setVisao('inbox')}>
                    {t('links.geral.abrirInbox')}
                  </button>
                  <button type="button" className="btn btn-primary btn-sm" onClick={acoes.triar}>
                    ⚡ {t('links.tri.comecar', { count: inbox })}
                  </button>
                </span>
              )}
            </div>
            {inbox === 0 && <p className="lk-bloco-vazio">{t('links.geral.inboxVazio')}</p>}
            <ul className="lk-inbox-mini">
              {geral?.inbox.map((l) => (
                <li key={l.id}>
                  <Avatar dominio={l.domain} titulo={l.title} />
                  <button type="button" className="lk-titulo" onClick={() => acoes.abrir([l])} disabled={!l.abrir} title={l.urlExibicao}>
                    {l.title}
                  </button>
                  <span className="lk-inbox-acoes" role="group" aria-label={t('links.geral.classificar', { titulo: l.title })}>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => acoes.editar(l)} aria-label={t('links.acao.editar')} title={t('links.acao.editar')}>
                      ✏️
                    </button>
                    {(['primary', 'later', 'library'] as const).map((f) => (
                      <button key={f} type="button" className="btn btn-secondary btn-sm" onClick={() => void classificar(l, f)}>
                        {t(`links.finalidade.${f}`)}
                      </button>
                    ))}
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void classificar(l, 'arquivar')} title={t('links.acao.arquivar')} aria-label={t('links.acao.arquivar')}>
                      🗄
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {geral && <Radar grupos={geral.radar.filter((g) => g.regra !== 'recorrencia')} acoes={acoes} porRegra={3} />}

          {/* Categorias */}
          <section className="lk-bloco">
            <div className="lk-bloco-topo">
              <h3>{t('links.visao.categorias')}</h3>
              {categorias.length > 0 && (
                <button type="button" className="lk-link" onClick={() => setVisao('categorias')}>
                  {t('links.geral.verCategorias')}
                </button>
              )}
            </div>
            {categorias.length === 0 ? (
              <p className="lk-bloco-vazio">
                {t('links.geral.semCategorias')}{' '}
                <button type="button" className="lk-link" onClick={onOrganizar}>
                  {t('links.organizar.botao')}
                </button>
              </p>
            ) : (
              <div className="lk-cat-chips">
                {categorias.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className="lk-chip lk-cat-chip"
                    style={{ borderColor: c.color }}
                    onClick={() => {
                      setVisao('categorias')
                      abrirCategoria(c.id)
                    }}
                  >
                    {c.icon ? `${c.icon} ` : ''}
                    {c.name} <span className="lk-n">{c.count}</span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Abertos recentemente: só aparece com aberturas registradas pelo rickOS */}
          {geral && geral.recentes.length > 0 && (
            <section className="lk-bloco">
              <div className="lk-bloco-topo">
                <h3>{t('links.geral.recentes')}</h3>
              </div>
              <ul className="lk-recentes">
                {geral.recentes.map((l) => (
                  <li key={l.id}>
                    <Avatar dominio={l.domain} titulo={l.title} />
                    <button type="button" className="lk-titulo" onClick={() => acoes.abrir([l])} disabled={!l.abrir} title={l.urlExibicao}>
                      {l.title}
                    </button>
                    <span className="lk-visto">{timeAgo(l.lastOpenedAt!)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  )
}
