import React, { useState } from 'react'
import { hojeLocal, somarDias, type RegraRecorrencia } from '../../../../shared/links/recorrencia'
import { LIMIARES_RADAR, type DestinoConsumo, type GrupoRadar, type ItemParaHoje, type LimiaresRadar, type LinkV2, type RegraRadar } from '../../../../shared/links/tipos'
import { fmtDate, t, weekdayNames } from '../../../i18n'
import { useLinksStore } from '../store/linksStore'
import type { AcoesLista } from './ListaLinks'
import { ItemMenu, Popover } from './Popover'
import { Avatar, Modal, mensagemDe } from './ui'

/**
 * L4 — "Para abrir hoje", fila prioritária, radar e conclusão de consumo. Só ações explícitas; nada de IA,
 * notificação ou tarefa automática. "Hoje" é sempre o dia do aparelho.
 */

export const dataCurta = (d: string): string => fmtDate(`${d}T12:00:00`, { day: 'numeric', month: 'short' })

export function rotuloRegra(r: RegraRecorrencia): string {
  switch (r.tipo) {
    case 'diaria':
      return t('links.rec.diaria')
    case 'semanal': {
      const nomes = weekdayNames('short')
      return r.dias.length === 1 ? t('links.rec.semanalEm', { dia: nomes[r.dias[0]] }) : r.dias.map((d) => nomes[d]).join(', ')
    }
    case 'mensal':
      return r.dia === 'ultimo' ? t('links.rec.mensalUltimo') : t('links.rec.mensalDia', { dia: r.dia })
    case 'intervalo':
      return t('links.rec.intervaloN', { count: r.dias })
  }
}

type TipoUi = 'nenhuma' | 'diaria' | 'semanal' | 'dias' | 'mensal' | 'intervalo'

/** Campos de recorrência do editor (só para Primários). */
export function CamposRecorrencia({ valor, onChange }: { valor: RegraRecorrencia | null; onChange: (r: RegraRecorrencia | null) => void }): React.ReactElement {
  const hoje = hojeLocal()
  const tipo: TipoUi = !valor ? 'nenhuma' : valor.tipo === 'semanal' ? (valor.dias.length === 1 ? 'semanal' : 'dias') : valor.tipo
  const diaHoje = new Date().getDay()
  function trocar(novo: TipoUi): void {
    const inicio = hoje
    if (novo === 'nenhuma') onChange(null)
    else if (novo === 'diaria') onChange({ tipo: 'diaria', inicio })
    else if (novo === 'semanal') onChange({ tipo: 'semanal', dias: [diaHoje], inicio })
    else if (novo === 'dias') onChange({ tipo: 'semanal', dias: [1, 2, 3, 4, 5], inicio })
    else if (novo === 'mensal') onChange({ tipo: 'mensal', dia: new Date().getDate(), inicio })
    else onChange({ tipo: 'intervalo', dias: 3, inicio })
  }
  const nomes = weekdayNames('short')
  return (
    <div className="editor-field lk-rec">
      <span>{t('links.rec.titulo')}</span>
      <div className="lk-linha-campo">
        <select value={tipo} onChange={(e) => trocar(e.target.value as TipoUi)} aria-label={t('links.rec.titulo')}>
          {(['nenhuma', 'diaria', 'semanal', 'dias', 'mensal', 'intervalo'] as const).map((x) => (
            <option key={x} value={x}>
              {t(`links.rec.tipo.${x}`)}
            </option>
          ))}
        </select>
        {valor?.tipo === 'semanal' && tipo === 'semanal' && (
          <select value={valor.dias[0]} onChange={(e) => onChange({ ...valor, dias: [Number(e.target.value)] })} aria-label={t('links.rec.diaDaSemana')}>
            {nomes.map((n, i) => (
              <option key={i} value={i}>
                {n}
              </option>
            ))}
          </select>
        )}
        {valor?.tipo === 'mensal' && (
          <select value={String(valor.dia)} onChange={(e) => onChange({ ...valor, dia: e.target.value === 'ultimo' ? 'ultimo' : Number(e.target.value) })} aria-label={t('links.rec.diaDoMes')}>
            {Array.from({ length: 31 }, (_, i) => (
              <option key={i + 1} value={i + 1}>
                {t('links.rec.dia', { dia: i + 1 })}
              </option>
            ))}
            <option value="ultimo">{t('links.rec.ultimoDia')}</option>
          </select>
        )}
        {valor?.tipo === 'intervalo' && (
          <label className="lk-check">
            {t('links.rec.aCada')}
            <input type="number" min={1} max={365} value={valor.dias} onChange={(e) => onChange({ ...valor, dias: Math.max(1, Math.min(365, Number(e.target.value) || 1)) })} className="lk-num" />
            {t('links.rec.dias')}
          </label>
        )}
      </div>
      {valor?.tipo === 'semanal' && tipo === 'dias' && (
        <div className="lk-seg lk-dias" role="group" aria-label={t('links.rec.tipo.dias')}>
          {nomes.map((n, i) => {
            const on = valor.dias.includes(i)
            return (
              <button
                key={i}
                type="button"
                aria-pressed={on}
                className={on ? 'on' : ''}
                onClick={() => {
                  const dias = on ? valor.dias.filter((d) => d !== i) : [...valor.dias, i].sort()
                  if (dias.length) onChange({ ...valor, dias })
                }}
              >
                {n}
              </button>
            )
          })}
        </div>
      )}
      {valor?.tipo === 'mensal' && typeof valor.dia === 'number' && valor.dia > 28 && <small className="lk-visao-desc">{t('links.rec.mesCurto')}</small>}
    </div>
  )
}

