import React, { useMemo, useState } from 'react'
import { FINALIDADES, type AcaoImportacao, type DecisoesImportacao, type Finalidade, type ItemPrevia, type PreviaImportacao, type StatusPrevia } from '../../../../../shared/links/tipos'
import { t } from '../../../../i18n'
import { useLinksStore } from '../../store/linksStore'
import { TagPicker } from '../TagPicker'
import { mensagemDe } from '../ui'

/** Escolhas do usuário por item (só as que diferem do padrão do status). */
export type Escolhas = Map<number, { acao?: AcaoImportacao; titulo?: string | null }>

export interface OpcoesLote {
  destino: Finalidade
  categoriaId: number | null
  tags: string[]
  gruposComoTag: string[]
  tagsDaFonte: boolean
  restaurarJson: boolean
}

export const acaoDe = (it: ItemPrevia, e: Escolhas): AcaoImportacao => e.get(it.i)?.acao ?? it.acaoPadrao
/** Vai virar um link novo? */
export const criaLink = (it: ItemPrevia, e: Escolhas): boolean => {
  const a = acaoDe(it, e)
  if (it.status === 'invalido') return false
  if (it.status === 'existente') return a === 'manter_ambos'
  return a === 'importar' || a === 'manter_ambos'
}

const POR_PAGINA = 100
const FILTROS: Array<StatusPrevia | 'todos'> = ['todos', 'novo', 'parecido', 'existente', 'duplicado_lote', 'invalido']

/** Ações possíveis para cada status (a primeira é a padrão). */
function acoesPara(it: ItemPrevia): AcaoImportacao[] {
  switch (it.status) {
    case 'novo':
    case 'parecido':
      return ['importar', 'ignorar']
    case 'existente':
      return it.existente?.tituloProvisorio && it.titulo ? ['usar_existente', 'completar_existente', 'manter_ambos', 'ignorar'] : ['usar_existente', 'manter_ambos', 'ignorar']
    case 'duplicado_lote':
      return ['ignorar', 'importar']
    default:
      return ['ignorar']
  }
}

/**
 * Revisão da prévia (importação e captura do Safari): contagens por situação (que também filtram), destino e
 * classificações opcionais do lote, grupos que podem virar tag (nunca automático), lista paginada com escolha por
 * item, correção de URL inválida e título. Confirmar sem revisar item a item é sempre possível.
 */
