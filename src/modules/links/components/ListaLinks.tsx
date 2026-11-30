import React, { useEffect, useMemo, useState } from 'react'
import { ORDENS, type Finalidade, type LinkV2, type OrdemLinks } from '../../../../shared/links/tipos'
import { t } from '../../../i18n'
import { filtrosEfetivos, useLinksStore } from '../store/linksStore'
import { BulkBar } from './BulkBar'
import { CapturaRapida } from './CapturaRapida'
import { LinkRow } from './LinkRow'
import { Popover } from './Popover'
import { AGRUPAMENTOS, MODOS, type Agrupamento } from '../lib/prefs'
import type { CategoriaLinks } from '../../../../shared/links/tipos'

export interface AcoesLista {
  abrir: (links: LinkV2[]) => void
  abrirIds: (ids: number[]) => void
  editar: (l: LinkV2) => void
  excluir: (l: LinkV2) => void
  acaoLinha: (fn: () => Promise<unknown>) => void
  aviso: (msg: string) => void
  detalhes: (url: string) => void
  importar: () => void
  triar: () => void
  capturarSafari: () => void
  exportar: () => void
  /** IA manual (LK-307): abre a confirmação com o escopo dado. */
  sugerirIa: (ids: number[]) => void
  /** L4: concluir um conteúdo (escolher destino). */
  concluir: (l: LinkV2) => void
  /** L5: coleções de um ou vários links; nova sessão a partir de links. */
  colecoes: (ids: number[]) => void
  novaSessao: (ids: number[]) => void
  /** L7/L8 */
  enriquecer: (ids: number[]) => void
  relacionados: (l: LinkV2) => void
  estudos: (ids: number[]) => void
  tarefa: (l: LinkV2) => void
}

const FINALIDADE_DA_VISAO: Partial<Record<string, Finalidade>> = { inbox: 'inbox', primary: 'primary', later: 'later', library: 'library' }

