import React, { useEffect, useMemo, useState } from 'react'
import { STATUS_EXTERNO, STATUS_PESSOAL, elegivelAoRadar, passosDoTipo, type ObraResumo, type DetalheObra, type Progresso, type StatusExterno, type StatusPessoal } from '../../../../shared/entretenimento'
import { capaDaFranquia, porTipo } from '../../../../shared/entretenimentoBiblioteca'
import { openExternal } from '../../../api/createApi'
import { fmtDateTime, t, type MessageKey } from '../../../i18n'
import { resumoDaObra, rotuloExterno, rotuloStatus, rotuloTipo, rotuloTipos, textoData, textoEvento, textoLancamento } from '../lib/rotulos'
import { useEntStore } from '../store/entStore'
import { Ciclos } from './Ciclos'
import { BotaoVerificar } from './Radar'
import { CamposProgresso, FormObra } from './FormObra'
import { BotaoPasso, textoDoToast } from './Itens'
import { AtualizarLivro } from './Livros'
import { BotaoFavorito, CapaEditavel, Confirmar, Estrelas, Gaveta, Modal } from './ui'

interface Nav {
  onClose: () => void
  voltar?: () => void
  abrirObra: (id: number) => void
  abrirFranquia: (id: number) => void
}

/** Último fato externo confirmado (lançado/anunciado) e quando foi verificado; antigo = aviso, nunca consulta sozinho. */
function InfoExterna({ obra: o }: { obra: ObraResumo }): React.ReactElement {
  const velho = !o.radarVerificadoEm || Date.now() - Date.parse(o.radarVerificadoEm) > 30 * 86_400_000
  return (
    <div className="ent-externo">
      <span>{o.ultimoLancado ? t('ent.radar.ultimoLancado', { lancamento: textoLancamento(o.ultimoLancado) }) : t('ent.radar.semInfo')}</span>
      {o.proximoAnunciado && <span>{t('ent.radar.proximo', { lancamento: textoLancamento(o.proximoAnunciado), data: textoData(o.proximoAnunciado.data, o.proximoAnunciado.precisao) })}</span>}
      <small className={velho ? 'velho' : ''}>
        {o.radarVerificadoEm ? t('ent.radar.verificadoEm', { data: fmtDateTime(o.radarVerificadoEm, { day: 'numeric', month: 'short', year: 'numeric' }) }) : t('ent.radar.nuncaVerificada')}
        {o.radarVerificadoEm && velho && ` · ${t('ent.radar.desatualizada')}`}
      </small>
    </div>
  )
}

/** Texto salvo ao sair do campo (sem botão "salvar" para coisas frequentes). */
function CampoAoSair({ valor, onSalvar, multilinha, placeholder, tipo }: { valor: string; onSalvar: (v: string) => Promise<unknown>; multilinha?: boolean; placeholder?: string; tipo?: string }): React.ReactElement {
  const [v, setV] = useState(valor)
  const [erro, setErro] = useState<string | null>(null)
  useEffect(() => setV(valor), [valor])
  const salvar = async (): Promise<void> => {
    if (v === valor) return
    try {
      await onSalvar(v)
      setErro(null)
    } catch (e) {
      setErro(e instanceof Error ? e.message : t('ent.erro.generico'))
    }
  }
  return (
    <>
      {multilinha ? (
        <textarea className="ent-campo" rows={4} value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onBlur={() => void salvar()} />
      ) : (
        <input className="ent-campo" type={tipo} value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onBlur={() => void salvar()} onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()} />
      )}
      {erro && <p className="ent-erro">{erro}</p>}
    </>
  )
}

