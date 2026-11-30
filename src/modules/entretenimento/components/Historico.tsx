import React, { useEffect, useMemo, useRef, useState } from 'react'
import { TIPOS_OBRA, type EventoHistorico, type FiltroHistorico, type TipoObra } from '../../../../shared/entretenimento'
import { agruparHistorico, type Estatisticas, type ItemHistorico } from '../../../../shared/entretenimentoHistorico'
import { fmtDate, fmtDateTime, getLocale, t, type MessageKey } from '../../../i18n'
import { rotuloTipo, rotuloTipos, textoEvento } from '../lib/rotulos'
import { useEntStore } from '../store/entStore'

export const PERIODOS = ['7', '30', 'ano', 'tudo', 'outro'] as const
export type Periodo = (typeof PERIODOS)[number]

/** Meia-noite LOCAL de um dia "AAAA-MM-DD" como instante ISO (o servidor filtra em UTC). */
const meiaNoite = (dia: string): string => {
  const [y, m, d] = dia.split('-').map(Number)
  return new Date(y, m - 1, d).toISOString()
}
const hojeLocal = (): string => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const somarDias = (dia: string, n: number): string => {
  const [y, m, d] = dia.split('-').map(Number)
  const x = new Date(y, m - 1, d + n)
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
}

/** Período escolhido → limites em instantes (fim exclusivo), sempre no fuso de quem vê. */
export function limitesDoPeriodo(p: Periodo, de: string, ate: string): Pick<FiltroHistorico, 'de' | 'ate'> {
  const hoje = hojeLocal()
  const amanha = meiaNoite(somarDias(hoje, 1))
  if (p === '7') return { de: meiaNoite(somarDias(hoje, -6)), ate: amanha }
  if (p === '30') return { de: meiaNoite(somarDias(hoje, -29)), ate: amanha }
  if (p === 'ano') return { de: meiaNoite(`${hoje.slice(0, 4)}-01-01`), ate: amanha }
  if (p === 'outro') return { de: de ? meiaNoite(de) : null, ate: ate ? meiaNoite(somarDias(ate, 1)) : null }
  return { de: null, ate: null }
}

export interface FiltroTela {
  periodo: Periodo
  de: string
  ate: string
  tipo: TipoObra | ''
  franquiaId: number | null
  obraId: number | null
  todas: boolean
}
export const FILTRO_TELA: FiltroTela = { periodo: '30', de: '', ate: '', tipo: '', franquiaId: null, obraId: null, todas: false }

export function filtroDaTela(f: FiltroTela): FiltroHistorico {
  return { ...limitesDoPeriodo(f.periodo, f.de, f.ate), tipoObra: f.tipo || null, franquiaId: f.franquiaId, obraId: f.obraId, incluirAjustes: f.todas }
}

function rotuloDia(dia: string): string {
  const hoje = hojeLocal()
  if (dia === hoje) return t('ent.hist.hoje')
  if (dia === somarDias(hoje, -1)) return t('ent.hist.ontem')
  const [y, m, d] = dia.split('-').map(Number)
  const data = new Date(y, m - 1, d)
  return fmtDate(data, { weekday: 'long', day: 'numeric', month: 'long', ...(String(y) !== hoje.slice(0, 4) ? { year: 'numeric' } : {}) })
}
const hora = (iso: string): string => fmtDateTime(iso, { hour: '2-digit', minute: '2-digit' })