/** Lista de uma visão (finalidade, todos, marcados, arquivados ou uma categoria). */
export function ListaLinks({ acoes, focarBusca }: { acoes: AcoesLista; focarBusca?: boolean }): React.ReactElement {
  const s = useLinksStore()
  const [busca, setBusca] = useState(s.filtros.termo ?? '')
  const [filtrosAbertos, setFiltrosAbertos] = useState(false)

  // busca com pequeno atraso (sem consulta a cada tecla)
  useEffect(() => {
    if ((s.filtros.termo ?? '') === busca) return
    const id = setTimeout(() => s.setFiltros({ termo: busca || undefined }), 200)
    return () => clearTimeout(id)
  }, [busca])
  useEffect(() => setBusca(s.filtros.termo ?? ''), [s.filtros.termo])

  const tagFiltrada = s.filtros.tagIds?.length === 1 ? s.tags.find((x) => x.id === s.filtros.tagIds![0]) : null
  const filtrosAtivos = useMemo(
    () => Object.entries(s.filtros).filter(([k, v]) => k !== 'termo' && v !== undefined && !(Array.isArray(v) && v.length === 0)).length,
    [s.filtros]
  )
  const categoria = typeof s.categoriaAberta === 'number' ? s.categorias.find((c) => c.id === s.categoriaAberta) : null

  async function abrirPorTag(): Promise<void> {
    if (!tagFiltrada) return
    acoes.abrirIds(await window.api.links.ids({ tagIds: [tagFiltrada.id], arquivados: 'nao' }, 'titulo'))
  }
  async function salvarFiltro(): Promise<void> {
    const nome = window.prompt(t('links.filtroSalvo.nome'))?.trim()
    if (!nome) return
    try {
      const { arquivados, ...query } = filtrosEfetivos(s.visao, s.filtros, s.categoriaAberta)
      await window.api.links.filtroSalvoCriar(nome, arquivados === 'nao' ? query : { ...query, arquivados }, true)
      await s.carregarApoio()
      acoes.aviso(t('links.filtroSalvo.salvo', { nome }))
    } catch (e) {
      acoes.aviso(e instanceof Error ? e.message : String(e))
    }
  }
  const linha = (l: LinkV2): React.ReactElement => (
    <LinkRow
      key={l.id}
      link={l}
      card={s.modo === 'cards'}
      selecionado={s.selecao.includes(l.id)}
      onSelecionar={() => s.alternarSelecao(l.id)}
      onAbrir={() => acoes.abrir([l])}
      onEditar={() => acoes.editar(l)}
      onArquivar={() => acoes.acaoLinha(() => window.api.links.archive(l.id, !l.archivedAt))}
      onExcluir={() => acoes.excluir(l)}
      onMarcar={() => acoes.acaoLinha(() => window.api.links.mark(l.id, !l.checked))}
      onFiltrarTag={(id) => s.setFiltros({ tagIds: [id] })}
      onAviso={acoes.aviso}
      onSugerirIa={() => acoes.sugerirIa([l.id])}
      onAcao={acoes.acaoLinha}
      onConcluir={() => acoes.concluir(l)}
      onColecoes={() => acoes.colecoes([l.id])}
      extras={[
        ['✨', l.resumo ? t('links.enr.atualizar') : t('links.enr.gerar'), () => acoes.enriquecer([l.id])],
        ['🧭', t('links.rel.menu'), () => acoes.relacionados(l)],
        ['🎓', t('links.est.menu'), () => acoes.estudos([l.id])],
        ['✅', t('links.tar.menu'), () => acoes.tarefa(l)]
      ]}
    />
  )
  const grupos = useMemo(() => (s.modo === 'agrupada' ? agrupar(s.itens, s.agrupar, s.categorias) : []), [s.itens, s.modo, s.agrupar, s.categorias])

  async function selecionarTodos(): Promise<void> {
    s.selecionar(await window.api.links.ids(filtrosEfetivos(s.visao, s.filtros, s.categoriaAberta), s.ordem))
  }

  return (
    <section className="lk-conteudo-lista" aria-label={t(`links.visao.${s.visao}`)}>
      <header className="lk-visao-topo">
        {s.visao === 'categorias' ? (
          <h3>
            <button type="button" className="lk-link" onClick={() => s.abrirCategoria(null)}>
              {t('links.visao.categorias')}
            </button>{' '}
            › {s.categoriaAberta === 'nenhuma' ? t('links.categoria.nenhuma') : `${categoria?.icon ? `${categoria.icon} ` : ''}${categoria?.name ?? ''}`}
          </h3>
        ) : (
          <h3>{t(`links.visao.${s.visao}`)}</h3>
        )}
        <p className="lk-visao-desc">{t(`links.visaoDesc.${s.visao}`)}</p>
        {s.visao === 'inbox' && s.total > 0 && (
          <span className="lk-triar">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void window.api.links.ids({ finalidades: ['inbox'] }, 'recentes').then((ids) => acoes.sugerirIa(ids.slice(0, 500)))}>
              ✨ {t('links.ia.sugerirInbox')}
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={acoes.triar}>
              ⚡ {t('links.tri.comecar', { count: s.total })}
            </button>
          </span>
        )}
      </header>

      {s.visao !== 'arquivados' && (
        <CapturaRapida
          finalidadeInicial={FINALIDADE_DA_VISAO[s.visao]}
          categoriaInicial={typeof s.categoriaAberta === 'number' ? s.categoriaAberta : null}
          onSalvo={acoes.aviso}
          onDetalhes={acoes.detalhes}
          onImportar={acoes.importar}
          onExportar={acoes.exportar}
          onCapturarSafari={acoes.capturarSafari}
        />
      )}

      <div className="lk-barra">
        <input
          type="search"
          value={busca}
          autoFocus={focarBusca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder={t('links.busca.placeholder')}
          aria-label={t('links.busca.rotulo')}
        />
        <button type="button" className={`btn btn-secondary btn-sm ${filtrosAtivos ? 'lk-com-filtro' : ''}`} aria-expanded={filtrosAbertos} onClick={() => setFiltrosAbertos(!filtrosAbertos)}>
          {t('links.filtros.botao')}
          {filtrosAtivos > 0 && ` (${filtrosAtivos})`}
        </button>
        <select value={s.ordem} onChange={(e) => s.setOrdem(e.target.value as OrdemLinks)} aria-label={t('links.ordem.rotulo')}>
          {ORDENS.filter((o) => o !== 'manual').map((o) => (
            <option key={o} value={o}>
              {t(`links.ordem.${o}`)}
            </option>
          ))}
        </select>
        <div className="lk-seg lk-modos" role="radiogroup" aria-label={t('links.modo.rotulo')}>
          {MODOS.map((m) => (
            <button key={m} type="button" role="radio" aria-checked={s.modo === m} className={s.modo === m ? 'on' : ''} onClick={() => s.setModo(m)} title={t(`links.modo.${m}`)} aria-label={t(`links.modo.${m}`)}>
              {{ lista: '☰', cards: '▦', agrupada: '▤' }[m]}
            </button>
          ))}
        </div>
        {s.modo === 'agrupada' && (
          <select value={s.agrupar} onChange={(e) => s.setAgrupar(e.target.value as Agrupamento)} aria-label={t('links.modo.agruparPor')}>
            {AGRUPAMENTOS.map((a) => (
              <option key={a} value={a}>
                {t('links.modo.por', { campo: t(`links.modo.campo.${a}`) })}
              </option>
            ))}
          </select>
        )}
        <Popover rotulo={t('links.exibicao.titulo')} conteudo="⚙" className="lk-exibicao">
          {() => (
            <div className="lk-exibicao-painel">
              <strong>{t('links.exibicao.densidade')}</strong>
              <div className="lk-seg" role="radiogroup" aria-label={t('links.exibicao.densidade')}>
                {(['compacta', 'confortavel'] as const).map((d) => (
                  <button key={d} type="button" role="radio" aria-checked={s.densidade === d} className={s.densidade === d ? 'on' : ''} onClick={() => s.setDensidade(d)}>
                    {t(`links.exibicao.${d}`)}
                  </button>
                ))}
              </div>
              <strong>{t('links.exibicao.mostrar')}</strong>
              {(['finalidade', 'categoria', 'tags', 'acesso'] as const).map((k) => (
                <label key={k} className="lk-check">
                  <input type="checkbox" checked={s.mostrar[k]} onChange={(e) => s.setMostrar({ [k]: e.target.checked })} />
                  {t(`links.exibicao.${k}`)}
                </label>
              ))}
            </div>
          )}
        </Popover>
      </div>
      {filtrosAbertos && <PainelFiltros />}
      {typeof s.filtros.importId === 'number' && (
        <div className="lk-tag-ativa">
          <span>{t('links.imp.filtroAtivo')}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => s.setFiltros({ importId: undefined })}>
            {t('links.filtros.limparTag')}
          </button>
        </div>
      )}
      {tagFiltrada && (
        <div className="lk-tag-ativa">
          <span>{t('links.filtros.tagAtiva', { nome: tagFiltrada.name })}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void abrirPorTag()}>
            {t('links.abrirPorTag', { count: tagFiltrada.count })}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => s.setFiltros({ tagIds: undefined })}>
            {t('links.filtros.limparTag')}
          </button>
        </div>
      )}

      <BulkBar onAbrir={(ids) => acoes.abrirIds(ids)} onConcluido={acoes.aviso} onSugerirIa={acoes.sugerirIa} onColecao={acoes.colecoes} onSessao={acoes.novaSessao} onResumir={acoes.enriquecer} onEstudo={acoes.estudos} />

      {s.erro && (
        <p className="lk-erro" role="alert">
          {s.erro}{' '}
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void s.carregar()}>
            {t('links.acao.tentarDeNovo')}
          </button>
        </p>
      )}

      <div className="lk-lista-topo">
        <span>{t('links.lista.total', { count: s.total })}</span>
        {(filtrosAtivos > 0 || !!s.filtros.termo) && (
          <button type="button" className="lk-link" onClick={() => void salvarFiltro()}>
            ☆ {t('links.filtroSalvo.salvar')}
          </button>
        )}
        {s.total > 0 && s.selecao.length < s.total && (
          <button type="button" className="lk-link" onClick={() => void selecionarTodos()}>
            {t('links.lista.selecionarTodos', { count: s.total })}
          </button>
        )}
      </div>

      <div className={`lk-lista lk-lista-${s.densidade} ${s.modo === 'cards' ? 'lk-cards' : ''}`} aria-busy={s.carregando}>
        {!s.carregando && s.itens.length === 0 && !s.erro && (
          <div className="empty-hint">{s.filtros.termo || filtrosAtivos ? t('links.vazio.filtro') : t(`links.vazio.${s.visao}`)}</div>
        )}
        {s.modo === 'agrupada'
          ? grupos.map((g) => (
              <details key={g.chave} className="lk-grupo" open>
                <summary>
                  <span className="lk-grupo-nome" style={g.cor ? { borderColor: g.cor } : undefined}>
                    {g.rotulo}
                  </span>
                  <span className="lk-n">{g.links.length}</span>
                </summary>
                {g.links.map(linha)}
              </details>
            ))
          : s.itens.map(linha)}
        {s.itens.length < s.total && (
          <button type="button" className="btn btn-secondary lk-mais-itens" onClick={() => void s.carregarMais()} disabled={s.carregando}>
            {s.carregando ? t('links.lista.carregando') : t('links.lista.carregarMais', { count: s.total - s.itens.length })}
          </button>
        )}
        {s.carregando && s.itens.length === 0 && <div className="empty-hint">{t('links.lista.carregando')}</div>}
      </div>
    </section>
  )
}