const tentar = (fn: () => Promise<unknown>, aviso: (m: string) => void): void => void fn().catch((e) => aviso(mensagemDe(e)))

/** "Para abrir hoje": pendentes com abrir / concluir / pular / adiar; abrir todos é explícito. */
export function ParaHoje({ itens, acoes, completo = false }: { itens: ItemParaHoje[]; acoes: AcoesLista; completo?: boolean }): React.ReactElement | null {
  const [verProximos, setVerProximos] = useState(false)
  const hoje = hojeLocal()
  const pendentes = itens.filter((i) => i.pendente)
  const outros = itens.filter((i) => !i.pendente)
  if (!itens.length && !completo) return null
  const linha = (i: ItemParaHoje): React.ReactElement => (
    <li key={i.link.id} className={i.pendente ? '' : 'lk-hoje-feito'}>
      <Avatar dominio={i.link.domain} titulo={i.link.title} />
      <button type="button" className="lk-titulo" onClick={() => acoes.abrir([i.link])} disabled={!i.link.abrir} title={i.link.urlExibicao}>
        {i.link.title}
      </button>
      <span className="lk-hoje-meta">
        {i.link.recurrence && rotuloRegra(i.link.recurrence)}
        {!i.pendente && ` · ${i.adiado ? t('links.rec.adiadoAte', { data: dataCurta(i.proxima) }) : i.atual === hoje && i.link.recurLastDoneOn === hoje ? t(`links.rec.resultado.${i.link.recurLastOutcome ?? 'done'}`) : t('links.rec.proxima', { data: dataCurta(i.proxima) })}`}
      </span>
      {i.pendente && (
        <span className="lk-hoje-acoes">
          <button type="button" className="btn btn-secondary btn-sm" title={t('links.rec.concluirDica')} onClick={() => tentar(() => window.api.links.recorrenciaResolver(i.link.id, 'concluir', hoje), acoes.aviso)}>
            ✓
          </button>
          <Popover rotulo={t('links.rec.mais')} conteudo="⋯" className="lk-mais-acoes">
            {(fechar) => (
              <>
                <ItemMenu onClick={() => (fechar(), tentar(() => window.api.links.recorrenciaResolver(i.link.id, 'pular', hoje), acoes.aviso))}>⏭ {t('links.rec.pular')}</ItemMenu>
                <ItemMenu onClick={() => (fechar(), tentar(() => window.api.links.recorrenciaAdiar(i.link.id, somarDias(hoje, 1), hoje), acoes.aviso))}>⏰ {t('links.rec.adiarAmanha')}</ItemMenu>
                <ItemMenu onClick={() => (fechar(), tentar(() => window.api.links.recorrenciaAdiar(i.link.id, somarDias(hoje, 7), hoje), acoes.aviso))}>⏰ {t('links.rec.adiarSemana')}</ItemMenu>
                <ItemMenu onClick={() => (fechar(), acoes.editar(i.link))}>✏️ {t('links.rec.alterar')}</ItemMenu>
              </>
            )}
          </Popover>
        </span>
      )}
      {!i.pendente && i.adiado && (
        <button type="button" className="lk-link" onClick={() => tentar(() => window.api.links.recorrenciaAdiar(i.link.id, null, hoje), acoes.aviso)}>
          {t('links.rec.desfazerAdiar')}
        </button>
      )}
    </li>
  )
  return (
    <section className="lk-bloco">
      <div className="lk-bloco-topo">
        <h3>
          {t('links.rec.paraHoje')} {pendentes.length > 0 && <span className="lk-nav-n destaque">{pendentes.length}</span>}
        </h3>
        {pendentes.length > 1 && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => acoes.abrir(pendentes.map((i) => i.link))}>
            {t('links.rec.abrirTodos', { count: pendentes.length })}
          </button>
        )}
      </div>
      {!pendentes.length && <p className="lk-bloco-vazio">{itens.length ? t('links.rec.tudoFeito') : t('links.rec.semRecorrentes')}</p>}
      <ul className="lk-hoje">{pendentes.map(linha)}</ul>
      {outros.length > 0 && (
        <button type="button" className="lk-link" onClick={() => setVerProximos(!verProximos)} aria-expanded={verProximos}>
          {verProximos ? t('links.rec.ocultarProximos') : t('links.rec.verProximos', { count: outros.length })}
        </button>
      )}
      {verProximos && <ul className="lk-hoje">{outros.map(linha)}</ul>}
    </section>
  )
}

