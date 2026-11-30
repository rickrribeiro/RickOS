import React, { useEffect, useMemo, useState } from 'react'
import { FINALIDADES, type Finalidade, type ItemSessao, type SessaoResumo } from '../../../../shared/links/tipos'
import { fmtDateTime, t } from '../../../i18n'
import { abrirEnderecos } from '../lib/abrir'
import { useLinksStore } from '../store/linksStore'
import type { AcoesLista } from './ListaLinks'
import { Avatar, Confirmar, Modal, mensagemDe } from './ui'

/**
 * Sessões (L5): snapshots de navegação (URL, título, ordem, janela). Restaurar abre as URLs; não recupera estado de
 * página. Itens só viram links permanentes ou entram numa coleção por ação explícita. Salvar não fecha abas.
 */

const confirmarMuitos = (n: number): boolean => window.confirm(t('links.abrir.confirmar', { count: n }))

export function SessoesView({ acoes }: { acoes: AcoesLista }): React.ReactElement {
  const [arquivadas, setArquivadas] = useState(false)
  const [lista, setLista] = useState<SessaoResumo[] | null>(null)
  const [aberta, setAberta] = useState<number | null>(null)
  const carregar = (): void => void window.api.links.sessoes(arquivadas).then(setLista).catch((e) => acoes.aviso(mensagemDe(e)))
  useEffect(carregar, [arquivadas])
  useEffect(() => window.api.links.onChanged(carregar), [arquivadas])
  const sessao = lista?.find((s) => s.id === aberta)
  if (sessao) return <DetalheSessao sessao={sessao} acoes={acoes} onVoltar={() => setAberta(null)} />
  return (
    <section className="lk-conteudo-lista" aria-label={t('links.visao.sessoes')}>
      <header className="lk-visao-topo">
        <h3>{t('links.visao.sessoes')}</h3>
        <p className="lk-visao-desc">{t('links.visaoDesc.sessoes')}</p>
        <span className="lk-triar">
          <div className="lk-seg" role="radiogroup">
            {[false, true].map((a) => (
              <button key={String(a)} type="button" role="radio" aria-checked={arquivadas === a} className={arquivadas === a ? 'on' : ''} onClick={() => setArquivadas(a)}>
                {a ? t('links.ses.arquivadas') : t('links.ses.ativas')}
              </button>
            ))}
          </div>
        </span>
      </header>
      {lista && !lista.length && <div className="empty-hint">{arquivadas ? t('links.ses.semArquivadas') : t('links.ses.vazio')}</div>}
      <ul className="lk-ses-lista">
        {lista?.map((s) => (
          <li key={s.id}>
            <button type="button" className="lk-ses-item" onClick={() => setAberta(s.id)}>
              <span className="lk-ses-nome">
                {s.source === 'safari' ? '🧭 ' : '🪟 '}
                {s.name}
              </span>
              <span className="lk-ses-meta">
                {fmtDateTime(s.capturedAt, { dateStyle: 'medium', timeStyle: 'short' })} · {t('links.ses.nItens', { count: s.itens })}
                {s.janelas > 1 && ` · ${t('links.ses.nJanelas', { count: s.janelas })}`}
              </span>
              {s.note && <span className="lk-col-desc">{s.note}</span>}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function DetalheSessao({ sessao, acoes, onVoltar }: { sessao: SessaoResumo; acoes: AcoesLista; onVoltar: () => void }): React.ReactElement {
  const { colecoes } = useLinksStore()
  const [itens, setItens] = useState<ItemSessao[] | null>(null)
  const [sel, setSel] = useState<Set<number>>(new Set())
  const [finalidade, setFinalidade] = useState<Finalidade>('inbox')
  const [colecao, setColecao] = useState<string>('')
  const [excluindo, setExcluindo] = useState(false)
  const [nome, setNome] = useState(sessao.name)
  const [nota, setNota] = useState(sessao.note ?? '')
  const carregar = (): void => void window.api.links.sessaoItens(sessao.id).then(setItens).catch((e) => acoes.aviso(mensagemDe(e)))
  useEffect(carregar, [sessao.id])
  const lista = itens ?? []
  const janelas = useMemo(() => [...new Set(lista.map((i) => i.windowIndex))], [lista])
  const escolhidos = sel.size ? lista.filter((i) => sel.has(i.id)) : lista
  const alvoRotulo = sel.size ? t('links.ses.selecionados', { count: sel.size }) : t('links.ses.todos', { count: lista.length })

  const tentar = (fn: () => Promise<string | void>): void =>
    void fn()
      .then((m) => {
        if (m) acoes.aviso(m)
        carregar()
      })
      .catch((e) => acoes.aviso(mensagemDe(e)))
  async function restaurar(): Promise<void> {
    const r = await abrirEnderecos(escolhidos, confirmarMuitos)
    if (!r.cancelado) acoes.aviso([t('links.abrir.abertos', { count: r.abertos }), r.bloqueados ? t('links.abrir.bloqueados', { count: r.bloqueados }) : '', r.recusados ? t('links.abrir.recusados', { count: r.recusados }) : ''].filter(Boolean).join(' · '))
  }
  const alternarJanela = (w: number): void => {
    const ids = lista.filter((i) => i.windowIndex === w).map((i) => i.id)
    const todos = ids.every((id) => sel.has(id))
    setSel((s) => {
      const n = new Set(s)
      for (const id of ids) if (todos) n.delete(id)
      else n.add(id)
      return n
    })
  }

  return (
    <section className="lk-conteudo-lista" aria-label={sessao.name}>
      <header className="lk-visao-topo">
        <h3>
          <button type="button" className="lk-link" onClick={onVoltar}>
            {t('links.visao.sessoes')}
          </button>{' '}
          › {sessao.name}
        </h3>
        <p className="lk-visao-desc">
          {t('links.ses.capturadaEm', { data: fmtDateTime(sessao.capturedAt, { dateStyle: 'medium', timeStyle: 'short' }) })} · {t(`links.ses.origem.${sessao.source === 'safari' ? 'safari' : sessao.source === 'importacao' ? 'importacao' : 'selecao'}`)}
        </p>
        <span className="lk-triar">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => tentar(() => window.api.links.sessaoAtualizar(sessao.id, { arquivada: !sessao.archivedAt }).then(() => onVoltar()))}>
            {sessao.archivedAt ? `↩ ${t('links.acao.restaurar')}` : `🗄 ${t('links.acao.arquivar')}`}
          </button>
          <button type="button" className="btn btn-danger btn-sm" onClick={() => setExcluindo(true)}>
            {t('links.acao.excluir')}
          </button>
        </span>
      </header>
      <div className="lk-form lk-ses-cabeca">
        <input value={nome} onChange={(e) => setNome(e.target.value)} onBlur={() => nome.trim() && nome !== sessao.name && tentar(() => window.api.links.sessaoAtualizar(sessao.id, { name: nome }).then(() => undefined))} aria-label={t('links.ses.nome')} />
        <textarea rows={2} value={nota} placeholder={t('links.ses.notaPlaceholder')} onChange={(e) => setNota(e.target.value)} onBlur={() => nota !== (sessao.note ?? '') && tentar(() => window.api.links.sessaoAtualizar(sessao.id, { note: nota.trim() || null }).then(() => undefined))} aria-label={t('links.ses.nota')} />
        <p className="lk-visao-desc">{t('links.ses.limite')}</p>
      </div>
      <div className="lk-ses-acoes">
        <button type="button" className="btn btn-primary btn-sm" disabled={!lista.length} onClick={() => void restaurar()}>
          ↗ {t('links.ses.restaurar', { alvo: alvoRotulo })}
        </button>
        <span className="lk-linha-campo">
          <select value={finalidade} onChange={(e) => setFinalidade(e.target.value as Finalidade)} aria-label={t('links.campo.finalidade')}>
            {FINALIDADES.map((f) => (
              <option key={f} value={f}>
                {t(`links.finalidade.${f}`)}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!lista.length}
            onClick={() => tentar(async () => {
              const r = await window.api.links.sessaoParaLinks(sessao.id, escolhidos.map((i) => i.id), finalidade)
              return t('links.ses.viraramLinks', { count: r.criados, existentes: r.existentes })
            })}
          >
            {t('links.ses.paraLinks', { alvo: alvoRotulo })}
          </button>
        </span>
        {colecoes.length > 0 && (
          <span className="lk-linha-campo">
            <select value={colecao} onChange={(e) => setColecao(e.target.value)} aria-label={t('links.ses.colecao')}>
              <option value="">{t('links.ses.colecao')}</option>
              {colecoes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={!colecao || !lista.length}
              title={t('links.ses.colecaoDica')}
              onClick={() => tentar(async () => {
                const r = await window.api.links.sessaoParaColecao(sessao.id, escolhidos.map((i) => i.id), Number(colecao))
                return t('links.ses.naColecao', { count: r.adicionados, criados: r.criados })
              })}
            >
              {t('links.ses.adicionar')}
            </button>
          </span>
        )}
      </div>
      {janelas.map((w) => (
        <div key={w} className="lk-grupo">
          {janelas.length > 1 && (
            <div className="lk-ses-janela">
              <label className="lk-check">
                <input type="checkbox" checked={lista.filter((i) => i.windowIndex === w).every((i) => sel.has(i.id))} onChange={() => alternarJanela(w)} />
                {t('links.saf.janelaN', { n: w + 1 })}
              </label>
            </div>
          )}
          <ol className="lk-fila">
            {lista
              .filter((i) => i.windowIndex === w)
              .map((i) => (
                <li key={i.id}>
                  <input type="checkbox" checked={sel.has(i.id)} onChange={() => setSel((s) => { const n = new Set(s); if (n.has(i.id)) n.delete(i.id); else n.add(i.id); return n })} aria-label={i.title ?? i.urlExibicao} />
                  <Avatar dominio={dominioDe(i.url)} titulo={i.title ?? i.url} />
                  <button type="button" className="lk-titulo" disabled={!i.abrir} title={i.urlExibicao} onClick={() => void abrirEnderecos([i], confirmarMuitos)}>
                    {i.title || i.urlExibicao}
                  </button>
                  <span className="lk-dominio">{i.linkId ? `🔗 ${t('links.ses.temLink')}` : dominioDe(i.url)}</span>
                </li>
              ))}
          </ol>
        </div>
      ))}
      {excluindo && (
        <Confirmar
          titulo={t('links.ses.excluirTitulo', { nome: sessao.name })}
          texto={t('links.ses.excluirTexto')}
          acao={t('links.acao.excluir')}
          onConfirm={async () => {
            await window.api.links.sessaoExcluir(sessao.id)
            onVoltar()
          }}
          onClose={() => setExcluindo(false)}
        />
      )}
    </section>
  )
}

function dominioDe(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return null
  }
}

/** Nova sessão a partir de links (seleção). Não fecha abas, não cria links. */
export function NovaSessao({ linkIds, onClose, onAviso }: { linkIds: number[]; onClose: () => void; onAviso: (m: string) => void }): React.ReactElement {
  const [nome, setNome] = useState('')
  const [nota, setNota] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  async function salvar(): Promise<void> {
    try {
      const s = await window.api.links.sessaoDeLinks(nome, nota.trim() || null, linkIds)
      onAviso(t('links.ses.salva', { nome: s.name, count: s.itens }))
      onClose()
    } catch (e) {
      setErro(mensagemDe(e))
    }
  }
  return (
    <Modal titulo={t('links.ses.nova')} onClose={onClose}>
      <div className="lk-form">
        <p className="lk-visao-desc">{t('links.ses.novaTexto', { count: linkIds.length })}</p>
        <input value={nome} autoFocus onChange={(e) => setNome(e.target.value)} placeholder={t('links.ses.nome')} aria-label={t('links.ses.nome')} />
        <textarea rows={2} value={nota} onChange={(e) => setNota(e.target.value)} placeholder={t('links.ses.notaPlaceholder')} aria-label={t('links.ses.nota')} />
        {erro && <p className="lk-erro" role="alert">{erro}</p>}
      </div>
      <div className="modal-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          {t('links.ia.cancelar')}
        </button>
        <button type="button" className="btn btn-primary" disabled={!nome.trim()} onClick={() => void salvar()}>
          {t('links.acao.salvar')}
        </button>
      </div>
    </Modal>
  )
}
