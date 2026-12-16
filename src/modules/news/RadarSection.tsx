import React from 'react'
import type { NewsRadar, RadarItem, RadarMetrica } from '../../../shared/news'
import { openExternal } from '../links/publico'
import { fmtDate, fmtDateTime, fmtNumber, t as tr } from '../../i18n'

const fmtCurto = (iso: string): string => fmtDate(iso, { day: '2-digit', month: '2-digit' })

const METRICA: Record<RadarMetrica['tipo'], Parameters<typeof tr>[0]> = {
  pontos: 'misc.radar.metrica.pontos',
  comentarios: 'misc.radar.metrica.comentarios',
  estrelas: 'misc.radar.metrica.estrelas',
  curtidas: 'misc.radar.metrica.curtidas',
  downloads: 'misc.radar.metrica.downloads'
}

const metrica = (m: RadarMetrica): string =>
  `${tr(METRICA[m.tipo], { count: m.valor, n: fmtNumber(m.valor, { notation: 'compact', maximumFractionDigits: 1 }) })} · ${m.fonte}`

function Item({ item }: { item: RadarItem }): React.ReactElement {
  // métricas: só as que a fonte mediu; comentários só ao lado dos pontos da mesma fonte
  const metricas = item.metricas.filter((m) => m.tipo !== 'comentarios' || item.metricas.some((x) => x.tipo === 'pontos' && x.fonte === m.fonte))
  return (
    <div className={`radar-item radar-rec-${item.recomendacao}`}>
      <div className="radar-item-head">
        <span className="radar-rec">{tr(`misc.radar.rec.${item.recomendacao}`)}</span>
        <span>{tr(`misc.radar.tipo.${item.tipo}`)}</span>
        <span>{fmtCurto(item.publicadoEm)}</span>
      </div>
      <div className="news-topic-title">{item.titulo}</div>
      {item.temas.length > 0 && <div className="radar-temas">{item.temas.join(' • ')}</div>}
      <div className="news-topic-summary">{item.resumo}</div>
      {item.comoAproveitar && (
        <div className="radar-linha">
          <strong>{tr('misc.radar.comoAproveitar')}:</strong> {item.comoAproveitar}
        </div>
      )}
      <details className="radar-detalhes">
        <summary>{tr('misc.radar.detalhes')}</summary>
        {item.porQueImporta && (
          <div className="radar-linha">
            <strong>{tr('misc.radar.porQueImporta')}:</strong> {item.porQueImporta}
          </div>
        )}
        {item.experimento && (
          <div className="radar-linha">
            <strong>{tr('misc.radar.experimento')}:</strong> {item.experimento}
          </div>
        )}
        {item.justificativa && (
          <div className="radar-linha">
            <strong>{tr('misc.radar.porQue')}:</strong> {item.justificativa}
          </div>
        )}
        <div className="radar-linha radar-original">
          {tr('misc.radar.original')} {item.tituloOriginal} · {item.fontes.join(', ')}
        </div>
      </details>
      <div className="news-topic-foot radar-foot">
        {item.links.map((l) => (
          <button key={l.url} className="news-readmore" onClick={() => openExternal(l.url)}>
            {tr(`misc.radar.link.${l.tipo}`)} ↗
          </button>
        ))}
        {metricas.length > 0 && <span className="radar-metricas">{metricas.map(metrica).join(' · ')}</span>}
      </div>
    </div>
  )
}

/** Seção "🚀 Radar IA & Tech" do modal de notícias. Cliques abrem o link e NÃO viram evidência de memória. */
export function RadarSection({
  radar,
  busy,
  updating,
  onRefresh
}: {
  radar: NewsRadar | null
  busy: boolean
  updating: boolean
  onRefresh: () => void
}): React.ReactElement {
  const destaque = radar && radar.destaque != null ? radar.itens[radar.destaque] : null
  const fontesOk = radar ? radar.fontes.filter((f) => f.ok).length : 0
  const falhas = radar ? radar.fontes.filter((f) => !f.ok) : []

  return (
    <div className="news-group radar-group">
      <div className="news-group-title radar-title">
        <span>{tr('misc.radar.nome')}</span>
        {radar?.memoryItems ? (
          <span className="news-group-mem" title={tr('misc.radar.memoriaTitulo')}>
            {tr('misc.radar.memorias', { count: radar.memoryItems })}
          </span>
        ) : null}
        <button className="news-readmore radar-refresh" onClick={onRefresh} disabled={busy}>
          {updating ? tr('misc.radar.atualizando') : tr('misc.radar.atualizar')}
        </button>
      </div>
      {radar && (
        <div className="radar-meta">
          {tr('misc.radar.janela', { de: fmtCurto(radar.desde), ate: fmtCurto(radar.generatedAt), quando: fmtDateTime(radar.generatedAt, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) })}
        </div>
      )}
      {updating && <div className="empty-hint">{tr('misc.radar.atualizando')}</div>}
      {!updating && radar?.error && (
        <div className="news-group-error">
          {tr('misc.falhou')} {radar.error}{' '}
          <button className="news-readmore" onClick={onRefresh} disabled={busy}>
            {tr('misc.tentarDeNovo')}
          </button>
        </div>
      )}
      {!updating && !radar && <div className="empty-hint">{tr('misc.radar.nunca')}</div>}
      {!updating && radar && !radar.error && radar.itens.length === 0 && <div className="empty-hint">{tr('misc.radar.vazio')}</div>}

      {!updating && destaque && (
        <div className="radar-destaque">
          <div className="radar-destaque-title">{tr('misc.radar.valeTestarHoje')}</div>
          <div className="news-topic-title">{destaque.titulo}</div>
          <div className="radar-linha">{destaque.porQueImporta || destaque.resumo}</div>
          <div className="radar-linha">
            <strong>{tr('misc.radar.primeiroPasso')}</strong> {destaque.experimento}
          </div>
        </div>
      )}

      {!updating && radar?.itens.map((it, i) => <Item key={`${i}-${it.links[0]?.url ?? ''}`} item={it} />)}

      {!updating && radar && radar.fontes.length > 0 && (
        <details className="radar-fontes">
          <summary>{tr('misc.radar.fontes', { ok: fontesOk, total: radar.fontes.length, candidatos: radar.candidatos })}</summary>
          {falhas.map((f) => (
            <div key={f.id}>
              {f.nome}: {f.erro}
            </div>
          ))}
          <div>{radar.fontes.filter((f) => f.ok).map((f) => `${f.nome} (${f.itens})`).join(' · ')}</div>
        </details>
      )}
    </div>
  )
}
