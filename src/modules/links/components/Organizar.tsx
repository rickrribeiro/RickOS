import React, { useEffect, useState } from 'react'
import type { CategoriaLinks, PreviaMesclagem, RedundanciaTag, TagLinks } from '../../../../shared/links/tipos'
import { t } from '../../../i18n'
import { categoriasSugeridas } from '../lib/sugestoes'
import { useLinksStore } from '../store/linksStore'
import { Confirmar, Modal, mensagemDe } from './ui'

/**
 * Gerenciador mínimo (L1) de categorias e tags. O gerenciador completo (cores, ícones, arrastar) é da L2b.
 * Nada é criado, mesclado ou apagado sem ação explícita; operações que afetam links mostram a prévia.
 */
export function Organizar({ onClose }: { onClose: () => void }): React.ReactElement {
  const [aba, setAba] = useState<'categorias' | 'tags'>('categorias')
  return (
    <Modal titulo={t('links.organizar.titulo')} onClose={onClose} largo>
      <div className="lk-abas" role="tablist">
        {(['categorias', 'tags'] as const).map((a) => (
          <button key={a} type="button" role="tab" aria-selected={aba === a} className={aba === a ? 'ativa' : ''} onClick={() => setAba(a)}>
            {t(`links.organizar.${a}`)}
          </button>
        ))}
      </div>
      {aba === 'categorias' ? <Categorias /> : <Tags />}
      <div className="modal-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          {t('links.acao.fechar')}
        </button>
      </div>
    </Modal>
  )
}

function Categorias(): React.ReactElement {
  const { categorias, carregarApoio } = useLinksStore()
  const [nova, setNova] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [sugerindo, setSugerindo] = useState(false)
  const [excluindo, setExcluindo] = useState<CategoriaLinks | null>(null)

  const tentar = async (fn: () => Promise<unknown>): Promise<void> => {
    setErro(null)
    try {
      await fn()
      await carregarApoio()
    } catch (e) {
      setErro(mensagemDe(e))
    }
  }
  const mover = (i: number, d: -1 | 1): void => {
    const ids = categorias.map((c) => c.id)
    const j = i + d
    if (j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    void tentar(() => window.api.links.categoryReorder(ids))
  }

  return (
    <div className="lk-org">
      <div className="lk-org-nova">
        <input
          value={nova}
          onChange={(e) => setNova(e.target.value)}
          placeholder={t('links.organizar.novaCategoria')}
          onKeyDown={(e) => e.key === 'Enter' && nova.trim() && void tentar(async () => (await window.api.links.categoryCreate({ name: nova }), setNova('')))}
          aria-label={t('links.organizar.novaCategoria')}
        />
        <button type="button" className="btn btn-primary btn-sm" disabled={!nova.trim()} onClick={() => void tentar(async () => (await window.api.links.categoryCreate({ name: nova }), setNova('')))}>
          {t('links.acao.adicionar')}
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSugerindo(true)}>
          {t('links.organizar.sugeridas')}
        </button>
      </div>
      {erro && (
        <p className="lk-erro" role="alert">
          {erro}
        </p>
      )}
      {categorias.length === 0 && <p className="empty-hint">{t('links.organizar.semCategorias')}</p>}
      <ul className="lk-org-lista">
        {categorias.map((c, i) => (
          <li key={c.id}>
            <input type="color" value={c.color} onChange={(e) => void tentar(() => window.api.links.categoryUpdate(c.id, { color: e.target.value }))} aria-label={t('links.organizar.cor')} />
            <input
              className="lk-org-icone"
              defaultValue={c.icon ?? ''}
              maxLength={4}
              onBlur={(e) => e.target.value !== (c.icon ?? '') && void tentar(() => window.api.links.categoryUpdate(c.id, { icon: e.target.value || null }))}
              aria-label={t('links.organizar.icone')}
            />
            <input
              defaultValue={c.name}
              onBlur={(e) => e.target.value.trim() && e.target.value !== c.name && void tentar(() => window.api.links.categoryUpdate(c.id, { name: e.target.value }))}
              aria-label={t('links.organizar.nome')}
            />
            <span className="lk-org-n">{t('links.organizar.nLinks', { count: c.count })}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => mover(i, -1)} disabled={i === 0} aria-label={t('links.organizar.subir')}>
              ↑
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => mover(i, 1)} disabled={i === categorias.length - 1} aria-label={t('links.organizar.descer')}>
              ↓
            </button>
            <button type="button" className="btn btn-danger btn-sm" onClick={() => setExcluindo(c)} aria-label={t('links.acao.excluir')}>
              ✕
            </button>
          </li>
        ))}
      </ul>
      {sugerindo && <SugeridasCategorias onClose={() => setSugerindo(false)} />}
      {excluindo && <ExcluirCategoria categoria={excluindo} onClose={() => setExcluindo(null)} />}
    </div>
  )
}