/** Grade da visão Categorias: cada categoria com a contagem real de links ativos. */
export function GradeCategorias({ onOrganizar }: { onOrganizar: () => void }): React.ReactElement {
  const { categorias, contagens, abrirCategoria } = useLinksStore()
  const comCategoria = categorias.reduce((n, c) => n + c.count, 0)
  const semCategoria = contagens ? Math.max(0, contagens.ativos - comCategoria) : null
  return (
    <section className="lk-conteudo-lista" aria-label={t('links.visao.categorias')}>
      <header className="lk-visao-topo">
        <h3>{t('links.visao.categorias')}</h3>
        <p className="lk-visao-desc">{t('links.visaoDesc.categorias')}</p>
      </header>
      {categorias.length === 0 ? (
        <div className="lk-vazio-acao">
          <p>{t('links.organizar.semCategorias')}</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={onOrganizar}>
            {t('links.organizar.botao')}
          </button>
        </div>
      ) : (
        <div className="lk-grade-cat">
          {categorias.map((c) => (
            <button key={c.id} type="button" className="lk-cat-card" style={{ borderLeftColor: c.color }} onClick={() => abrirCategoria(c.id)}>
              <span className="lk-cat-card-nome">
                {c.icon ? `${c.icon} ` : ''}
                {c.name}
              </span>
              <span className="lk-cat-card-n">{t('links.organizar.nLinks', { count: c.count })}</span>
            </button>
          ))}
          {semCategoria !== null && semCategoria > 0 && (
            <button type="button" className="lk-cat-card lk-cat-card-sem" onClick={() => abrirCategoria('nenhuma')}>
              <span className="lk-cat-card-nome">{t('links.categoria.nenhuma')}</span>
              <span className="lk-cat-card-n">{t('links.organizar.nLinks', { count: semCategoria })}</span>
            </button>
          )}
        </div>
      )}
    </section>
  )
}

