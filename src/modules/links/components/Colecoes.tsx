import React, { useEffect, useState } from 'react'
import type { Colecao, DadosColecao, LinkV2 } from '../../../../shared/links/tipos'
import { t } from '../../../i18n'
import { useLinksStore } from '../store/linksStore'
import type { AcoesLista } from './ListaLinks'
import { Avatar, Confirmar, Modal, mensagemDe } from './ui'

/**
 * Coleções (L5): grupos MANUAIS e ordenados (≠ filtros salvos, que são consultas). Um link pode estar em várias;
 * excluir a coleção não exclui links. A conversão de "Abrir marcados" é explícita e não desmarca nada.
 */

export function ColecoesView({ acoes }: { acoes: AcoesLista }): React.ReactElement {
  const { colecoes, colecaoAberta, abrirColecao, contagens } = useLinksStore()
  const [busca, setBusca] = useState('')
  const [criando, setCriando] = useState(false)
  const [dosMarcados, setDosMarcados] = useState(false)
  const aberta = colecoes.find((c) => c.id === colecaoAberta)
  if (aberta) return <DetalheColecao colecao={aberta} acoes={acoes} onVoltar={() => abrirColecao(null)} />
  const termo = busca.trim().toLowerCase()
  const visiveis = termo ? colecoes.filter((c) => `${c.name} ${c.description ?? ''}`.toLowerCase().includes(termo)) : colecoes
  const marcados = contagens?.marcados ?? 0
  return (
    <section className="lk-conteudo-lista" aria-label={t('links.visao.colecoes')}>
      <header className="lk-visao-topo">
        <h3>{t('links.visao.colecoes')}</h3>
        <p className="lk-visao-desc">{t('links.visaoDesc.colecoes')}</p>
        <span className="lk-triar">
          {marcados > 0 && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDosMarcados(true)}>
              ★ {t('links.col.dosMarcados', { count: marcados })}
            </button>
          )}
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setCriando(true)}>
            ＋ {t('links.col.nova')}
          </button>
        </span>
      </header>
      {colecoes.length > 6 && <input type="search" className="lk-geral-busca" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder={t('links.col.buscar')} aria-label={t('links.col.buscar')} />}
      {!colecoes.length && <div className="empty-hint">{t('links.col.vazio')}</div>}
      <div className="lk-grade-cat">
        {visiveis.map((c) => (
          <button key={c.id} type="button" className="lk-cat-card" style={{ borderLeftColor: c.color }} onClick={() => abrirColecao(c.id)}>
            <span className="lk-cat-card-nome">
              {c.favorite && '★ '}
              {c.icon ? `${c.icon} ` : ''}
              {c.name}
            </span>
            {c.description && <span className="lk-col-desc">{c.description}</span>}
            <span className="lk-cat-card-n">{t('links.organizar.nLinks', { count: c.count })}</span>
          </button>
        ))}
      </div>
      {criando && <EditarColecao onClose={() => setCriando(false)} onSalvo={(c) => abrirColecao(c.id)} />}
      {dosMarcados && <EditarColecao dosMarcados={marcados} onClose={() => setDosMarcados(false)} onSalvo={(c) => abrirColecao(c.id)} />}
    </section>
  )
}