function SugeridasCategorias({ onClose }: { onClose: () => void }): React.ReactElement {
  const { categorias, carregarApoio } = useLinksStore()
  const existentes = new Set(categorias.map((c) => c.name.toLowerCase()))
  const lista = categoriasSugeridas().filter((s) => !existentes.has(s.name.toLowerCase()))
  const [marcadas, setMarcadas] = useState<string[]>([])
  return (
    <Confirmar
      titulo={t('links.organizar.sugeridas')}
      texto={lista.length ? t('links.organizar.sugeridasTexto') : t('links.organizar.sugeridasNenhuma')}
      detalhe={
        <div className="lk-org-sugeridas">
          {lista.map((s) => (
            <label key={s.name} className="lk-check">
              <input type="checkbox" checked={marcadas.includes(s.name)} onChange={(e) => setMarcadas(e.target.checked ? [...marcadas, s.name] : marcadas.filter((x) => x !== s.name))} />
              {s.icon} {s.name}
            </label>
          ))}
        </div>
      }
      acao={t('links.organizar.criarSelecionadas', { count: marcadas.length })}
      perigo={false}
      onConfirm={async () => {
        if (!marcadas.length) return
        await window.api.links.categoryCreateMany(lista.filter((s) => marcadas.includes(s.name)))
        await carregarApoio()
      }}
      onClose={onClose}
    />
  )
}

function ExcluirCategoria({ categoria, onClose }: { categoria: CategoriaLinks; onClose: () => void }): React.ReactElement {
  const { categorias, carregarApoio, carregar } = useLinksStore()
  const [destino, setDestino] = useState<string>('nenhuma')
  const [previa, setPrevia] = useState<PreviaMesclagem | null>(null)
  useEffect(() => {
    void window.api.links.categoryPreview(categoria.id, destino === 'nenhuma' ? null : Number(destino)).then(setPrevia)
  }, [categoria.id, destino])
  const emUso = (previa?.links ?? categoria.count) > 0
  return (
    <Confirmar
      titulo={t('links.organizar.excluirCategoria', { nome: categoria.name })}
      texto={emUso ? t('links.organizar.excluirEmUso', { count: previa?.links ?? categoria.count }) : t('links.organizar.excluirVazia')}
      detalhe={
        emUso ? (
          <label className="editor-field">
            <span>{t('links.organizar.paraOnde')}</span>
            <select value={destino} onChange={(e) => setDestino(e.target.value)}>
              <option value="nenhuma">{t('links.organizar.desassociar')}</option>
              {categorias
                .filter((c) => c.id !== categoria.id)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {t('links.organizar.transferirPara', { nome: c.name })}
                  </option>
                ))}
            </select>
          </label>
        ) : undefined
      }
      acao={t('links.acao.excluir')}
      onConfirm={async () => {
        await window.api.links.categoryDelete(categoria.id, emUso && previa ? { destinoId: destino === 'nenhuma' ? null : Number(destino), token: previa.token } : undefined)
        await carregarApoio()
        await carregar()
      }}
      onClose={onClose}
    />
  )
}

