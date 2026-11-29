import React, { useCallback, useEffect, useRef, useState } from 'react'
import type { ConversaTutorV2, RevisaoTecnicaV2 } from '../../../../shared/estudosV2'
import { t } from '../../../i18n'
import { renderMarkdown } from '../markdown'

/**
 * Tutor da aula (Interactive Tutor V1): painel lateral no desktop e folha inferior no celular, sem
 * ocupar a coluna de leitura por padrão. Conversa por unidade E versão da aula. Trecho selecionado
 * na leitura vira contexto. Pedido de pista vindo de um exercício chega por evento de janela
 * (`rickos:tutor`) e marca a tentativa como "com ajuda" no servidor.
 */
export interface PedidoTutorExercicio {
  artifactId: number
  itemId: string
  modo: 'pista' | 'feedback'
}

export function pedirTutorNoExercicio(p: PedidoTutorExercicio): void {
  window.dispatchEvent(new CustomEvent<PedidoTutorExercicio>('rickos:tutor', { detail: p }))
}

export function TutorV2({ topicId, aulaArtifactId }: { topicId: number; aulaArtifactId: number }): React.ReactElement {
  const [aberto, setAberto] = useState(false)
  const [conversa, setConversa] = useState<ConversaTutorV2 | null>(null)
  const [pergunta, setPergunta] = useState('')
  const [trecho, setTrecho] = useState<string | null>(null)
  const [atividade, setAtividade] = useState<PedidoTutorExercicio | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const fim = useRef<HTMLDivElement>(null)

  const carregar = useCallback(() => {
    window.api.estudos.v2ConversaTutor(aulaArtifactId).then(setConversa).catch(() => setConversa(null))
  }, [aulaArtifactId])

  useEffect(() => {
    carregar()
    const off = window.api.estudos.onV2Ia((p) => {
      if (p.topicId === topicId && p.operation === 'tutor' && p.status !== 'running') {
        setEnviando(false)
        carregar()
      }
    })
    return off
  }, [topicId, carregar])

  // corpo em bloco: no Chromium recente scrollIntoView devolve uma Promise, que o React trataria como cleanup
  useEffect(() => {
    fim.current?.scrollIntoView({ block: 'end' })
  }, [conversa?.mensagens.length, aberto])

  // trecho selecionado na leitura da aula
  useEffect(() => {
    const ler = (): void => {
      const sel = window.getSelection()
      const txt = sel?.toString().trim() ?? ''
      const no = sel?.anchorNode instanceof Element ? sel.anchorNode : sel?.anchorNode?.parentElement
      if (txt.length >= 3 && no?.closest('.mp-aula')) setTrecho(txt.slice(0, 1200))
    }
    document.addEventListener('mouseup', ler)
    document.addEventListener('touchend', ler)
    return () => {
      document.removeEventListener('mouseup', ler)
      document.removeEventListener('touchend', ler)
    }
  }, [])

  // pedido vindo de um exercício (pista/feedback)
  useEffect(() => {
    const on = (e: Event): void => {
      const d = (e as CustomEvent<PedidoTutorExercicio>).detail
      setAtividade(d)
      setAberto(true)
      setPergunta(d.modo === 'pista' ? t('mp.tutor.perguntaPista') : t('mp.tutor.perguntaFeedback'))
    }
    window.addEventListener('rickos:tutor', on)
    return () => window.removeEventListener('rickos:tutor', on)
  }, [])

  async function enviar(texto?: string): Promise<void> {
    const q = (texto ?? pergunta).trim()
    if (!q) return
    setErro(null)
    setEnviando(true)
    try {
      await window.api.estudos.v2PerguntarTutor({ topicId, aulaArtifactId, pergunta: q, trecho, modo: atividade ? atividade.modo : 'leitura', atividade: atividade ? { artifactId: atividade.artifactId, itemId: atividade.itemId } : null, idempotencyKey: `${aulaArtifactId}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}` })
      setPergunta('')
      carregar()
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
      setEnviando(false)
    }
  }

  return (
    <>
      <div className="mp-tutor-gatilho">
        <button className="btn btn-secondary btn-sm" onClick={() => setAberto(!aberto)} aria-expanded={aberto}>
          💬 {t('mp.tutor.tirarDuvida')}
        </button>
        {trecho && !aberto && (
          <button className="btn btn-link btn-sm" onClick={() => setAberto(true)}>
            {t('mp.tutor.perguntarTrecho')}
          </button>
        )}
      </div>
      {aberto && (
        <aside className="mp-tutor" aria-label={t('mp.tutor.titulo')}>
          <header className="mp-tutor-cab">
            <strong>{t('mp.tutor.titulo')}</strong>
            <span className="mp-dica">{t('mp.tutor.versao', { versao: conversa?.versao ?? '…' })}</span>
            <button className="btn btn-secondary btn-sm" onClick={() => setAberto(false)} aria-label={t('mp.cancelar')}>×</button>
          </header>
          {conversa?.outrasVersoes.length ? <p className="mp-dica">{t('mp.tutor.outrasVersoes', { lista: conversa.outrasVersoes.map((o) => `v${o.version} (${o.mensagens})`).join(', ') })}</p> : null}
          <div className="mp-tutor-msgs">
            {!conversa?.mensagens.length && <p className="mp-dica">{t('mp.tutor.vazio')}</p>}
            {conversa?.mensagens.map((m) => (
              <div key={m.uid} className={`mp-msg mp-msg-${m.papel}`}>
                {m.trecho && <blockquote className="mp-msg-trecho">{m.trecho}</blockquote>}
                {m.papel === 'tutor' ? <div className="mp-md">{renderMarkdown(m.texto)}</div> : <p>{m.texto}</p>}
                {m.requerRevelacao && <p className="mp-aviso">{t('mp.tutor.requerRevelacao')}</p>}
                {m.diagnostico.length > 0 && (
                  <details>
                    <summary className="mp-dica">{t('mp.tutor.hipoteses', { n: m.diagnostico.length })}</summary>
                    <ul>{m.diagnostico.map((d, i) => <li key={i} className="mp-dica">{d.dificuldade}</li>)}</ul>
                  </details>
                )}
                {m.sugestoes.length > 0 && <p className="mp-dica">{t('mp.tutor.sugestoes', { n: m.sugestoes.length })}</p>}
              </div>
            ))}
            {enviando && <div className="mp-status"><span className="mp-spin" aria-hidden /> {t('mp.tutor.pensando')}</div>}
            <div ref={fim} />
          </div>
          {atividade && (
            <p className="mp-aviso">
              {t('mp.tutor.modoExercicio', { item: atividade.itemId })}{' '}
              <button className="btn btn-link btn-sm" onClick={() => setAtividade(null)}>{t('mp.tutor.sairExercicio')}</button>
            </p>
          )}
          {trecho && (
            <div className="mp-tutor-trecho">
              <span className="mp-dica">{t('mp.tutor.sobreTrecho')}</span>
              <blockquote>{trecho.length > 240 ? `${trecho.slice(0, 240)}…` : trecho}</blockquote>
              <button className="btn btn-link btn-sm" onClick={() => setTrecho(null)}>{t('mp.tutor.limparTrecho')}</button>
            </div>
          )}
          <div className="mp-tutor-atalhos">
            {(['outroJeito', 'maisCurto', 'maisProfundo', 'exemplo'] as const).map((k) => (
              <button key={k} className="btn btn-secondary btn-sm" disabled={enviando} onClick={() => enviar(t(`mp.tutor.atalho.${k}` as 'mp.tutor.atalho.exemplo'))}>
                {t(`mp.tutor.rotulo.${k}` as 'mp.tutor.rotulo.exemplo')}
              </button>
            ))}
          </div>
          {erro && <p className="mp-erro">{erro}</p>}
          <textarea rows={3} value={pergunta} onChange={(e) => setPergunta(e.target.value)} placeholder={t('mp.tutor.placeholder')} />
          <button className="btn btn-primary btn-sm" onClick={() => enviar()} disabled={enviando || !pergunta.trim()}>{t('mp.tutor.enviar')}</button>
          <p className="mp-dica">{t('mp.tutor.aviso')}</p>
        </aside>
      )}
    </>
  )
}

