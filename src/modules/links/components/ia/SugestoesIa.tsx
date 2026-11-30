import React, { useEffect, useMemo, useState } from 'react'
import { FINALIDADES, type AprovacaoProposta, type EstimativaIa, type Finalidade, type JobIa, type PropostaIa } from '../../../../../shared/links/tipos'
import { tituloProvisorio } from '../../../../../shared/links/url'
import { fmtNumber, t } from '../../../../i18n'
import { useLinksStore } from '../../store/linksStore'
import { Avatar, Modal, mensagemDe } from '../ui'

/**
 * IA manual (LK-307). Nada começa sem esta confirmação: quantidade, motor/modelo, dados EXATOS enviados (amostra),
 * campos que podem ser sugeridos, retenção. Dá para reduzir o escopo. Nada é aplicado sem aprovação.
 */
export function ConfirmarIa({ ids, onClose, onIniciado }: { ids: number[]; onClose: () => void; onIniciado: (j: JobIa) => void }): React.ReactElement {
  const [est, setEst] = useState<EstimativaIa | null>(null)
  const [limite, setLimite] = useState(ids.length)
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const escopo = ids.slice(0, Math.max(1, Math.min(limite, ids.length)))
  useEffect(() => {
    window.api.links.iaEstimar(escopo).then(setEst).catch((e) => setErro(mensagemDe(e)))
  }, [escopo.length])
  async function iniciar(): Promise<void> {
    setOcupado(true)
    try {
      onIniciado(await window.api.links.iaIniciar(escopo))
      onClose()
    } catch (e) {
      setErro(mensagemDe(e))
      setOcupado(false)
    }
  }
  return (
    <Modal titulo={t('links.ia.confirmarTitulo')} onClose={onClose} largo>
      {!est && !erro && <p className="empty-hint">{t('links.lista.carregando')}</p>}
      {erro && <p className="lk-erro" role="alert">{erro}</p>}
      {est && (
        <div className="lk-form lk-ia-confirma">
          <p className="lk-confirma">{t('links.ia.resumo', { count: est.quantidade, lotes: est.lotes, motor: est.motor, modelo: est.modelo || t('links.ia.padrao'), effort: est.effort || t('links.ia.padrao') })}</p>
          {ids.length > 1 && (
            <label className="lk-check">
              {t('links.ia.limitar')}
              <input type="number" min={1} max={ids.length} value={limite} onChange={(e) => setLimite(Number(e.target.value) || 1)} style={{ width: 90 }} />
              {t('links.ia.deTotal', { count: ids.length })}
            </label>
          )}
          <p className="lk-aviso">{t('links.ia.enviado', { caracteres: fmtNumber(est.caracteres) })}</p>
          {est.internos > 0 && <p className="lk-aviso">{t('links.ia.internos', { count: est.internos })}</p>}
          <details>
            <summary>{t('links.ia.amostra')}</summary>
            <pre className="lk-ia-amostra">{JSON.stringify(est.exemplo, null, 2)}</pre>
          </details>
          <p className="lk-aviso">{t('links.ia.campos')}</p>
          <p className="lk-aviso">{t('links.ia.retencao')}</p>
          <div className="modal-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              {t('links.acao.cancelar')}
            </button>
            <button type="button" className="btn btn-primary" disabled={ocupado} onClick={() => void iniciar()}>
              ✨ {t('links.ia.iniciar', { count: est.quantidade })}
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}

/** Progresso de uma classificação pedida (canto da tela): cancelar, ver sugestões, tentar de novo só as falhas. */
export function PainelIa({ job, setJob, onRevisar, onRepetir }: { job: JobIa; setJob: (j: JobIa | null) => void; onRevisar: () => void; onRepetir: (ids: number[]) => void }): React.ReactElement {
  useEffect(() => window.api.links.onIa((j) => j.id === job.id && setJob(j)), [job.id])
  return (
    <div className="lk-ia-painel" role="status">
      {job.estado === 'rodando' ? (
        <>
          <span>{t('links.ia.rodando', { feitos: job.feitos, total: job.total, count: job.propostas })}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void window.api.links.iaCancelar(job.id).then((j) => j && setJob(j))}>
            {t('links.ia.cancelar')}
          </button>
        </>
      ) : (
        <>
          <span>
            {job.tipo === 'enriquecer'
              ? `${t('links.enr.prontos', { count: job.propostas })}${job.inacessiveis?.length ? ` · ${t('links.enr.inacessiveis', { count: job.inacessiveis.length })}` : ''}${job.falhas.length ? ` · ${t('links.enr.falhas', { count: job.falhas.length })}` : ''}`
              : job.estado === 'cancelado'
                ? t('links.ia.cancelado', { count: job.propostas })
                : t('links.ia.pronto', { count: job.propostas })}
          </span>
          {job.propostas > 0 && job.tipo !== 'enriquecer' && (
            <button type="button" className="btn btn-primary btn-sm" onClick={onRevisar}>
              {t('links.ia.revisar')}
            </button>
          )}
          {job.falhas.length > 0 && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onRepetir(job.falhas)}>
              {t('links.ia.repetirFalhas', { count: job.falhas.length })}
            </button>
          )}
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setJob(null)} aria-label={t('links.acao.fechar')}>
            ✕
          </button>
        </>
      )}
    </div>
  )
}