export function PreviaImportacaoView({
  previa,
  escolhas,
  setEscolhas,
  opcoes,
  setOpcoes,
  onPreviaAtualizada,
  extraItem
}: {
  previa: PreviaImportacao
  escolhas: Escolhas
  setEscolhas: (e: Escolhas) => void
  opcoes: OpcoesLote
  setOpcoes: (o: OpcoesLote) => void
  onPreviaAtualizada: (p: PreviaImportacao) => void
  /** Coluna extra por item (ex.: "fechar esta aba" na captura do Safari). */
  extraItem?: (it: ItemPrevia) => React.ReactNode
}): React.ReactElement {
  const categorias = useLinksStore((s) => s.categorias)
  const [filtro, setFiltro] = useState<StatusPrevia | 'todos'>('todos')
  const [pagina, setPagina] = useState(0)
  const [corrigindo, setCorrigindo] = useState<{ i: number; url: string } | null>(null)
  const [editandoTitulo, setEditandoTitulo] = useState<{ i: number; titulo: string } | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  const visiveis = useMemo(() => previa.itens.filter((it) => filtro === 'todos' || it.status === filtro), [previa, filtro])
  const paginaItens = visiveis.slice(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA)
  const totalPaginas = Math.max(1, Math.ceil(visiveis.length / POR_PAGINA))
  const temTagsFonte = previa.itens.some((it) => it.tags.length > 0) && previa.formato !== 'json'

  function escolher(i: number, patch: { acao?: AcaoImportacao; titulo?: string | null }): void {
    const n = new Map(escolhas)
    n.set(i, { ...n.get(i), ...patch })
    setEscolhas(n)
  }
  function marcarVisiveis(incluir: boolean): void {
    const n = new Map(escolhas)
    for (const it of visiveis) {
      if (it.status === 'invalido') continue
      if (it.status === 'existente') n.set(it.i, { ...n.get(it.i), acao: incluir ? 'usar_existente' : 'ignorar' })
      else n.set(it.i, { ...n.get(it.i), acao: incluir ? 'importar' : 'ignorar' })
    }
    setEscolhas(n)
  }
  async function corrigir(): Promise<void> {
    if (!corrigindo) return
    try {
      onPreviaAtualizada(await window.api.links.importCorrigir(previa.id, corrigindo.i, corrigindo.url))
      setCorrigindo(null)
      setErro(null)
    } catch (e) {
      setErro(mensagemDe(e))
    }
  }

  return (
    <div className="lk-imp-previa">
      <div className="lk-imp-contagens" role="tablist" aria-label={t('links.imp.situacoes')}>
        {FILTROS.map((f) => {
          const n = f === 'todos' ? previa.itens.length : previa.contagens[f]
          if (f !== 'todos' && n === 0) return null
          return (
            <button key={f} type="button" role="tab" aria-selected={filtro === f} className={`lk-imp-cont lk-imp-${f} ${filtro === f ? 'on' : ''}`} onClick={() => (setFiltro(f), setPagina(0))}>
              {t(`links.imp.status.${f}`)} <b>{n}</b>
            </button>
          )
        })}
      </div>
      {(previa.erros.length > 0 || previa.truncado) && (
        <p className="lk-aviso">
          {previa.erros.length > 0 && t('links.imp.errosLeitura', { count: previa.erros.length, linhas: previa.erros.slice(0, 8).map((e) => e.linha ?? '—').join(', ') })}
          {previa.truncado && ` ${t('links.imp.truncado')}`}
        </p>
      )}

      <fieldset className="lk-imp-lote">
        <legend>{t('links.imp.paraOsNovos')}</legend>
        <div className="lk-seg" role="radiogroup" aria-label={t('links.campo.finalidade')}>
          {FINALIDADES.map((f) => (
            <button key={f} type="button" role="radio" aria-checked={opcoes.destino === f} className={opcoes.destino === f ? 'on' : ''} onClick={() => setOpcoes({ ...opcoes, destino: f })}>
              {t(`links.finalidade.${f}`)}
            </button>
          ))}
        </div>
        <select value={opcoes.categoriaId ?? ''} onChange={(e) => setOpcoes({ ...opcoes, categoriaId: e.target.value ? Number(e.target.value) : null })} aria-label={t('links.campo.categoria')}>
          <option value="">{t('links.categoria.nenhuma')}</option>
          {categorias.map((c) => (
            <option key={c.id} value={c.id}>
              {c.icon ? `${c.icon} ` : ''}
              {c.name}
            </option>
          ))}
        </select>
        <div className="lk-imp-tags">
          <TagPicker value={opcoes.tags} onChange={(tags) => setOpcoes({ ...opcoes, tags })} />
        </div>
        {temTagsFonte && (
          <label className="lk-check">
            <input type="checkbox" checked={opcoes.tagsDaFonte} onChange={(e) => setOpcoes({ ...opcoes, tagsDaFonte: e.target.checked })} />
            {t('links.imp.tagsDaFonte')}
          </label>
        )}
        {previa.restauracao && (
          <label className="lk-check">
            <input type="checkbox" checked={opcoes.restaurarJson} onChange={(e) => setOpcoes({ ...opcoes, restaurarJson: e.target.checked })} />
            {t('links.imp.restaurar', { categorias: previa.restauracao.categoriasNovas.length, tags: previa.restauracao.tagsNovas.length })}
          </label>
        )}
      </fieldset>

      {previa.grupos.length > 0 && (
        <details className="lk-imp-grupos">
          <summary>{t('links.imp.grupos', { count: previa.grupos.length })}</summary>
          <p className="lk-visao-desc">{t('links.imp.gruposDica')}</p>
          <ul>
            {previa.grupos.slice(0, 200).map((g) => (
              <li key={g.nome}>
                <label className="lk-check">
                  <input
                    type="checkbox"
                    checked={opcoes.gruposComoTag.includes(g.nome)}
                    onChange={(e) => setOpcoes({ ...opcoes, gruposComoTag: e.target.checked ? [...opcoes.gruposComoTag, g.nome] : opcoes.gruposComoTag.filter((x) => x !== g.nome) })}
                  />
                  {g.nome} <span className="lk-n">{g.quantidade}</span>
                </label>
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="lk-imp-acoes-lista">
        <button type="button" className="lk-link" onClick={() => marcarVisiveis(true)}>
          {t('links.imp.incluirTodos')}
        </button>
        <button type="button" className="lk-link" onClick={() => marcarVisiveis(false)}>
          {t('links.imp.ignorarTodos')}
        </button>
        <span className="lk-n">{t('links.imp.mostrando', { de: visiveis.length ? pagina * POR_PAGINA + 1 : 0, ate: Math.min(visiveis.length, (pagina + 1) * POR_PAGINA), count: visiveis.length })}</span>
      </div>
      {erro && (
        <p className="lk-erro" role="alert">
          {erro}
        </p>
      )}
      <ul className="lk-imp-itens">
        {paginaItens.map((it) => {
          const acoes = acoesPara(it)
          const acao = acaoDe(it, escolhas)
          const titulo = escolhas.get(it.i)?.titulo !== undefined ? escolhas.get(it.i)!.titulo : it.titulo
          return (
            <li key={it.i} className={`lk-imp-item lk-imp-${it.status} ${criaLink(it, escolhas) ? '' : 'fora'}`}>
              <span className={`lk-imp-badge lk-imp-${it.status}`}>{t(`links.imp.status.${it.status}`)}</span>
              <div className="lk-imp-corpo">
                {editandoTitulo?.i === it.i ? (
                  <input
                    autoFocus
                    value={editandoTitulo.titulo}
                    onChange={(e) => setEditandoTitulo({ i: it.i, titulo: e.target.value })}
                    onBlur={() => (escolher(it.i, { titulo: editandoTitulo.titulo }), setEditandoTitulo(null))}
                    onKeyDown={(e) => e.key === 'Enter' && (escolher(it.i, { titulo: editandoTitulo.titulo }), setEditandoTitulo(null))}
                    aria-label={t('links.campo.titulo')}
                  />
                ) : (
                  <button type="button" className="lk-imp-titulo" onClick={() => setEditandoTitulo({ i: it.i, titulo: titulo ?? '' })} title={t('links.imp.editarTitulo')}>
                    {titulo || <span className="lk-n">{t('links.imp.semTitulo')}</span>}
                  </button>
                )}
                <span className="lk-imp-url" title={it.urlExibicao}>
                  {it.urlExibicao}
                </span>
                {it.grupo && <span className="lk-imp-grupo">{it.grupo}</span>}
                {it.status === 'existente' && it.existente && <span className="lk-imp-nota">{t('links.imp.jaExiste', { titulo: it.existente.title, destino: t(`links.finalidade.${it.existente.purpose}`) })}</span>}
                {it.status === 'parecido' && it.parecido && (
                  <span className="lk-imp-nota">{t('links.imp.pareceCom', { titulo: it.parecido.titulo, diferencas: it.parecido.diferencas.map((d) => t(`links.imp.dif.${d}` as 'links.imp.dif.protocolo')).join(', ') })}</span>
                )}
                {it.status === 'duplicado_lote' && <span className="lk-imp-nota">{t('links.imp.repetidoNoArquivo', { n: (it.duplicadoDe ?? 0) + 1 })}</span>}
                {it.status === 'invalido' &&
                  (corrigindo?.i === it.i ? (
                    <span className="lk-linha-campo">
                      <input autoFocus value={corrigindo.url} onChange={(e) => setCorrigindo({ i: it.i, url: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && void corrigir()} aria-label={t('links.campo.url')} />
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => void corrigir()}>
                        {t('links.imp.corrigir')}
                      </button>
                    </span>
                  ) : (
                    <span className="lk-imp-nota">
                      {t(`links.urlInvalida.${(it.motivo ?? 'malformada') as 'malformada'}`)}{' '}
                      <button type="button" className="lk-link" onClick={() => setCorrigindo({ i: it.i, url: it.url })}>
                        {t('links.imp.corrigirUrl')}
                      </button>
                    </span>
                  ))}
              </div>
              {extraItem?.(it)}
              {acoes.length > 1 && (
                <select value={acao} onChange={(e) => escolher(it.i, { acao: e.target.value as AcaoImportacao })} aria-label={t('links.imp.acaoItem')}>
                  {acoes.map((a) => (
                    <option key={a} value={a}>
                      {t(`links.imp.acao.${a}`)}
                    </option>
                  ))}
                </select>
              )}
            </li>
          )
        })}
      </ul>
      {totalPaginas > 1 && (
        <div className="lk-imp-paginas">
          <button type="button" className="btn btn-secondary btn-sm" disabled={pagina === 0} onClick={() => setPagina(pagina - 1)}>
            ←
          </button>
          <span>{t('links.imp.pagina', { n: pagina + 1, total: totalPaginas })}</span>
          <button type="button" className="btn btn-secondary btn-sm" disabled={pagina >= totalPaginas - 1} onClick={() => setPagina(pagina + 1)}>
            →
          </button>
        </div>
      )}
    </div>
  )
}

/** Decisões para o servidor: só o que difere do padrão. */
export function decisoesDe(previa: PreviaImportacao, escolhas: Escolhas, opcoes: OpcoesLote, reqId: string): DecisoesImportacao {
  return {
    reqId,
    destino: opcoes.destino,
    categoriaId: opcoes.categoriaId,
    tags: opcoes.tags,
    gruposComoTag: opcoes.gruposComoTag,
    tagsDaFonte: opcoes.tagsDaFonte,
    restaurarJson: opcoes.restaurarJson,
    itens: [...escolhas].filter(([i]) => i < previa.itens.length).map(([i, e]) => ({ i, ...e }))
  }
}

export const opcoesPadrao = (destino: Finalidade = 'inbox'): OpcoesLote => ({ destino, categoriaId: null, tags: [], gruposComoTag: [], tagsDaFonte: false, restaurarJson: false })

export function novoReqId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}
