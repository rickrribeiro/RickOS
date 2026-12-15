import React, { useState } from 'react'
import type { AiPendingQuestion, AiQuestion } from '../../../../shared/aiConversations'
import { fmtDateTime, t } from '../../../i18n'
import { abrirConversaNoRunner } from '../../promptRunner/publico'
import { emSegundoPlano } from '../../../utils/segundoPlano'

/**
 * Perguntas do agente (`AskUserQuestion`) esperando resposta em conversas do Prompt Runner. A resposta vai pelo mesmo
 * caminho do botão "Responder" do chat (`conv:respond`); some daqui quando respondida em qualquer um dos dois lugares.
 * Texto vindo do agente é texto puro.
 */
export function PerguntasDoRunner({ itens, aoMudar }: { itens: AiPendingQuestion[]; aoMudar: () => Promise<void> }): React.ReactElement | null {
  if (!itens.length) return null
  return (
    <section className="dec-lista">
      <h3 className="dec-rotulo">{t('decisoes.runner.titulo')}</h3>
      {itens.map((p) => (
        <Cartao key={`${p.conversationId}:${p.requestId}`} p={p} aoMudar={aoMudar} />
      ))}
    </section>
  )
}

function Cartao({ p, aoMudar }: { p: AiPendingQuestion; aoMudar: () => Promise<void> }): React.ReactElement {
  const [escolhas, setEscolhas] = useState<Record<string, string[]>>({})
  const [outra, setOutra] = useState<Record<string, string>>({})
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState('')

  const alternar = (q: AiQuestion, rotulo: string): void => {
    setEscolhas((e) => {
      const atual = e[q.question] ?? []
      if (q.multiSelect) return { ...e, [q.question]: atual.includes(rotulo) ? atual.filter((x) => x !== rotulo) : [...atual, rotulo] }
      return { ...e, [q.question]: atual[0] === rotulo ? [] : [rotulo] }
    })
    if (!q.multiSelect) setOutra((o) => ({ ...o, [q.question]: '' }))
  }
  const respostaDe = (q: AiQuestion): string => {
    const livre = (outra[q.question] ?? '').trim()
    return [...(escolhas[q.question] ?? []), ...(livre ? [livre] : [])].join(', ')
  }
  const completa = p.questions.every((q) => respostaDe(q))

  async function responder(): Promise<void> {
    setOcupado(true)
    setErro('')
    try {
      const answers: Record<string, string> = {}
      for (const q of p.questions) answers[q.question] = respostaDe(q)
      const ok = await window.api.conv.respond(p.conversationId, p.requestId, { kind: 'answer', answers })
      if (!ok) setErro(t('decisoes.runner.jaRespondida'))
      await aoMudar()
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setOcupado(false)
    }
  }

  return (
    <article className="dec-cartao bloqueante">
      <header className="dec-cartao-topo">
        <span className="dec-tipo">{t('decisoes.runner.tipo')}</span>
        <span className="dec-selo forte">{t('decisoes.bloqueante')}</span>
      </header>
      <p className="dec-origem">
        {t('decisoes.runner.origem', { titulo: p.title || '—' })} · <time>{fmtDateTime(p.since, { dateStyle: 'short', timeStyle: 'short' })}</time>
      </p>
      {p.questions.map((q) => (
        <div className="dec-campo" key={q.question}>
          {q.header && <span className="dec-rotulo">{q.header}</span>}
          <p className="dec-texto dec-pergunta">{q.question}</p>
          <ul className="dec-alternativas">
            {q.options.map((o) => (
              <li key={o.label}>
                <label>
                  <input
                    type={q.multiSelect ? 'checkbox' : 'radio'}
                    name={`rq-${p.requestId}-${q.question}`}
                    checked={(escolhas[q.question] ?? []).includes(o.label)}
                    onChange={() => alternar(q, o.label)}
                  />{' '}
                  <span className="dec-texto">{o.label}</span>
                </label>
                {o.description && <span className="dec-texto dec-consequencia">{o.description}</span>}
              </li>
            ))}
          </ul>
          <input
            className="input"
            maxLength={2000}
            placeholder={t('decisoes.runner.outra')}
            value={outra[q.question] ?? ''}
            onChange={(e) => {
              const v = e.target.value
              setOutra((o) => ({ ...o, [q.question]: v }))
              if (!q.multiSelect && v.trim()) setEscolhas((x) => ({ ...x, [q.question]: [] }))
            }}
          />
        </div>
      ))}
      <p className="dec-aviso">{t('decisoes.avisoNaoConfiavel')}</p>
      {erro && <p className="dec-erro">{erro}</p>}
      <div className="dec-acoes">
        <button type="button" className="btn btn-primary btn-sm" disabled={!completa || ocupado} onClick={() => responder()}>
          {t('decisoes.responder')}
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => emSegundoPlano(abrirConversaNoRunner(p.conversationId))}>
          {t('decisoes.runner.abrir')}
        </button>
      </div>
    </article>
  )
}