/** Revisão técnica sob demanda de uma versão (aula ou prática): status, achados e incertezas. */
export function RevisaoTecnicaV2({ topicId, artifactId }: { topicId: number; artifactId: number }): React.ReactElement {
  const [r, setR] = useState<RevisaoTecnicaV2 | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const carregar = useCallback(() => {
    window.api.estudos.v2RevisaoTecnica(artifactId).then(setR).catch(() => setR(null))
  }, [artifactId])
  useEffect(() => {
    carregar()
    return window.api.estudos.onV2Ia((p) => p.topicId === topicId && p.operation === 'revisaoTecnica' && carregar())
  }, [topicId, carregar])
  if (!r) return <span className="mp-dica">…</span>
  return (
    <div className="mp-rt">
      <div className="mp-acoes">
        <span className={`mp-sit mp-rt-${r.status}`}>{t(`mp.rt.${r.status === 'nao-revisado' ? 'naoRevisado' : r.status === 'em-revisao' ? 'emRevisao' : r.status}` as 'mp.rt.revisar')}</span>
        {r.status !== 'em-revisao' && (
          <button className="btn btn-secondary btn-sm" onClick={() => window.api.estudos.v2RevisarTecnicamente(topicId, artifactId, r.status !== 'nao-revisado').then(carregar).catch((e: unknown) => setErro(e instanceof Error ? e.message : String(e)))}>
            {r.status === 'nao-revisado' ? t('mp.rt.pedir') : t('mp.rt.pedirDeNovo')}
          </button>
        )}
      </div>
      {erro && <p className="mp-erro">{erro}</p>}
      {r.justificativa && <p className="mp-dica">{r.justificativa}</p>}
      {r.achados.map((a) => (
        <div key={a.id} className={`mp-achado sev-${a.severidade}`}>
          <div className="mp-achado-cab">
            <span className={`mp-sev mp-sev-${a.severidade}`}>{a.severidade}</span> <strong>{a.id}</strong> · {a.categoria}
          </div>
          <p>{a.impacto}</p>
          <p className="mp-dica">{t('mp.rt.correcao')}: {a.correcaoProposta}</p>
          {a.evidencias.map((e, i) => (e.trecho ? <blockquote key={i}>{e.trecho}</blockquote> : <p key={i} className="mp-dica">{e.tipo === 'ausencia' ? t('mp.rt.ausencia', { ancora: e.ancora }) : t('mp.rt.reservado')}</p>))}
        </div>
      ))}
      {r.incertezas.length > 0 && <p className="mp-dica">{t('mp.rt.incertezas')}: {r.incertezas.join(' · ')}</p>}
      {r.status !== 'nao-revisado' && <p className="mp-dica">{t('mp.rt.naoCorrige')}</p>}
    </div>
  )
}