/** Filtros do Histórico (compartilhados com as estatísticas, que usam o mesmo período). */
export function FiltrosHistorico({ f, setF }: { f: FiltroTela; setF: (f: FiltroTela) => void }): React.ReactElement {
  const obras = useEntStore((s) => s.obras)
  const franquias = useEntStore((s) => s.franquias)
  const lista = useMemo(() => [...obras].filter((o) => !f.tipo || o.tipo === f.tipo).sort((a, b) => a.titulo.localeCompare(b.titulo)), [obras, f.tipo])
  return (
    <div className="ent-filtros ent-hist-filtros">
      <select value={f.periodo} onChange={(e) => setF({ ...f, periodo: e.target.value as Periodo })} aria-label={t('ent.hist.periodo')}>
        {PERIODOS.map((p) => (
          <option key={p} value={p}>
            {t(`ent.hist.periodo.${p}` as MessageKey)}
          </option>
        ))}
      </select>
      {f.periodo === 'outro' && (
        <>
          <input type="date" value={f.de} max={f.ate || undefined} onChange={(e) => setF({ ...f, de: e.target.value })} aria-label={t('ent.hist.de')} />
          <input type="date" value={f.ate} min={f.de || undefined} onChange={(e) => setF({ ...f, ate: e.target.value })} aria-label={t('ent.hist.ate')} />
        </>
      )}
      <select value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value as TipoObra | '', obraId: null })} aria-label={t('ent.form.tipo')}>
        <option value="">{t('ent.hist.todosTipos')}</option>
        {TIPOS_OBRA.map((x) => (
          <option key={x} value={x}>
            {rotuloTipos(x)}
          </option>
        ))}
      </select>
      {franquias.length > 0 && (
        <select value={f.franquiaId ?? ''} onChange={(e) => setF({ ...f, franquiaId: e.target.value ? Number(e.target.value) : null })} aria-label={t('ent.form.franquia')}>
          <option value="">{t('ent.hist.todasFranquias')}</option>
          {[...franquias]
            .sort((a, b) => a.titulo.localeCompare(b.titulo))
            .map((x) => (
              <option key={x.id} value={x.id}>
                {x.titulo}
              </option>
            ))}
        </select>
      )}
      <select value={f.obraId ?? ''} onChange={(e) => setF({ ...f, obraId: e.target.value ? Number(e.target.value) : null })} aria-label={t('ent.col.obra')}>
        <option value="">{t('ent.hist.todasObras')}</option>
        {lista.map((o) => (
          <option key={o.id} value={o.id}>
            {o.titulo} ({rotuloTipo(o.tipo)})
          </option>
        ))}
      </select>
      <div className="ent-seg" role="radiogroup" aria-label={t('ent.hist.modo')}>
        <button type="button" role="radio" aria-checked={!f.todas} className={!f.todas ? 'on' : ''} onClick={() => setF({ ...f, todas: false })}>
          {t('ent.hist.soConsumo')}
        </button>
        <button type="button" role="radio" aria-checked={f.todas} className={f.todas ? 'on' : ''} onClick={() => setF({ ...f, todas: true })}>
          {t('ent.hist.todas')}
        </button>
      </div>
    </div>
  )
}

function TextoEvento({ e }: { e: EventoHistorico }): React.ReactElement {
  return (
    <>
      {textoEvento(e.obraTipo, e)}
      {e.cicloNumero != null && e.cicloNumero > 1 && <small className="ent-tag-ciclo">{t('ent.det.ciclo', { n: e.cicloNumero })}</small>}
      {e.cadastro && <small className="ent-tag-ciclo">{t('ent.hist.cadastro')}</small>}
    </>
  )
}

