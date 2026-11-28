import React, { useEffect, useMemo, useState } from 'react'
import type { PainelV2, UnidadePainelV2 } from '../../../../shared/estudosV2'
import { useUIStore } from '../../../store/uiStore'
import { t } from '../../../i18n'

export type EscopoRevisao = { tipo: 'unidade'; uid: string } | { tipo: 'fase'; fase: string }

interface Cartoes {
  unidadeUid: string
  nodeId: number
  ativos: number
  sugeridos: number
  vencidos: number
  novos: number
}

/** Chave do escopo que a tela de Revisões (SRS) lê para filtrar pelos nós das unidades. */
export const ESCOPO_SRS_KEY = 'estudos.revisao.escopo'

const LACUNA = new Set(['nao-atende', 'requer-retomada', 'parcial'])

/**
 * Revisar uma unidade ou uma fase — sem IA, só dados existentes. Separa três coisas que não se
 * confundem: leitura (abriu/marcou concluída), atividade (fez prática/tarefa) e evidência de domínio
 * (critérios avaliados). Os cartões vêm do nó de cada unidade; o SRS filtrado não cria, não duplica
 * nem reagenda nada. Vale a versão ATIVA do currículo (o painel já é dela).
 */
export function RevisaoV2({ topicId, painel, escopo, onAbrir, onFechar }: { topicId: number; painel: PainelV2; escopo: EscopoRevisao; onAbrir: (uid: string) => void; onFechar: () => void }): React.ReactElement {
  const { setPage } = useUIStore()
  const [cartoes, setCartoes] = useState<Cartoes[]>([])
  useEffect(() => {
    window.api.estudos.v2CartoesPorUnidade(topicId).then(setCartoes).catch(() => setCartoes([]))
  }, [topicId, painel])

  const unidades = useMemo(() => (escopo.tipo === 'unidade' ? painel.unidades.filter((u) => u.uid === escopo.uid) : painel.unidades.filter((u) => u.fase === escopo.fase)), [painel, escopo])
  const ids = new Set(unidades.map((u) => u.localId))
  const fase = escopo.tipo === 'fase' ? escopo.fase : unidades[0]?.fase
  // workshops integradores: os da mesma fase e os posteriores que dependem destas unidades
  const workshops = painel.unidades.filter((w) => w.tipo === 'workshop' && !ids.has(w.localId) && (w.fase === fase || w.preRequisitos.some((p) => ids.has(p))))
  const porUid = new Map(cartoes.map((c) => [c.unidadeUid, c]))
  const nodeIds = unidades.map((u) => porUid.get(u.uid)?.nodeId).filter((n): n is number => typeof n === 'number')
  const soma = (k: 'ativos' | 'vencidos' | 'novos' | 'sugeridos'): number => unidades.reduce((a, u) => a + (porUid.get(u.uid)?.[k] ?? 0), 0)
  const rotulo = escopo.tipo === 'unidade' ? `${unidades[0]?.localId ?? ''} · ${unidades[0]?.titulo ?? ''}` : `${t('mp.rev.fase')} · ${escopo.fase}`

  const revisarCartoes = (): void => {
    try {
      sessionStorage.setItem(ESCOPO_SRS_KEY, JSON.stringify({ topicId, nodeIds, rotulo }))
    } catch {
      /* sem storage: abre as revisões sem filtro */
    }
    setPage('estudos-review')
  }

  return (
    <article className="mp-revisao">
      <button className="btn btn-secondary btn-sm mp-voltar" onClick={onFechar}>{t('mp.voltarLista')}</button>
      <header className="mp-unidade-cab">
        <span className="mp-tipo">{escopo.tipo === 'unidade' ? t('mp.rev.unidade') : t('mp.rev.fase')}</span>
        <h2>{rotulo}</h2>
        <p className="mp-dica">{t('mp.rev.legenda')}</p>
      </header>

      <div className="mp-rev-acoes">
        <button className="btn btn-primary btn-sm" disabled={!soma('ativos')} onClick={revisarCartoes}>
          {t('mp.rev.cartoes', { count: soma('ativos') })}
        </button>
        <span className="mp-dica">{t('mp.rev.cartoesResumo', { vencidos: soma('vencidos'), novos: soma('novos'), sugeridos: soma('sugeridos') })}</span>
      </div>

      <ul className="mp-rev-lista">
        {unidades.map((u) => (
          <LinhaUnidade key={u.uid} u={u} c={porUid.get(u.uid)} onAbrir={() => onAbrir(u.uid)} />
        ))}
      </ul>

      {workshops.length > 0 && (
        <section className="mp-rev-ws">
          <h3>{t('mp.rev.workshops')}</h3>
          {workshops.map((w) => (
            <button key={w.uid} className="btn btn-secondary btn-sm" onClick={() => onAbrir(w.uid)}>
              {w.localId} · {w.titulo}
            </button>
          ))}
        </section>
      )}
    </article>
  )
}

function LinhaUnidade({ u, c, onAbrir }: { u: UnidadePainelV2; c: Cartoes | undefined; onAbrir: () => void }): React.ReactElement {
  const leitura = u.concluida ? t('mp.rev.leituraConcluida') : u.aberta ? t('mp.rev.leituraAberta') : t('mp.rev.leituraNao')
  const atividade = u.tipo === 'aula' ? (u.pratica && u.pratica.tentativas > 0 ? t('mp.rev.atividadeFeita', { count: u.pratica.tentativas }) : t('mp.rev.atividadeNao')) : u.tentado ? t('mp.rev.atividadeTarefas') : t('mp.rev.atividadeNao')
  const atende = u.criterios.filter((k) => k.situacao === 'atende').length
  const lacunas = u.criterios.filter((k) => LACUNA.has(k.situacao))
  return (
    <li className="mp-rev-item">
      <div className="mp-rev-cab">
        <span className={`mp-tipo mp-tipo-${u.tipo}`}>{t(`mp.tipoU.${u.tipo}` as 'mp.tipoU.aula')}</span>
        <button className="link-btn" onClick={onAbrir}>
          {u.localId} · {u.titulo}
        </button>
      </div>
      <div className="mp-rev-chips">
        <span className="mp-chip" title={t('mp.rev.leitura')}>📖 {leitura}</span>
        <span className="mp-chip" title={t('mp.rev.atividade')}>✍️ {atividade}</span>
        <span className="mp-chip" title={t('mp.rev.evidencia')}>
          🎯 {t('mp.rev.evidenciaResumo', { atende, total: u.criterios.length })}
        </span>
        {c && c.ativos + c.sugeridos > 0 && <span className="mp-chip">🗂 {t('mp.rev.cartoesUnidade', { ativos: c.ativos, sugeridos: c.sugeridos })}</span>}
      </div>
      {lacunas.length > 0 && (
        <ul className="mp-rev-lacunas">
          {lacunas.map((k) => (
            <li key={k.uid}>
              <span className={`mp-sit mp-sit-${k.situacao}`}>{t(`mp.sit.${k.situacao}` as 'mp.sit.atende')}</span> {k.texto}
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}