/** Fila prioritária manual: reordenar com ↑/↓ (ou arrastar), abrir, concluir, remover. */
export function Fila({ links, acoes, limite }: { links: LinkV2[]; acoes: AcoesLista; limite?: number }): React.ReactElement {
  const [arrastando, setArrastando] = useState<number | null>(null)
  const visiveis = limite ? links.slice(0, limite) : links
  const mover = (de: number, para: number): void => {
    if (para < 0 || para >= links.length || de === para) return
    const ids = links.map((l) => l.id)
    const [x] = ids.splice(de, 1)
    ids.splice(para, 0, x)
    tentar(() => window.api.links.filaReordenar(ids), acoes.aviso)
  }
  return (
    <section className="lk-bloco">
      <div className="lk-bloco-topo">
        <h3>
          {t('links.fila.titulo')} {links.length > 0 && <span className="lk-nav-n">{links.length}</span>}
        </h3>
        {limite && links.length > limite && (
          <button type="button" className="lk-link" onClick={() => useLinksStore.getState().setVisao('fila')}>
            {t('links.geral.verTodos', { count: links.length })}
          </button>
        )}
      </div>
      {!links.length && <p className="lk-bloco-vazio">{t('links.fila.vazia')}</p>}
      <ol className="lk-fila">
        {visiveis.map((l, i) => (
          <li
            key={l.id}
            draggable={!limite}
            onDragStart={() => setArrastando(i)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => {
              if (arrastando !== null) mover(arrastando, i)
              setArrastando(null)
            }}
            className={arrastando === i ? 'arrastando' : ''}
          >
            <span className="lk-fila-n">{i + 1}</span>
            <Avatar dominio={l.domain} titulo={l.title} />
            <button type="button" className="lk-titulo" onClick={() => acoes.abrir([l])} disabled={!l.abrir} title={l.urlExibicao}>
              {l.title}
            </button>
            {l.consumeIntent && <span className="lk-chip lk-intencao">{t(`links.consumo.intencao.${l.consumeIntent}`)}</span>}
            {l.consumeState === 'in_progress' && <span className="lk-estado-consumo">▶</span>}
            <span className="lk-hoje-acoes">
              {!limite && (
                <>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => mover(i, i - 1)} disabled={i === 0} aria-label={t('links.fila.subir')}>
                    ↑
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => mover(i, i + 1)} disabled={i === links.length - 1} aria-label={t('links.fila.descer')}>
                    ↓
                  </button>
                </>
              )}
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => acoes.editar(l)} aria-label={t('links.acao.editar')} title={t('links.acao.editar')}>
                ✏️
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => acoes.concluir(l)} title={t('links.consumo.concluir')}>
                ✓
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => tentar(() => window.api.links.filaRemover([l.id]), acoes.aviso)} aria-label={t('links.fila.remover')} title={t('links.fila.remover')}>
                ✕
              </button>
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}