function PainelFiltros(): React.ReactElement {
  const { filtros, setFiltros, limparFiltros, categorias, tags, projetos, visao, colecoes, estudos } = useLinksStore()
  const tagIds = filtros.tagIds ?? []
  return (
    <div className="lk-filtros">
      {visao !== 'categorias' && (
        <label>
          <span>{t('links.campo.categoria')}</span>
          <select
            value={filtros.categoriaId === undefined ? '' : String(filtros.categoriaId)}
            onChange={(e) => setFiltros({ categoriaId: e.target.value === '' ? undefined : e.target.value === 'nenhuma' ? 'nenhuma' : Number(e.target.value) })}
          >
            <option value="">{t('links.filtros.todas')}</option>
            <option value="nenhuma">{t('links.categoria.nenhuma')}</option>
            {categorias.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="lk-filtro-tags">
        <span>{t('links.campo.tags')}</span>
        <div className="lk-filtro-tags-linha">
          {tagIds.map((id) => {
            const tg = tags.find((x) => x.id === id)
            return (
              <span key={id} className="lk-chip">
                {tg?.name ?? id}
                <button type="button" onClick={() => setFiltros({ tagIds: tagIds.filter((x) => x !== id) })} aria-label={t('links.tags.remover', { nome: tg?.name ?? String(id) })}>
                  ✕
                </button>
              </span>
            )
          })}
          <select
            value=""
            onChange={(e) => e.target.value && setFiltros({ tagIds: [...tagIds, Number(e.target.value)], semTags: undefined })}
            aria-label={t('links.filtros.adicionarTag')}
          >
            <option value="">{t('links.filtros.adicionarTag')}</option>
            {tags
              .filter((x) => !tagIds.includes(x.id))
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name} ({x.count})
                </option>
              ))}
          </select>
          {tagIds.length > 1 && (
            <select value={filtros.tagsModo ?? 'qualquer'} onChange={(e) => setFiltros({ tagsModo: e.target.value as 'qualquer' | 'todas' })} aria-label={t('links.filtros.modoTags')}>
              <option value="qualquer">{t('links.filtros.qualquer')}</option>
              <option value="todas">{t('links.filtros.todasAsTags')}</option>
            </select>
          )}
          <label className="lk-check">
            <input type="checkbox" checked={!!filtros.semTags} onChange={(e) => setFiltros({ semTags: e.target.checked || undefined, tagIds: e.target.checked ? undefined : filtros.tagIds })} />
            {t('links.filtros.semTags')}
          </label>
        </div>
      </div>
      {colecoes.length > 0 && (
        <label>
          <span>{t('links.col.colecao')}</span>
          <select value={filtros.colecaoId ?? ''} onChange={(e) => setFiltros({ colecaoId: e.target.value ? Number(e.target.value) : undefined })}>
            <option value="">{t('links.filtros.todas')}</option>
            {colecoes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {estudos.length > 0 && (
        <label>
          <span>{t('links.est.filtro')}</span>
          <select value={filtros.estudoId ?? ''} onChange={(e) => setFiltros({ estudoId: e.target.value ? Number(e.target.value) : undefined })}>
            <option value="">{t('links.filtros.todos')}</option>
            {estudos.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {projetos.length > 0 && (
        <label>
          <span>{t('links.campo.projetos')}</span>
          <select value={filtros.projetoId ?? ''} onChange={(e) => setFiltros({ projetoId: e.target.value ? Number(e.target.value) : undefined })}>
            <option value="">{t('links.filtros.todos')}</option>
            {projetos.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        <span>{t('links.filtros.dominio')}</span>
        <input defaultValue={filtros.dominio ?? ''} onBlur={(e) => setFiltros({ dominio: e.target.value.trim() || undefined })} placeholder="example.com" />
      </label>
      <label>
        <span>{t('links.filtros.criadoDesde')}</span>
        <input type="date" value={filtros.criadoDe?.slice(0, 10) ?? ''} onChange={(e) => setFiltros({ criadoDe: e.target.value ? new Date(`${e.target.value}T00:00:00`).toISOString() : undefined })} />
      </label>
      <label className="lk-check">
        <input type="checkbox" checked={!!filtros.nuncaAberto} onChange={(e) => setFiltros({ nuncaAberto: e.target.checked || undefined })} />
        {t('links.filtros.nuncaAberto')}
      </label>
      <button type="button" className="btn btn-secondary btn-sm" onClick={limparFiltros}>
        {t('links.filtros.limpar')}
      </button>
    </div>
  )
}

interface Grupo {
  chave: string
  rotulo: string
  cor?: string
  links: LinkV2[]
}

/** Agrupa os itens JÁ CARREGADOS (a paginação continua valendo: "carregar mais" completa os grupos). */
function agrupar(itens: LinkV2[], por: Agrupamento, categorias: CategoriaLinks[]): Grupo[] {
  const mapa = new Map<string, Grupo>()
  const sem = t('links.modo.semValor')
  const pôr = (chave: string, rotulo: string, l: LinkV2, cor?: string): void => {
    const g = mapa.get(chave) ?? { chave, rotulo, cor, links: [] }
    g.links.push(l)
    mapa.set(chave, g)
  }
  for (const l of itens) {
    if (por === 'categoria') {
      const c = categorias.find((x) => x.id === l.categoryId)
      pôr(c ? `c${c.id}` : '~', c ? `${c.icon ? `${c.icon} ` : ''}${c.name}` : t('links.categoria.nenhuma'), l, c?.color)
    } else if (por === 'dominio') pôr(l.domain ?? '~', l.domain ?? sem, l)
    else if (por === 'finalidade') pôr(l.purpose, t(`links.finalidade.${l.purpose}`), l)
    else if (por === 'origem') pôr(l.originGroup ?? '~', l.originGroup ?? sem, l)
    else if (!l.tags.length) pôr('~', t('links.filtros.semTags'), l)
    else for (const tg of l.tags) pôr(`t${tg.id}`, tg.name, l, tg.color ?? undefined)
  }
  const ordemCat = new Map(categorias.map((c, i) => [`c${c.id}`, i]))
  return [...mapa.values()].sort((a, b) => {
    if (a.chave === '~') return 1
    if (b.chave === '~') return -1
    if (por === 'categoria') return (ordemCat.get(a.chave) ?? 0) - (ordemCat.get(b.chave) ?? 0)
    if (por === 'finalidade') return 0
    return b.links.length - a.links.length || a.rotulo.localeCompare(b.rotulo)
  })
}