function DetalheColecao({ colecao, acoes, onVoltar }: { colecao: Colecao; acoes: AcoesLista; onVoltar: () => void }): React.ReactElement {
  const { setFiltros, setVisao } = useLinksStore()
  const [membros, setMembros] = useState<LinkV2[] | null>(null)
  const [sel, setSel] = useState<Set<number>>(new Set())
  const [editando, setEditando] = useState(false)
  const [excluindo, setExcluindo] = useState(false)
  const [arrastando, setArrastando] = useState<number | null>(null)
  const carregar = (): void => void window.api.links.colecaoMembros(colecao.id).then(setMembros).catch((e) => acoes.aviso(mensagemDe(e)))
  useEffect(carregar, [colecao.id, colecao.count])
  useEffect(() => window.api.links.onChanged(carregar), [colecao.id])
  const lista = membros ?? []
  const tentar = (fn: () => Promise<unknown>): void => void fn().then(carregar).catch((e) => acoes.aviso(mensagemDe(e)))
  const mover = (de: number, para: number): void => {
    if (para < 0 || para >= lista.length || de === para) return
    const ids = lista.map((l) => l.id)
    const [x] = ids.splice(de, 1)
    ids.splice(para, 0, x)
    tentar(() => window.api.links.colecaoReordenarMembros(colecao.id, ids))
  }
  const selecionados = lista.filter((l) => sel.has(l.id))
  return (
    <section className="lk-conteudo-lista" aria-label={colecao.name}>
      <header className="lk-visao-topo">
        <h3>
          <button type="button" className="lk-link" onClick={onVoltar}>
            {t('links.visao.colecoes')}
          </button>{' '}
          › {colecao.icon ? `${colecao.icon} ` : ''}
          {colecao.name}
        </h3>
        {colecao.description && <p className="lk-visao-desc">{colecao.description}</p>}
        <span className="lk-triar">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => tentar(() => window.api.links.colecaoAtualizar(colecao.id, { favorite: !colecao.favorite }))} title={t('links.col.favoritaDica')}>
            {colecao.favorite ? '★' : '☆'} {t('links.col.favorita')}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditando(true)}>
            ✏️ {t('links.acao.editar')}
          </button>
          <button type="button" className="btn btn-danger btn-sm" onClick={() => setExcluindo(true)}>
            {t('links.acao.excluir')}
          </button>
        </span>
      </header>
      <div className="lk-lista-topo">
        <span>{t('links.lista.total', { count: lista.length })}</span>
        <span className="lk-bloco-links">
          {selecionados.length > 0 && (
            <>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => acoes.abrir(selecionados)}>
                {t('links.col.abrirSelecionados', { count: selecionados.length })}
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => (tentar(() => window.api.links.colecaoRemover(colecao.id, [...sel])), setSel(new Set()))}>
                {t('links.col.removerSelecionados', { count: selecionados.length })}
              </button>
            </>
          )}
          <button type="button" className="lk-link" onClick={() => (setFiltros({ colecaoId: colecao.id }), setVisao('ativos', { manterFiltros: true }))}>
            {t('links.col.verNaLista')}
          </button>
          {lista.length > 0 && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => acoes.abrir(lista.filter((l) => !l.archivedAt))}>
              {t('links.col.abrirTodos', { count: lista.filter((l) => !l.archivedAt).length })}
            </button>
          )}
        </span>
      </div>
      {membros && !lista.length && <div className="empty-hint">{t('links.col.semMembros')}</div>}
      <ol className="lk-fila lk-membros">
        {lista.map((l, i) => (
          <li
            key={l.id}
            draggable
            onDragStart={() => setArrastando(i)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => {
              if (arrastando !== null) mover(arrastando, i)
              setArrastando(null)
            }}
            className={`${arrastando === i ? 'arrastando' : ''} ${l.archivedAt ? 'arquivada' : ''}`}
          >
            <input type="checkbox" checked={sel.has(l.id)} onChange={() => setSel((s) => { const n = new Set(s); if (n.has(l.id)) n.delete(l.id); else n.add(l.id); return n })} aria-label={t('links.linha.selecionar', { titulo: l.title })} />
            <Avatar dominio={l.domain} titulo={l.title} />
            <button type="button" className="lk-titulo" onClick={() => acoes.abrir([l])} disabled={!l.abrir} title={l.urlExibicao}>
              {l.title}
            </button>
            <span className="lk-dominio">{l.archivedAt ? t('links.col.arquivado') : l.domain}</span>
            <span className="lk-hoje-acoes">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => mover(i, i - 1)} disabled={i === 0} aria-label={t('links.fila.subir')}>
                ↑
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => mover(i, i + 1)} disabled={i === lista.length - 1} aria-label={t('links.fila.descer')}>
                ↓
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => acoes.editar(l)} aria-label={t('links.acao.editar')}>
                ✏️
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => tentar(() => window.api.links.colecaoRemover(colecao.id, [l.id]))} aria-label={t('links.col.remover')} title={t('links.col.remover')}>
                ✕
              </button>
            </span>
          </li>
        ))}
      </ol>
      {editando && <EditarColecao colecao={colecao} onClose={() => setEditando(false)} />}
      {excluindo && (
        <Confirmar
          titulo={t('links.col.excluirTitulo', { nome: colecao.name })}
          texto={t('links.col.excluirTexto', { count: lista.length })}
          acao={t('links.acao.excluir')}
          onConfirm={async () => {
            await window.api.links.colecaoExcluir(colecao.id)
            onVoltar()
          }}
          onClose={() => setExcluindo(false)}
        />
      )}
    </section>
  )
}