function Item({ item, onAbrirObra }: { item: ItemHistorico; onAbrirObra: (id: number) => void }): React.ReactElement {
  const [aberto, setAberto] = useState(false)
  const e = item.tipo === 'evento' ? item.evento : item.eventos[0]
  const ajuste = item.tipo === 'evento' && (e.tipo === 'correcao' || e.tipo === 'status' || e.cadastro)
  return (
    <li className={`ent-hist-item k-${e.tipo} ${ajuste ? 'ajuste' : ''}`}>
      <time>{item.tipo === 'grupo' && hora(item.eventos[item.eventos.length - 1].em) !== hora(e.em) ? `${hora(item.eventos[item.eventos.length - 1].em)}–${hora(e.em)}` : hora(e.em)}</time>
      <div className="ent-hist-corpo">
        <button type="button" className="ent-hist-obra" onClick={() => onAbrirObra(e.obraId)}>
          {e.obraTitulo}
          <small>{rotuloTipo(e.obraTipo)}</small>
        </button>
        <span className="ent-hist-texto">
          {item.tipo === 'evento' ? (
            <TextoEvento e={e} />
          ) : (
            <>
              {textoEvento(e.obraTipo, { ...e, antes: item.antes, depois: item.depois })}{' '}
              <button type="button" className="ent-hist-n" onClick={() => setAberto((a) => !a)} aria-expanded={aberto}>
                {t('ent.hist.atualizacoes', { count: item.eventos.length })}
              </button>
            </>
          )}
        </span>
        {item.tipo === 'grupo' && aberto && (
          <ul className="ent-hist-sub">
            {item.eventos.map((x) => (
              <li key={x.id}>
                <time>{hora(x.em)}</time>
                <span>
                  <TextoEvento e={x} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  )
}

/** Linha do tempo (carregamento incremental). O filtro vem de fora para as estatísticas usarem o mesmo. */
export function LinhaDoTempo({ filtro, onAbrirObra }: { filtro: FiltroHistorico; onAbrirObra: (id: number) => void }): React.ReactElement {
  const obras = useEntStore((s) => s.obras)
  const [eventos, setEventos] = useState<EventoHistorico[]>([])
  const [proximo, setProximo] = useState<FiltroHistorico['cursor']>(null)
  const [estado, setEstado] = useState<'carregando' | 'pronto' | 'erro'>('carregando')
  const chave = JSON.stringify(filtro)
  const pedido = useRef(0)

  // primeira página: quando o filtro muda ou algo muda nas obras (+1 aqui ou em outro dispositivo)
  useEffect(() => {
    const n = ++pedido.current
    const id = setTimeout(
      () =>
        void window.api.ent
          .paginaHistorico({ ...filtro, limite: 80 })
          .then((p) => {
            if (n !== pedido.current) return
            setEventos(p.eventos)
            setProximo(p.proximo)
            setEstado('pronto')
          })
          .catch(() => n === pedido.current && setEstado('erro')),
      120
    )
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave, obras])

  const mais = async (): Promise<void> => {
    if (!proximo) return
    const n = pedido.current
    const p = await window.api.ent.paginaHistorico({ ...filtro, cursor: proximo, limite: 80 })
    if (n !== pedido.current) return
    setEventos((x) => [...x, ...p.eventos])
    setProximo(p.proximo)
  }

  const dias = useMemo(() => agruparHistorico(eventos), [eventos])
  if (estado === 'carregando' && !eventos.length) return <div className="ent-estado">{t('ent.bib.carregando')}</div>
  if (estado === 'erro') return <div className="ent-estado">{t('ent.erro.generico')}</div>
  if (!eventos.length) return <p className="ent-sem-resultado">{filtro.incluirAjustes ? t('ent.hist.vazioTodas') : t('ent.hist.vazio')}</p>
  return (
    <div className="ent-hist">
      {dias.map((d) => (
        <section key={d.dia} className="ent-hist-dia">
          <h3>{rotuloDia(d.dia)}</h3>
          <ul>
            {d.itens.map((i) => (
              <Item key={i.chave} item={i} onAbrirObra={onAbrirObra} />
            ))}
          </ul>
        </section>
      ))}
      {proximo && (
        <button type="button" className="btn btn-secondary ent-hist-mais" onClick={() => void mais()}>
          {t('ent.hist.mais')}
        </button>
      )}
    </div>
  )
}

const METRICAS: (keyof Estatisticas)[] = ['episodios', 'capitulos', 'capitulosExtras', 'filmes', 'paginas', 'temporadas', 'obrasConcluidas', 'livrosConcluidos']

/** Números do período (só os que aconteceram), derivados dos eventos de consumo. */
function Numeros({ filtro }: { filtro: FiltroHistorico }): React.ReactElement | null {
  const obras = useEntStore((s) => s.obras)
  const [e, setE] = useState<Estatisticas | null>(null)
  const chave = JSON.stringify(filtro)
  useEffect(() => {
    let vivo = true
    const id = setTimeout(() => void window.api.ent.estatisticas(filtro).then((x) => vivo && setE(x)).catch(() => undefined), 120)
    return () => {
      vivo = false
      clearTimeout(id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave, obras])
  const visiveis = e ? METRICAS.filter((k) => e[k] > 0) : []
  if (!e || !visiveis.length) return null
  return (
    <div className="ent-numeros" title={t('ent.est.dica')}>
      {visiveis.map((k) => (
        <div key={k} className="ent-numero">
          <b>{e[k].toLocaleString(getLocale())}</b>
          <span>{t(`ent.est.${k}` as MessageKey, { count: e[k] })}</span>
        </div>
      ))}
    </div>
  )
}

/** Aba Histórico: filtros, números do período e linha do tempo. */
export function Historico({ onAbrirObra }: { onAbrirObra: (id: number) => void }): React.ReactElement {
  const [f, setF] = useState<FiltroTela>(FILTRO_TELA)
  const filtro = useMemo(() => filtroDaTela(f), [f])
  return (
    <div className="ent-bib">
      <FiltrosHistorico f={f} setF={setF} />
      <Numeros filtro={filtro} />
      <LinhaDoTempo filtro={filtro} onAbrirObra={onAbrirObra} />
    </div>
  )
}