/** `editarProgresso`: abre já com o "Definir progresso" aberto (o "Retomar" da Visão geral). */
export function DetalheDaObra({ id, editarProgresso, ...nav }: Nav & { id: number; editarProgresso?: boolean }): React.ReactElement {
  const obra = useEntStore((s) => s.obras.find((o) => o.id === id))
  const franquias = useEntStore((s) => s.franquias)
  const atualizar = useEntStore((s) => s.atualizar)
  const definirProgresso = useEntStore((s) => s.definirProgresso)
  const excluir = useEntStore((s) => s.excluir)
  const [det, setDet] = useState<DetalheObra | null>(null)
  const [editarProg, setEditarProg] = useState(!!editarProgresso)
  const [prog, setProg] = useState<Partial<Progresso>>(() => obra?.ciclo?.progresso ?? {})
  const [correcao, setCorrecao] = useState(false)
  const [editar, setEditar] = useState(false)
  const [confirma, setConfirma] = useState<'excluir' | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  // detalhes (ciclos/histórico) acompanham cada mudança da obra na store
  useEffect(() => {
    let vivo = true
    window.api.ent
      .obter(id)
      .then((d) => vivo && setDet(d))
      .catch(() => undefined)
    return () => {
      vivo = false
    }
  }, [id, obra?.atualizadoEm, obra?.ciclo?.id, obra?.ciclo?.progresso, obra?.status])

  if (!obra) return <Gaveta onClose={nav.onClose} voltar={nav.voltar}>{null}</Gaveta>
  const tenta = (p: Promise<unknown>): void => void p.then(() => setErro(null)).catch((e) => setErro(e instanceof Error ? e.message : t('ent.erro.generico')))
  const passos = passosDoTipo(obra.tipo)
  const livro = obra.tipo === 'livro'

  return (
    <Gaveta onClose={nav.onClose} voltar={nav.voltar}>
      <header className="ent-det-cab">
        {/* livros não têm capa nesta versão */}
        {!livro && <CapaEditavel alvo="obra" id={obra.id} nome={obra.capa} titulo={obra.titulo} tipo={obra.tipo} />}
        <div className="ent-det-titulo">
          <div className="ent-card-topo">
            <h2>{obra.titulo}</h2>
            <BotaoFavorito ativo={obra.favorito} onClick={() => tenta(atualizar(obra.id, { favorito: !obra.favorito }))} />
          </div>
          <div className="ent-card-meta">
            {rotuloTipo(obra.tipo)}
            {livro && obra.autor && <> · {obra.autor}</>}
            {obra.ano && <> · {obra.ano}</>}
            {obra.franquiaId != null && (
              <>
                {' · '}
                <button type="button" className="ent-link" onClick={() => nav.abrirFranquia(obra.franquiaId!)}>
                  {obra.franquiaTitulo}
                </button>
              </>
            )}
          </div>
          {obra.titulosAlternativos.length > 0 && <div className="ent-alt">{obra.titulosAlternativos.join(' · ')}</div>}
          <Estrelas valor={obra.nota} onChange={(n) => tenta(atualizar(obra.id, { nota: n }))} />
        </div>
      </header>

      <section className="ent-sec">
        <div className="ent-prog-grande">
          <span>{resumoDaObra(obra.tipo, obra.status, obra.ciclo)}</span>
          {obra.emDia === 'em_dia' && obra.tipo !== 'filme' && <small className="ok">{t('ent.prog.emDia')}</small>}
        </div>
        <div className="ent-passos">
          {livro ? <AtualizarLivro obra={obra} /> : obra.status !== 'abandonado' && obra.status !== 'concluido' && passos.map((p) => <BotaoPasso key={p} obra={obra} passo={p} />)}
          <button
            type="button"
            className="ent-passo secundario"
            onClick={() => {
              setProg(obra.ciclo?.progresso ?? {})
              setCorrecao(false)
              setEditarProg((v) => !v)
            }}
            aria-expanded={editarProg}
          >
            {t('ent.det.editarProgresso')}
          </button>
        </div>
        {editarProg && (
          <form
            className="ent-editar-prog"
            onSubmit={(e) => {
              e.preventDefault()
              tenta(definirProgresso(obra.id, prog, correcao, textoDoToast).then(() => setEditarProg(false)))
            }}
          >
            <CamposProgresso tipo={obra.tipo} valor={prog} onChange={setProg} />
            <label className="ent-check">
              <input type="checkbox" checked={correcao} onChange={(e) => setCorrecao(e.target.checked)} />
              {t('ent.det.correcao')}
            </label>
            <div className="modal-actions">
              <button type="button" className="btn btn-sm btn-secondary" onClick={() => setEditarProg(false)}>
                {t('ent.acao.cancelar')}
              </button>
              <button type="submit" className="btn btn-sm btn-primary">
                {t('ent.det.salvarProgresso')}
              </button>
            </div>
          </form>
        )}
        {erro && <p className="ent-erro">{erro}</p>}
      </section>

      {elegivelAoRadar(obra) && (
        <section className="ent-sec">
          <h4>
            {t('ent.radar.externo')}
            <BotaoVerificar compacto escopo={{ tipo: 'obra', id: obra.id }} rotulo={t('ent.radar.verificarObra')} />
          </h4>
          <InfoExterna obra={obra} />
        </section>
      )}

      <section className="ent-sec ent-grade">
        <label>
          {t('ent.det.status')}
          <select value={obra.status} onChange={(e) => tenta(atualizar(obra.id, { status: e.target.value as StatusPessoal }))}>
            {STATUS_PESSOAL.map((s) => (
              <option key={s} value={s}>
                {rotuloStatus(obra.tipo, s)}
              </option>
            ))}
          </select>
        </label>
        {!livro && (
        <label>
          {t('ent.det.statusExterno')}
          <select value={obra.statusExterno} onChange={(e) => tenta(atualizar(obra.id, { statusExterno: e.target.value as StatusExterno }))}>
            {STATUS_EXTERNO.map((s) => (
              <option key={s} value={s}>
                {rotuloExterno(s)}
              </option>
            ))}
          </select>
        </label>
        )}
        {!livro && (
        <label>
          {t('ent.det.franquia')}
          <select value={obra.franquiaId ?? ''} onChange={(e) => tenta(atualizar(obra.id, { franquiaId: e.target.value === '' ? null : Number(e.target.value) }))}>
            <option value="">{t('ent.form.semFranquia')}</option>
            {[...franquias]
              .sort((a, b) => a.titulo.localeCompare(b.titulo))
              .map((f) => (
                <option key={f.id} value={f.id}>
                  {f.titulo}
                </option>
              ))}
          </select>
        </label>
        )}
        <label>
          {t('ent.form.prioridade')}
          <select value={obra.prioridade} onChange={(e) => tenta(atualizar(obra.id, { prioridade: Number(e.target.value) }))}>
            {[0, 1, 2].map((p) => (
              <option key={p} value={p}>
                {t(`ent.form.prioridade.${p}` as MessageKey)}
              </option>
            ))}
          </select>
        </label>
        {obra.tipo !== 'livro' && (
          <label className="ent-check largo" title={t('ent.form.monitorarDica')}>
            <input type="checkbox" checked={obra.monitorar} onChange={(e) => tenta(atualizar(obra.id, { monitorar: e.target.checked }))} />
            {t('ent.det.monitorar')}
          </label>
        )}
      </section>

      <section className="ent-sec">
        <h4>{t('ent.det.link')}</h4>
        <div className="ent-link-linha">
          <CampoAoSair tipo="url" valor={obra.linkContinuar ?? ''} placeholder={t('ent.det.linkVazio')} onSalvar={(v) => atualizar(obra.id, { linkContinuar: v.trim() || null })} />
          {obra.linkContinuar && (
            <button type="button" className="btn btn-sm btn-primary" onClick={() => openExternal(obra.linkContinuar!)}>
              {t('ent.acao.abrir')} ↗
            </button>
          )}
        </div>
      </section>

      <section className="ent-sec">
        <h4>{t('ent.det.notas')}</h4>
        <CampoAoSair multilinha valor={obra.notas ?? ''} placeholder={t('ent.det.notasVazio')} onSalvar={(v) => atualizar(obra.id, { notas: v.trim() || null })} />
      </section>

      <Ciclos obra={obra} det={det} />

      <section className="ent-sec">
        <h4>{t('ent.det.historico')}</h4>
        {det?.eventos.length ? (
          <ul className="ent-eventos">
            {det.eventos.slice(0, 40).map((e) => (
              <li key={e.id} className={`k-${e.tipo}`}>
                <span>
                  {textoEvento(obra.tipo, e)}
                  {obra.ciclos > 1 && e.cicloId != null && <small className="ent-tag-ciclo">{t('ent.det.ciclo', { n: det.ciclos.find((c) => c.id === e.cicloId)?.numero ?? '?' })}</small>}
                </span>
                <time>{fmtDateTime(e.em, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</time>
              </li>
            ))}
          </ul>
        ) : (
          <p className="ent-vazio-p">{t('ent.det.semHistorico')}</p>
        )}
      </section>

      <footer className="ent-det-rodape">
        <button type="button" className="btn btn-sm btn-secondary" onClick={() => setEditar(true)}>
          {t('ent.acao.editar')}
        </button>
        <button type="button" className="btn btn-sm btn-danger" onClick={() => setConfirma('excluir')}>
          {t('ent.det.excluirObra')}
        </button>
      </footer>

      {editar && <FormObra obra={obra} onClose={() => setEditar(false)} />}
      {confirma === 'excluir' && (
        <Confirmar
          acao={t('ent.det.excluirObra')}
          texto={t('ent.det.excluirObraConfirma', { titulo: obra.titulo })}
          onClose={() => setConfirma(null)}
          onConfirm={async () => {
            await excluir(obra.id)
            nav.voltar ? nav.voltar() : nav.onClose()
          }}
        />
      )}
    </Gaveta>
  )
}

function FormFranquia({ id, onClose }: { id: number; onClose: () => void }): React.ReactElement {
  const f = useEntStore((s) => s.franquias.find((x) => x.id === id))!
  const atualizar = useEntStore((s) => s.atualizarFranquia)
  const [titulo, setTitulo] = useState(f.titulo)
  const [alt, setAlt] = useState(f.titulosAlternativos.join('\n'))
  const [notas, setNotas] = useState(f.notas ?? '')
  const [erro, setErro] = useState<string | null>(null)
  return (
    <Modal titulo={t('ent.det.editarFranquia')} onClose={onClose}>
      <form
        className="ent-form"
        onSubmit={async (e) => {
          e.preventDefault()
          try {
            await atualizar(id, { titulo, titulosAlternativos: alt.split('\n').map((s) => s.trim()).filter(Boolean), notas: notas.trim() || null })
            onClose()
          } catch (err) {
            setErro(err instanceof Error ? err.message : t('ent.erro.generico'))
          }
        }}
      >
        <label className="largo">
          {t('ent.det.nomeFranquia')}
          <input autoFocus value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={200} />
        </label>
        <label className="largo">
          {t('ent.form.alternativos')}
          <textarea rows={2} value={alt} onChange={(e) => setAlt(e.target.value)} placeholder={t('ent.form.alternativosDica')} />
        </label>
        <label className="largo">
          {t('ent.form.notas')}
          <textarea rows={3} value={notas} onChange={(e) => setNotas(e.target.value)} />
        </label>
        {erro && <p className="ent-erro largo">{erro}</p>}
        <div className="modal-actions largo">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {t('ent.acao.cancelar')}
          </button>
          <button type="submit" className="btn btn-primary">
            {t('ent.acao.salvar')}
          </button>
        </div>
      </form>
    </Modal>
  )
}

export function DetalheDaFranquia({ id, ...nav }: Nav & { id: number }): React.ReactElement {
  const f = useEntStore((s) => s.franquias.find((x) => x.id === id))
  const todas = useEntStore((s) => s.obras)
  const atualizarFranquia = useEntStore((s) => s.atualizarFranquia)
  const excluirFranquia = useEntStore((s) => s.excluirFranquia)
  const atualizar = useEntStore((s) => s.atualizar)
  const obras = useMemo(() => todas.filter((o) => o.franquiaId === id).sort((a, b) => a.titulo.localeCompare(b.titulo)), [todas, id])
  const outras = useMemo(() => todas.filter((o) => o.franquiaId !== id && o.tipo !== 'livro').sort((a, b) => a.titulo.localeCompare(b.titulo)), [todas, id])
  const [nova, setNova] = useState(false)
  const [editar, setEditar] = useState(false)
  const [excluir, setExcluir] = useState(false)
  const [vincular, setVincular] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  if (!f) return <Gaveta onClose={nav.onClose}>{null}</Gaveta>
  const tenta = (p: Promise<unknown>): void => void p.then(() => setErro(null)).catch((e) => setErro(e instanceof Error ? e.message : t('ent.erro.generico')))
  const capa = capaDaFranquia(f, obras)

  return (
    <Gaveta onClose={nav.onClose} voltar={nav.voltar}>
      <header className="ent-det-cab">
        <CapaEditavel alvo="franquia" id={f.id} nome={f.capa ?? null} herdada={capa} titulo={f.titulo} />
        <div className="ent-det-titulo">
          <div className="ent-card-topo">
            <h2>{f.titulo}</h2>
            <BotaoFavorito ativo={f.favorito} onClick={() => tenta(atualizarFranquia(f.id, { favorito: !f.favorito }))} />
          </div>
          <div className="ent-card-meta">{porTipo(obras).map((g) => `${g.obras.length} ${(g.obras.length > 1 ? rotuloTipos(g.tipo) : rotuloTipo(g.tipo)).toLowerCase()}`).join(' · ') || t('ent.bib.franquiaVazia')}</div>
          {f.titulosAlternativos.length > 0 && <div className="ent-alt">{f.titulosAlternativos.join(' · ')}</div>}
          {!f.capa && capa && <div className="ent-alt">{t('ent.capa.daFranquia')}: {obras.find((o) => o.capa === capa)?.titulo}</div>}
        </div>
      </header>
      {f.notas && <p className="ent-notas-franquia">{f.notas}</p>}

      <section className="ent-sec">
        <h4>
          {t('ent.det.obrasDaFranquia')}
          <button type="button" className="btn btn-sm btn-primary" onClick={() => setNova(true)}>
            {t('ent.det.adicionarNaFranquia')}
          </button>
        </h4>
        <ul className="ent-obras-franquia">
          {obras.map((o) => (
            <li key={o.id} onClick={() => nav.abrirObra(o.id)}>
              <span className="tipo">{rotuloTipo(o.tipo)}</span>
              <span className="t">{o.titulo}</span>
              <span className="p">{resumoDaObra(o.tipo, o.status, o.ciclo)}</span>
              <span className="a">
                <BotaoPasso obra={o} compacto />
                <button type="button" className="ent-x" title={t('ent.det.desvincular')} onClick={(e) => (e.stopPropagation(), tenta(atualizar(o.id, { franquiaId: null })))}>
                  ✕
                </button>
              </span>
            </li>
          ))}
        </ul>
        <select
          className="ent-vincular"
          value={vincular}
          onChange={(e) => {
            const v = Number(e.target.value)
            setVincular('')
            if (v) tenta(atualizar(v, { franquiaId: f.id }))
          }}
        >
          <option value="">{outras.length ? t('ent.det.vincular') : t('ent.det.vincularNada')}</option>
          {outras.map((o) => (
            <option key={o.id} value={o.id}>
              {o.titulo} ({rotuloTipo(o.tipo)}){o.franquiaTitulo ? ` · ${t('ent.det.noutraFranquia', { franquia: o.franquiaTitulo })}` : ''}
            </option>
          ))}
        </select>
        {erro && <p className="ent-erro">{erro}</p>}
      </section>

      <footer className="ent-det-rodape">
        <BotaoVerificar compacto escopo={{ tipo: 'franquia', id: f.id }} rotulo={t('ent.radar.verificarFranquia')} />
        <button type="button" className="btn btn-sm btn-secondary" onClick={() => setEditar(true)}>
          {t('ent.det.editarFranquia')}
        </button>
        <button type="button" className="btn btn-sm btn-danger" onClick={() => setExcluir(true)}>
          {t('ent.det.excluirFranquia')}
        </button>
      </footer>

      {nova && <FormObra franquiaId={f.id} onClose={() => setNova(false)} />}
      {editar && <FormFranquia id={f.id} onClose={() => setEditar(false)} />}
      {excluir && (
        <Confirmar
          acao={t('ent.det.excluirFranquia')}
          texto={t('ent.det.excluirFranquiaConfirma', { titulo: f.titulo, count: obras.length })}
          onClose={() => setExcluir(false)}
          onConfirm={async () => {
            await excluirFranquia(f.id)
            nav.onClose()
          }}
        />
      )}
    </Gaveta>
  )
}