/** Criar/editar coleção. `linkIds` = nova coleção com esses links; `dosMarcados` = conversão explícita dos marcados. */
export function EditarColecao({ colecao, linkIds, dosMarcados, onClose, onSalvo }: { colecao?: Colecao; linkIds?: number[]; dosMarcados?: number; onClose: () => void; onSalvo?: (c: Colecao) => void }): React.ReactElement {
  const { carregarApoio } = useLinksStore()
  const [f, setF] = useState<Required<DadosColecao>>({
    name: colecao?.name ?? (dosMarcados ? t('links.col.nomeMarcados') : ''),
    description: colecao?.description ?? '',
    color: colecao?.color ?? '#6366f1',
    icon: colecao?.icon ?? '',
    favorite: colecao?.favorite ?? false
  })
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  async function salvar(): Promise<void> {
    setOcupado(true)
    setErro(null)
    const d: DadosColecao = { ...f, description: f.description?.trim() || null, icon: f.icon?.trim() || null }
    try {
      const c = colecao
        ? await window.api.links.colecaoAtualizar(colecao.id, d)
        : dosMarcados
          ? await window.api.links.colecaoDosMarcados(d)
          : await window.api.links.colecaoCriar(d, linkIds ?? [])
      await carregarApoio()
      onSalvo?.(c)
      onClose()
    } catch (e) {
      setErro(mensagemDe(e))
      setOcupado(false)
    }
  }
  return (
    <Modal titulo={colecao ? t('links.col.editar') : t('links.col.nova')} onClose={onClose}>
      <div className="lk-form" onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && void salvar()}>
        {dosMarcados !== undefined && <p className="lk-aviso">{t('links.col.dosMarcadosTexto', { count: dosMarcados })}</p>}
        {linkIds && linkIds.length > 0 && <p className="lk-visao-desc">{t('links.col.comLinks', { count: linkIds.length })}</p>}
        <div className="lk-linha-campo">
          <input type="color" value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} aria-label={t('links.organizar.cor')} />
          <input className="lk-org-icone" value={f.icon ?? ''} maxLength={4} onChange={(e) => setF({ ...f, icon: e.target.value })} aria-label={t('links.organizar.icone')} placeholder="🧺" />
          <input value={f.name} autoFocus onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={t('links.col.nome')} aria-label={t('links.col.nome')} />
        </div>
        <label className="editor-field">
          <span>{t('links.col.descricao')}</span>
          <textarea rows={2} value={f.description ?? ''} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </label>
        <label className="lk-check">
          <input type="checkbox" checked={f.favorite} onChange={(e) => setF({ ...f, favorite: e.target.checked })} />
          {t('links.col.favoritaDica')}
        </label>
        {erro && <p className="lk-erro" role="alert">{erro}</p>}
      </div>
      <div className="modal-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          {t('links.ia.cancelar')}
        </button>
        <button type="button" className="btn btn-primary" disabled={!f.name.trim() || ocupado} onClick={() => void salvar()}>
          {t('links.acao.salvar')}
        </button>
      </div>
    </Modal>
  )
}