interface Selecao {
  purpose: boolean
  categoria: boolean
  categoriaNova: boolean
  tags: Set<string>
  title: boolean
  description: boolean
  forcar: boolean
  valores: { purpose?: Finalidade; title: string; description: string }
}

function selecaoPadrao(p: PropostaIa): Selecao {
  return {
    purpose: !!p.campos.finalidade && p.campos.finalidade !== p.link.purpose,
    categoria: !!p.campos.categoria,
    categoriaNova: false,
    tags: new Set(p.campos.tags ?? []),
    // título só vem marcado quando o atual é o provisório (endereço); nunca sobrescreve um título do usuário
    title: !!p.campos.titulo && p.link.title === tituloProvisorio(p.link.url),
    description: false,
    forcar: false,
    valores: { purpose: p.campos.finalidade, title: p.campos.titulo ?? '', description: p.campos.descricao ?? '' }
  }
}

/** Revisão das sugestões: por campo, por proposta e em lote. Corrigir = editar o valor antes de aprovar. */
export function PropostasIa({ onClose, onAviso }: { onClose: () => void; onAviso: (m: string) => void }): React.ReactElement {
  const categorias = useLinksStore((s) => s.categorias)
  const [propostas, setPropostas] = useState<PropostaIa[] | null>(null)
  const [sel, setSel] = useState<Map<number, Selecao>>(new Map())
  const [marcadas, setMarcadas] = useState<Set<number>>(new Set())
  const [erros, setErros] = useState<Map<number, string>>(new Map())
  const [ocupado, setOcupado] = useState(false)

  async function carregar(): Promise<void> {
    const p = await window.api.links.iaPropostas()
    setPropostas(p)
    setSel(new Map(p.map((x) => [x.id, selecaoPadrao(x)])))
    setMarcadas(new Set(p.filter((x) => !x.desatualizada).map((x) => x.id)))
  }
  useEffect(() => void carregar(), [])

  const atualizarSel = (id: number, patch: Partial<Selecao>): void => setSel((m) => new Map(m).set(id, { ...m.get(id)!, ...patch }))

  function valoresDe(p: PropostaIa, s: Selecao): AprovacaoProposta {
    const v: AprovacaoProposta = {}
    if (s.purpose && s.valores.purpose) v.purpose = s.valores.purpose
    if (s.categoriaNova && p.campos.categoriaNova) v.categoriaNova = p.campos.categoriaNova
    else if (s.categoria && p.campos.categoria) v.categoryId = categorias.find((c) => c.name === p.campos.categoria)?.id ?? undefined
    if (s.tags.size) v.tagsAdicionar = [...s.tags]
    if (s.title && s.valores.title.trim()) v.title = s.valores.title
    if (s.description && s.valores.description.trim()) v.description = s.valores.description
    return v
  }

  async function aprovar(ids: number[]): Promise<void> {
    if (!propostas) return
    setOcupado(true)
    let ok = 0
    const novosErros = new Map(erros)
    for (const id of ids) {
      const p = propostas.find((x) => x.id === id)
      const s = sel.get(id)
      if (!p || !s) continue
      try {
        await window.api.links.iaAprovar(id, valoresDe(p, s), { forcar: s.forcar })
        ok++
        novosErros.delete(id)
      } catch (e) {
        novosErros.set(id, mensagemDe(e))
      }
    }
    setErros(novosErros)
    setOcupado(false)
    onAviso(t('links.ia.aprovadas', { count: ok }))
    await carregar()
  }
  async function rejeitar(ids: number[]): Promise<void> {
    if (!ids.length) return
    await window.api.links.iaRejeitar(ids)
    onAviso(t('links.ia.rejeitadas', { count: ids.length }))
    await carregar()
  }

  const pendentes = useMemo(() => propostas ?? [], [propostas])
  return (
    <Modal titulo={t('links.ia.propostasTitulo', { count: pendentes.length })} onClose={onClose} largo>
      <p className="lk-visao-desc">{t('links.ia.propostasExplica')}</p>
      {propostas === null && <p className="empty-hint">{t('links.lista.carregando')}</p>}
      {propostas?.length === 0 && <p className="empty-hint">{t('links.ia.semPropostas')}</p>}
      <ul className="lk-ia-propostas">
        {pendentes.map((p) => {
          const s = sel.get(p.id)
          if (!s) return null
          const cat = p.campos.categoria
          return (
            <li key={p.id} className={`lk-ia-proposta ${p.desatualizada ? 'desatualizada' : ''}`}>
              <div className="lk-ia-cabeca">
                <input type="checkbox" checked={marcadas.has(p.id)} onChange={(e) => setMarcadas((m) => { const n = new Set(m); if (e.target.checked) n.add(p.id); else n.delete(p.id); return n })} aria-label={p.link.title} />
                <Avatar dominio={p.link.domain} titulo={p.link.title} />
                <div className="lk-imp-corpo">
                  <b>{p.link.title}</b>
                  <span className="lk-imp-url">{p.link.domain ?? p.link.urlExibicao}</span>
                </div>
                <span className={`lk-ia-conf lk-ia-conf-${p.campos.confianca}`}>{t(`links.ia.confianca.${p.campos.confianca}`)}</span>
              </div>
              <p className="lk-imp-nota">{t('links.ia.base')}</p>
              {p.desatualizada && (
                <label className="lk-check lk-aviso">
                  <input type="checkbox" checked={s.forcar} onChange={(e) => atualizarSel(p.id, { forcar: e.target.checked })} />
                  {t('links.ia.desatualizada')}
                </label>
              )}
              <div className="lk-ia-campos">
                {p.campos.finalidade && (
                  <label className="lk-check">
                    <input type="checkbox" checked={s.purpose} onChange={(e) => atualizarSel(p.id, { purpose: e.target.checked })} />
                    {t('links.campo.finalidade')}:
                    <select value={s.valores.purpose} onChange={(e) => atualizarSel(p.id, { valores: { ...s.valores, purpose: e.target.value as Finalidade }, purpose: true })}>
                      {FINALIDADES.map((f) => (
                        <option key={f} value={f}>
                          {t(`links.finalidade.${f}`)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {cat && (
                  <label className="lk-check">
                    <input type="checkbox" checked={s.categoria} onChange={(e) => atualizarSel(p.id, { categoria: e.target.checked, categoriaNova: false })} />
                    {t('links.campo.categoria')}: {cat}
                  </label>
                )}
                {p.campos.categoriaNova && (
                  <label className="lk-check">
                    <input type="checkbox" checked={s.categoriaNova} onChange={(e) => atualizarSel(p.id, { categoriaNova: e.target.checked, categoria: false })} />
                    {t('links.ia.categoriaNova', { nome: p.campos.categoriaNova })}
                  </label>
                )}
                {[...(p.campos.tags ?? []), ...(p.campos.tagsNovas ?? []).map((x) => x.nome)].length > 0 && (
                  <div className="lk-ia-tags">
                    {t('links.campo.tags')}:
                    {(p.campos.tags ?? []).map((tg) => (
                      <button key={tg} type="button" className={`lk-chip ${s.tags.has(tg) ? 'on' : ''}`} aria-pressed={s.tags.has(tg)} onClick={() => { const n = new Set(s.tags); if (n.has(tg)) n.delete(tg); else n.add(tg); atualizarSel(p.id, { tags: n }) }}>
                        {tg}
                      </button>
                    ))}
                    {(p.campos.tagsNovas ?? []).map((tg) => (
                      <button key={tg.nome} type="button" title={tg.motivo} className={`lk-chip lk-ia-nova ${s.tags.has(tg.nome) ? 'on' : ''}`} aria-pressed={s.tags.has(tg.nome)} onClick={() => { const n = new Set(s.tags); if (n.has(tg.nome)) n.delete(tg.nome); else n.add(tg.nome); atualizarSel(p.id, { tags: n }) }}>
                        ＋ {tg.nome}
                      </button>
                    ))}
                  </div>
                )}
                {p.campos.titulo && (
                  <label className="lk-check lk-ia-texto">
                    <input type="checkbox" checked={s.title} onChange={(e) => atualizarSel(p.id, { title: e.target.checked })} />
                    {t('links.campo.titulo')}:
                    <input value={s.valores.title} onChange={(e) => atualizarSel(p.id, { valores: { ...s.valores, title: e.target.value }, title: true })} />
                  </label>
                )}
                {p.campos.descricao && (
                  <label className="lk-check lk-ia-texto">
                    <input type="checkbox" checked={s.description} onChange={(e) => atualizarSel(p.id, { description: e.target.checked })} />
                    {t('links.campo.descricao')}:
                    <input value={s.valores.description} onChange={(e) => atualizarSel(p.id, { valores: { ...s.valores, description: e.target.value }, description: true })} />
                  </label>
                )}
              </div>
              {erros.get(p.id) && <p className="lk-erro">{erros.get(p.id)}</p>}
              <div className="lk-linha-campo">
                <button type="button" className="btn btn-primary btn-sm" disabled={ocupado} onClick={() => void aprovar([p.id])}>
                  {t('links.ia.aprovar')}
                </button>
                <button type="button" className="btn btn-secondary btn-sm" disabled={ocupado} onClick={() => void rejeitar([p.id])}>
                  {t('links.ia.rejeitar')}
                </button>
              </div>
            </li>
          )
        })}
      </ul>
      {pendentes.length > 1 && (
        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" disabled={!marcadas.size || ocupado} onClick={() => void rejeitar([...marcadas])}>
            {t('links.ia.rejeitarMarcadas', { count: marcadas.size })}
          </button>
          <button type="button" className="btn btn-primary" disabled={!marcadas.size || ocupado} onClick={() => void aprovar([...marcadas])}>
            {t('links.ia.aprovarMarcadas', { count: marcadas.size })}
          </button>
        </div>
      )}
    </Modal>
  )
}