function Tags(): React.ReactElement {
  const { tags, carregarApoio, carregar } = useLinksStore()
  const [erro, setErro] = useState<string | null>(null)
  const [redundancias, setRedundancias] = useState<RedundanciaTag[]>([])
  const [mesclando, setMesclando] = useState<{ origem: TagLinks; destino: TagLinks; previa: PreviaMesclagem } | null>(null)
  const [excluindo, setExcluindo] = useState<TagLinks | null>(null)
  const [destinoDe, setDestinoDe] = useState<Record<number, string>>({})

  useEffect(() => {
    void window.api.links.tagRedundancies().then(setRedundancias)
  }, [tags])

  const tentar = async (fn: () => Promise<unknown>): Promise<void> => {
    setErro(null)
    try {
      await fn()
      await carregarApoio()
      await carregar()
    } catch (e) {
      setErro(mensagemDe(e))
    }
  }
  const prepararMesclagem = async (origem: TagLinks, destino: TagLinks): Promise<void> => {
    try {
      setMesclando({ origem, destino, previa: await window.api.links.tagMergePreview([origem.id], destino.id) })
    } catch (e) {
      setErro(mensagemDe(e))
    }
  }

  return (
    <div className="lk-org">
      {erro && (
        <p className="lk-erro" role="alert">
          {erro}
        </p>
      )}
      {redundancias.length > 0 && (
        <div className="lk-org-redund">
          <strong>{t('links.organizar.redundancias')}</strong>
          <ul>
            {redundancias.map((r) => (
              <li key={`${r.a.id}-${r.b.id}`}>
                {r.a.name} ↔ {r.b.name} <small>({t(`links.organizar.motivo.${r.motivo}`)})</small>{' '}
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void prepararMesclagem(r.a.count <= r.b.count ? r.a : r.b, r.a.count <= r.b.count ? r.b : r.a)}>
                  {t('links.organizar.mesclar')}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {tags.length === 0 && <p className="empty-hint">{t('links.organizar.semTags')}</p>}
      <ul className="lk-org-lista">
        {tags.map((tg) => (
          <li key={tg.id}>
            <input
              defaultValue={tg.name}
              onBlur={(e) => e.target.value.trim() && e.target.value !== tg.name && void tentar(() => window.api.links.tagUpdate(tg.id, { name: e.target.value }))}
              aria-label={t('links.organizar.nome')}
            />
            <span className="lk-org-n">{t('links.organizar.nLinks', { count: tg.count })}</span>
            <select
              value={destinoDe[tg.id] ?? ''}
              onChange={(e) => {
                setDestinoDe({ ...destinoDe, [tg.id]: e.target.value })
                const d = tags.find((x) => x.id === Number(e.target.value))
                if (d) void prepararMesclagem(tg, d)
              }}
              aria-label={t('links.organizar.mesclarEm')}
            >
              <option value="">{t('links.organizar.mesclarEm')}</option>
              {tags
                .filter((x) => x.id !== tg.id)
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
            </select>
            <button type="button" className="btn btn-danger btn-sm" onClick={() => setExcluindo(tg)} aria-label={t('links.acao.excluir')}>
              ✕
            </button>
          </li>
        ))}
      </ul>
      {mesclando && (
        <Confirmar
          titulo={t('links.organizar.mesclar')}
          texto={t('links.organizar.mesclarTexto', { origem: mesclando.origem.name, destino: mesclando.destino.name, count: mesclando.previa.links })}
          acao={t('links.organizar.mesclar')}
          perigo={false}
          onConfirm={() => tentar(() => window.api.links.tagMerge([mesclando.origem.id], mesclando.destino.id, mesclando.previa.token))}
          onClose={() => {
            setMesclando(null)
            setDestinoDe({})
          }}
        />
      )}
      {excluindo && (
        <Confirmar
          titulo={t('links.organizar.excluirTag', { nome: excluindo.name })}
          texto={t('links.organizar.excluirTagTexto', { count: excluindo.count })}
          acao={t('links.acao.excluir')}
          onConfirm={() => tentar(() => window.api.links.tagDelete(excluindo.id))}
          onClose={() => setExcluindo(null)}
        />
      )}
    </div>
  )
}