/** "Coleções…" de um link (marca/desmarca na hora) ou de vários (adiciona a uma). Também cria uma nova com eles. */
export function AdicionarAColecao({ linkIds, onClose, onAviso }: { linkIds: number[]; onClose: () => void; onAviso: (m: string) => void }): React.ReactElement {
  const { colecoes, carregarApoio } = useLinksStore()
  const [membroDe, setMembroDe] = useState<Set<number>>(new Set())
  const [nova, setNova] = useState(false)
  const unico = linkIds.length === 1
  useEffect(() => {
    if (unico) void window.api.links.colecoesDoLink(linkIds[0]).then((ids) => setMembroDe(new Set(ids)))
  }, [linkIds[0]])
  async function alternar(c: Colecao): Promise<void> {
    try {
      if (unico && membroDe.has(c.id)) {
        await window.api.links.colecaoRemover(c.id, linkIds)
        setMembroDe((s) => { const n = new Set(s); n.delete(c.id); return n })
      } else {
        const n = await window.api.links.colecaoAdicionar(c.id, linkIds)
        setMembroDe((s) => new Set(s).add(c.id))
        if (!unico) onAviso(t('links.col.adicionados', { count: n, nome: c.name }))
      }
      await carregarApoio()
    } catch (e) {
      onAviso(mensagemDe(e))
    }
  }
  if (nova) return <EditarColecao linkIds={linkIds} onClose={onClose} onSalvo={(c) => onAviso(t('links.col.criada', { nome: c.name }))} />
  return (
    <Modal titulo={unico ? t('links.col.doLink') : t('links.col.adicionarN', { count: linkIds.length })} onClose={onClose}>
      {!colecoes.length && <p className="lk-visao-desc">{t('links.col.vazio')}</p>}
      <ul className="lk-col-escolha">
        {colecoes.map((c) => (
          <li key={c.id}>
            <label className="lk-check">
              <input type="checkbox" checked={membroDe.has(c.id)} onChange={() => void alternar(c)} />
              <span className="lk-col-cor" style={{ background: c.color }} />
              {c.icon ? `${c.icon} ` : ''}
              {c.name} <span className="lk-n">{c.count}</span>
            </label>
          </li>
        ))}
      </ul>
      <div className="modal-actions">
        <button type="button" className="btn btn-secondary" onClick={() => setNova(true)}>
          ＋ {t('links.col.novaComEstes')}
        </button>
        <button type="button" className="btn btn-primary" onClick={onClose}>
          {t('links.acao.fechar')}
        </button>
      </div>
    </Modal>
  )
}

/** Visão geral: só as coleções favoritas, em uma linha (abrir a coleção ou abrir todos os links dela). */
export function ColecoesFavoritas({ acoes }: { acoes: AcoesLista }): React.ReactElement | null {
  const { colecoes, abrirColecao } = useLinksStore()
  const favoritas = colecoes.filter((c) => c.favorite)
  if (!favoritas.length) return null
  async function abrirTodos(c: Colecao): Promise<void> {
    try {
      acoes.abrir((await window.api.links.colecaoMembros(c.id)).filter((l) => !l.archivedAt))
    } catch (e) {
      acoes.aviso(mensagemDe(e))
    }
  }
  return (
    <section className="lk-bloco">
      <div className="lk-bloco-topo">
        <h3>{t('links.col.favoritas')}</h3>
        <button type="button" className="lk-link" onClick={() => abrirColecao(null)}>
          {t('links.col.todas')}
        </button>
      </div>
      <div className="lk-cat-chips">
        {favoritas.map((c) => (
          <span key={c.id} className="lk-chip lk-cat-chip lk-col-chip" style={{ borderColor: c.color }}>
            <button type="button" onClick={() => abrirColecao(c.id)}>
              {c.icon ? `${c.icon} ` : ''}
              {c.name} <span className="lk-n">{c.count}</span>
            </button>
            {c.count > 0 && (
              <button type="button" onClick={() => void abrirTodos(c)} title={t('links.col.abrirTodos', { count: c.count })} aria-label={t('links.col.abrirTodos', { count: c.count })}>
                ↗
              </button>
            )}
          </span>
        ))}
      </div>
    </section>
  )
}