/** Radar: regras determinísticas, adiar por item e ações diretas. Biblioteca nunca aparece. */
export function Radar({ grupos, acoes, porRegra, completo = false }: { grupos: GrupoRadar[]; acoes: AcoesLista; porRegra?: number; completo?: boolean }): React.ReactElement | null {
  const { limiares, setLimiares, setVisao } = useLinksStore()
  const hoje = hojeLocal()
  const comItens = grupos.filter((g) => g.total > 0)
  const total = comItens.reduce((n, g) => n + g.total, 0)
  if (!completo && !total) return null
  const adiar = (l: LinkV2, regra: RegraRadar, dias: number): void => tentar(() => window.api.links.radarAdiar(l.id, regra, somarDias(hoje, dias), hoje), acoes.aviso)
  const mudar = (l: LinkV2, fn: () => Promise<unknown>): void => tentar(fn, acoes.aviso)
  return (
    <section className="lk-bloco">
      <div className="lk-bloco-topo">
        <h3>
          {t('links.radar.titulo')} {total > 0 && <span className="lk-nav-n">{total}</span>}
        </h3>
        {!completo && (
          <button type="button" className="lk-link" onClick={() => setVisao('radar')}>
            {t('links.radar.abrir')}
          </button>
        )}
      </div>
      {completo && (
        <div className="lk-radar-config">
          {(Object.keys(limiares) as Array<keyof LimiaresRadar>).map((k) => (
            <label key={k}>
              <span>{t(`links.radar.limiar.${k}`)}</span>
              <select value={limiares[k]} onChange={(e) => setLimiares({ [k]: Number(e.target.value) })}>
                {LIMIARES_RADAR.map((n) => (
                  <option key={n} value={n}>
                    {t('links.radar.dias', { count: n })}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}
      {!total && <p className="lk-bloco-vazio">{t('links.radar.vazio')}</p>}
      {comItens.map((g) => (
        <div key={g.regra} className="lk-radar-grupo">
          <h4>
            {t(`links.radar.regra.${g.regra}`, { dias: g.regra === 'recorrencia' ? 0 : limiares[g.regra] })} <span className="lk-n">{g.total}</span>
          </h4>
          <ul className="lk-hoje">
            {g.itens.slice(0, porRegra ?? g.itens.length).map((l) => (
              <li key={l.id}>
                <Avatar dominio={l.domain} titulo={l.title} />
                <button type="button" className="lk-titulo" onClick={() => acoes.abrir([l])} disabled={!l.abrir} title={l.urlExibicao}>
                  {l.title}
                </button>
                <span className="lk-hoje-acoes">
                  {g.regra === 'inbox_antigo' && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => acoes.editar(l)}>
                      {t('links.radar.organizar')}
                    </button>
                  )}
                  {(g.regra === 'ver_depois_esquecido' || g.regra === 'em_andamento_parado' || g.regra === 'fila_parada') && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => acoes.concluir(l)} title={t('links.consumo.concluir')}>
                      ✓
                    </button>
                  )}
                  {g.regra === 'recorrencia' && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => mudar(l, () => window.api.links.recorrenciaResolver(l.id, 'concluir', hoje))} title={t('links.rec.concluirDica')}>
                      ✓
                    </button>
                  )}
                  <Popover rotulo={t('links.radar.mais')} conteudo="⋯" className="lk-mais-acoes">
                    {(fechar) => (
                      <>
                        <ItemMenu onClick={() => (fechar(), adiar(l, g.regra, 7))}>⏰ {t('links.radar.adiar7')}</ItemMenu>
                        <ItemMenu onClick={() => (fechar(), adiar(l, g.regra, 30))}>⏰ {t('links.radar.adiar30')}</ItemMenu>
                        {g.regra !== 'recorrencia' && l.queuePosition === null && (
                          <ItemMenu onClick={() => (fechar(), mudar(l, () => window.api.links.filaAdicionar([l.id])))}>⏫ {t('links.fila.adicionar')}</ItemMenu>
                        )}
                        {l.purpose !== 'library' && (
                          <ItemMenu onClick={() => (fechar(), mudar(l, () => window.api.links.edit(l.id, { purpose: 'library' })))}>📚 {t('links.radar.paraBiblioteca')}</ItemMenu>
                        )}
                        <ItemMenu onClick={() => (fechar(), mudar(l, () => window.api.links.archive(l.id, true)))}>🗄 {t('links.acao.arquivar')}</ItemMenu>
                      </>
                    )}
                  </Popover>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}

/** Concluir um conteúdo: manter como consumido, ir para a Biblioteca, virar Primário ou arquivar. */
export function ConcluirConsumo({ link, onClose, onAviso }: { link: LinkV2; onClose: () => void; onAviso: (m: string) => void }): React.ReactElement {
  const [ocupado, setOcupado] = useState(false)
  async function concluir(d: DestinoConsumo): Promise<void> {
    setOcupado(true)
    try {
      await window.api.links.consumoConcluir(link.id, d)
      onAviso(t(`links.consumo.feito.${d}`, { titulo: link.title }))
      onClose()
    } catch (e) {
      onAviso(mensagemDe(e))
      setOcupado(false)
    }
  }
  return (
    <Modal titulo={t('links.consumo.concluirTitulo')} onClose={onClose}>
      <p className="lk-confirma">{t('links.consumo.concluirTexto', { titulo: link.title })}</p>
      <div className="lk-destinos">
        {(['manter', 'library', 'primary', 'arquivar'] as const).map((d) => (
          <button key={d} type="button" className={`btn ${d === 'manter' ? 'btn-primary' : 'btn-secondary'}`} disabled={ocupado} onClick={() => void concluir(d)}>
            {t(`links.consumo.destino.${d}`)}
          </button>
        ))}
      </div>
    </Modal>
  )
}
