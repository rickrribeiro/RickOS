import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ORDENS, type LinkV2, type OrdemLinks } from '../../../../shared/links/tipos'
import { validarUrl } from '../../../../shared/links/url'
import { t } from '../../../i18n'
import { BulkBar } from '../components/BulkBar'
import { LinkEditor } from '../components/LinkEditor'
import { LinkRow } from '../components/LinkRow'
import { Organizar } from '../components/Organizar'
import { Confirmar, mensagemDe } from '../components/ui'
import { abrirLinks, type ResultadoAbertura } from '../lib/abrir'
import { filtrosEfetivos, useLinksStore, VISOES, type Visao } from '../store/linksStore'
import '../links.css'

/**
 * Links V2 — tela mínima da L1 (docs/links/backlog.md LK-108): captura só com URL, busca, finalidade, categoria,
 * tags reutilizáveis, filtros, operações em massa, arquivar/restaurar, "Abrir marcados" e "Abrir por tag".
 * Nada aqui chama IA nem faz requisição de rede além do próprio servidor do rickOS.
 */
export function LinksPage(): React.ReactElement {
  const s = useLinksStore()
  const [captura, setCaptura] = useState('')
  const [erroCaptura, setErroCaptura] = useState<string | null>(null)
  const [busca, setBusca] = useState(s.filtros.termo ?? '')
  const [editando, setEditando] = useState<LinkV2 | null>(null)
  const [novoCompleto, setNovoCompleto] = useState<string | null>(null)
  const [excluindo, setExcluindo] = useState<LinkV2 | null>(null)
  const [organizando, setOrganizando] = useState(false)
  const [filtrosAbertos, setFiltrosAbertos] = useState(false)
  const [aviso, setAviso] = useState<string | null>(null)
  const capturaRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void s.carregar()
    void s.carregarApoio()
    let pendente: ReturnType<typeof setTimeout> | null = null
    const off = window.api.links.onChanged(() => {
      if (pendente) clearTimeout(pendente)
      pendente = setTimeout(() => {
        void useLinksStore.getState().carregar()
        void useLinksStore.getState().carregarApoio()
      }, 150)
    })
    return () => {
      off()
      if (pendente) clearTimeout(pendente)
    }
  }, [])

  // busca com pequeno atraso (sem consulta a cada tecla)
  useEffect(() => {
    if ((s.filtros.termo ?? '') === busca) return
    const id = setTimeout(() => s.setFiltros({ termo: busca || undefined }), 200)
    return () => clearTimeout(id)
  }, [busca])

  useEffect(() => {
    if (!aviso) return
    const id = setTimeout(() => setAviso(null), 5000)
    return () => clearTimeout(id)
  }, [aviso])

  const tagFiltrada = s.filtros.tagIds?.length === 1 ? s.tags.find((x) => x.id === s.filtros.tagIds![0]) : null
  const filtrosAtivos = useMemo(
    () => Object.entries(s.filtros).filter(([k, v]) => k !== 'termo' && v !== undefined && !(Array.isArray(v) && v.length === 0)).length,
    [s.filtros]
  )

  async function capturar(): Promise<void> {
    const v = validarUrl(captura)
    if (!v.ok) {
      setErroCaptura(t(`links.urlInvalida.${v.motivo}`))
      return
    }
    setErroCaptura(null)
    try {
      await window.api.links.add({ url: captura })
      setCaptura('')
      setAviso(t('links.captura.salvo'))
      capturaRef.current?.focus()
    } catch (e) {
      setErroCaptura(mensagemDe(e))
    }
  }

  function relatar(r: ResultadoAbertura): void {
    if (r.cancelado) return
    const partes = [t('links.abrir.abertos', { count: r.abertos.length })]
    if (r.bloqueados.length) partes.push(t('links.abrir.bloqueados', { count: r.bloqueados.length }))
    if (r.recusados.length) partes.push(t('links.abrir.recusados', { count: r.recusados.length }))
    setAviso(partes.join(' · '))
  }
  const confirmarMuitos = (n: number): boolean => window.confirm(t('links.abrir.confirmar', { count: n }))
  async function abrir(links: LinkV2[]): Promise<void> {
    try {
      relatar(await abrirLinks(links, confirmarMuitos))
    } catch (e) {
      setAviso(mensagemDe(e))
    }
  }
  async function abrirIds(ids: number[]): Promise<void> {
    const conhecidos = new Map(s.itens.map((l) => [l.id, l]))
    const faltam = ids.filter((id) => !conhecidos.has(id))
    const extras = faltam.length ? await window.api.links.getMany(faltam) : []
    await abrir([...ids.map((id) => conhecidos.get(id)).filter((l): l is LinkV2 => !!l), ...extras])
  }
  async function abrirMarcados(): Promise<void> {
    await abrirIds(await window.api.links.ids({ marcados: true, arquivados: 'nao' }, 'titulo'))
  }
  async function abrirPorTag(): Promise<void> {
    if (!tagFiltrada) return
    await abrirIds(await window.api.links.ids({ tagIds: [tagFiltrada.id], arquivados: 'nao' }, 'titulo'))
  }
  async function selecionarTodos(): Promise<void> {
    const { visao, filtros, ordem } = useLinksStore.getState()
    s.selecionar(await window.api.links.ids(filtrosEfetivos(visao, filtros), ordem))
  }
  async function acaoLinha(fn: () => Promise<unknown>): Promise<void> {
    try {
      await fn()
    } catch (e) {
      setAviso(mensagemDe(e))
    }
  }

  const contagem = (v: Visao): number | null => {
    const c = s.contagens
    if (!c) return null
    if (v === 'ativos') return c.ativos
    if (v === 'arquivados') return c.arquivados
    if (v === 'marcados') return c.marcados
    return c.porFinalidade[v]
  }

  return (
    <div className="module-page lk-pagina">
      <div className="module-header">
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 700 }}>{t('links.titulo')}</h2>
          <p className="lk-sub">{s.contagens ? t('links.resumo', { count: s.contagens.ativos, inbox: s.contagens.porFinalidade.inbox }) : ' '}</p>
        </div>
        <div className="lk-cabecalho-acoes">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void abrirMarcados()} disabled={!s.contagens?.marcados}>
            {t('links.abrirMarcados', { count: s.contagens?.marcados ?? 0 })}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOrganizando(true)}>
            {t('links.organizar.botao')}
          </button>
        </div>
      </div>

      {/* Captura rápida: só a URL; detalhes opcionais */}
      <div className="lk-captura">
        <input
          ref={capturaRef}
          value={captura}
          onChange={(e) => {
            setCaptura(e.target.value)
            setErroCaptura(null)
          }}
          onKeyDown={(e) => e.key === 'Enter' && void capturar()}
          placeholder={t('links.captura.placeholder')}
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          aria-label={t('links.captura.rotulo')}
        />
        <button type="button" className="btn btn-primary" onClick={() => void capturar()} disabled={!captura.trim()}>
          {t('links.captura.salvar')}
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => setNovoCompleto(captura)}>
          {t('links.captura.detalhes')}
        </button>
      </div>
      {erroCaptura && (
        <p className="lk-erro" role="alert">
          {erroCaptura}
        </p>
      )}

      {/* Visões */}
      <div className="lk-visoes" role="tablist" aria-label={t('links.visoes')}>
        {VISOES.map((v) => (
          <button key={v} type="button" role="tab" aria-selected={s.visao === v} className={s.visao === v ? 'ativa' : ''} onClick={() => s.setVisao(v)}>
            {t(`links.visao.${v}`)}
            {contagem(v) !== null && <span className="lk-n">{contagem(v)}</span>}
          </button>
        ))}
      </div>

      {/* Busca e filtros */}
      <div className="lk-barra">
        <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder={t('links.busca.placeholder')} aria-label={t('links.busca.rotulo')} />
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
      </div>
      {filtrosAbertos && <PainelFiltros />}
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

      <BulkBar onAbrir={(ids) => void abrirIds(ids)} onConcluido={setAviso} />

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
        {s.total > 0 && s.selecao.length < s.total && (
          <button type="button" className="lk-link" onClick={() => void selecionarTodos()}>
            {t('links.lista.selecionarTodos', { count: s.total })}
          </button>
        )}
      </div>

      <div className="lk-lista" aria-busy={s.carregando}>
        {!s.carregando && s.itens.length === 0 && !s.erro && (
          <div className="empty-hint">{s.filtros.termo || filtrosAtivos ? t('links.vazio.filtro') : t(`links.vazio.${s.visao}`)}</div>
        )}
        {s.itens.map((l) => (
          <LinkRow
            key={l.id}
            link={l}
            selecionado={s.selecao.includes(l.id)}
            onSelecionar={() => s.alternarSelecao(l.id)}
            onAbrir={() => void abrir([l])}
            onEditar={() => setEditando(l)}
            onArquivar={() => void acaoLinha(() => window.api.links.archive(l.id, !l.archivedAt))}
            onExcluir={() => setExcluindo(l)}
            onMarcar={() => void acaoLinha(() => window.api.links.mark(l.id, !l.checked))}
            onFiltrarTag={(id) => s.setFiltros({ tagIds: [id] })}
          />
        ))}
        {s.itens.length < s.total && (
          <button type="button" className="btn btn-secondary lk-mais-itens" onClick={() => void s.carregarMais()} disabled={s.carregando}>
            {s.carregando ? t('links.lista.carregando') : t('links.lista.carregarMais', { count: s.total - s.itens.length })}
          </button>
        )}
        {s.carregando && s.itens.length === 0 && <div className="empty-hint">{t('links.lista.carregando')}</div>}
      </div>

      {aviso && (
        <div className="lk-toast" role="status">
          {aviso}
        </div>
      )}
      {editando && <LinkEditor link={editando} onClose={() => setEditando(null)} onSalvo={(l) => s.substituir(l)} />}
      {novoCompleto !== null && (
        <LinkEditor
          urlInicial={novoCompleto}
          onClose={() => setNovoCompleto(null)}
          onSalvo={() => {
            setCaptura('')
            setAviso(t('links.captura.salvo'))
          }}
        />
      )}
      {excluindo && (
        <Confirmar
          titulo={t('links.excluir.titulo')}
          texto={t('links.excluir.texto', { titulo: excluindo.title })}
          acao={t('links.acao.excluir')}
          onConfirm={async () => {
            await window.api.links.remove(excluindo.id)
          }}
          onClose={() => setExcluindo(null)}
        />
      )}
      {organizando && <Organizar onClose={() => setOrganizando(false)} />}
    </div>
  )
}

function PainelFiltros(): React.ReactElement {
  const { filtros, setFiltros, limparFiltros, categorias, tags, projetos } = useLinksStore()
  const tagIds = filtros.tagIds ?? []
  const [tagParaAdd, setTagParaAdd] = useState('')
  return (
    <div className="lk-filtros">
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
            value={tagParaAdd}
            onChange={(e) => {
              setTagParaAdd('')
              if (e.target.value) setFiltros({ tagIds: [...tagIds, Number(e.target.value)], semTags: undefined })
            }}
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
