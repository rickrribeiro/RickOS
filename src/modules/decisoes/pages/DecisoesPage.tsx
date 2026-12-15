import React, { useCallback, useEffect, useState } from 'react'
import type { ConfiguracaoDaCentral, DecisaoParaInterface, ResultadoParaInterface, SessaoObservada } from '../../../../shared/decisoes/contrato'
import type { AiPendingQuestion } from '../../../../shared/aiConversations'
import { fmtDateTime, t, type MessageKey } from '../../../i18n'
import { PerguntasDoRunner } from '../components/PerguntasDoRunner'
import '../decisoes.css'

/**
 * Central de Decisões (Fase 6B.8). Quatro áreas: decisões pendentes, sessões, resultados e histórico. Atualiza por
 * SSE (`decisoes:update`) e relê tudo do servidor ao abrir (sobrevive a reinício). Texto vindo de agente é sempre
 * TEXTO PURO (nó de texto do React, `white-space: pre-wrap`), nunca Markdown/HTML, com a origem (motor + sessão)
 * sempre visível.
 */
type Aba = 'pendentes' | 'sessoes' | 'resultados' | 'historico'
const ABAS: Aba[] = ['pendentes', 'sessoes', 'resultados', 'historico']

const k = (s: string): MessageKey => s as MessageKey
const quando = (iso: string | null): string => (iso ? fmtDateTime(iso, { dateStyle: 'short', timeStyle: 'short' }) : '')
const curto = (id: string): string => (id.length > 14 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id)

export function DecisoesPage(): React.ReactElement {
  const api = window.api.decisoes
  const [aba, setAba] = useState<Aba>('pendentes')
  const [pendentes, setPendentes] = useState<DecisaoParaInterface[]>([])
  const [perguntas, setPerguntas] = useState<AiPendingQuestion[]>([])
  const [historico, setHistorico] = useState<DecisaoParaInterface[]>([])
  const [sessoes, setSessoes] = useState<SessaoObservada[]>([])
  const [resultados, setResultados] = useState<ResultadoParaInterface[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')

  const carregar = useCallback(async () => {
    try {
      const [p, h, s, r, q] = await Promise.all([api.pendentes(), api.historico(), api.sessoes(), api.resultados(), window.api.conv.pendingQuestions().catch(() => [])])
      setPendentes(p)
      setPerguntas(q)
      setHistorico(h)
      setSessoes(s)
      setResultados(r)
      setErro('')
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setCarregando(false)
    }
  }, [api])

  useEffect(() => {
    void carregar()
    let timer: ReturnType<typeof setTimeout> | null = null
    const recarregar = (): void => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => void carregar(), 150)
    }
    const off = api.onUpdate(recarregar)
    // perguntas do Prompt Runner: chegam e somem com as atualizações das conversas
    const offConv = window.api.conv.onUpdate(recarregar)
    return () => {
      off()
      offConv()
      if (timer) clearTimeout(timer)
    }
  }, [api, carregar])

  const contagem: Record<Aba, number> = { pendentes: pendentes.length + perguntas.length, sessoes: sessoes.length, resultados: resultados.length, historico: historico.length }

  return (
    <div className="module-page dec-pagina">
      <div className="module-header">
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 700 }}>{t('decisoes.titulo')}</h2>
          <p className="dec-sub">{t('decisoes.subtitulo')}</p>
        </div>
      </div>
      <nav className="dec-abas" role="tablist">
        {ABAS.map((a) => (
          <button key={a} type="button" role="tab" aria-selected={aba === a} className={aba === a ? 'active' : ''} onClick={() => setAba(a)}>
            {t(k(`decisoes.aba.${a}`))}
            {contagem[a] > 0 && <span className="dec-contagem">{contagem[a]}</span>}
          </button>
        ))}
      </nav>
      {erro ? (
        <div className="dec-estado">
          <p className="muted">{erro}</p>
          <button type="button" className="btn btn-secondary" onClick={() => void carregar()}>
            {t('decisoes.tentarDeNovo')}
          </button>
        </div>
      ) : carregando ? (
        <div className="dec-estado">{t('decisoes.carregando')}</div>
      ) : aba === 'pendentes' ? (
        <>
          <PerguntasDoRunner itens={perguntas} aoMudar={carregar} />
          {(pendentes.length > 0 || perguntas.length === 0) && <Lista itens={pendentes} vazio="decisoes.vazio.pendentes" aoMudar={carregar} />}
        </>
      ) : aba === 'historico' ? (
        <Lista itens={historico} vazio="decisoes.vazio.historico" aoMudar={carregar} />
      ) : aba === 'sessoes' ? (
        <>
          <Sessoes itens={sessoes} />
          <Credenciais />
        </>
      ) : (
        <Resultados itens={resultados} />
      )}
    </div>
  )
}

function Lista({ itens, vazio, aoMudar }: { itens: DecisaoParaInterface[]; vazio: MessageKey; aoMudar: () => Promise<void> }): React.ReactElement {
  if (!itens.length) return <p className="empty-hint">{t(vazio)}</p>
  return (
    <div className="dec-lista">
      {itens.map((d) => (
        <Cartao key={d.id} d={d} aoMudar={aoMudar} />
      ))}
    </div>
  )
}

function Cartao({ d, aoMudar }: { d: DecisaoParaInterface; aoMudar: () => Promise<void> }): React.ReactElement {
  const [alt, setAlt] = useState<number | null>(null)
  const [texto, setTexto] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState('')

  async function agir(f: () => Promise<unknown>): Promise<void> {
    setOcupado(true)
    setErro('')
    try {
      await f()
      await aoMudar()
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setOcupado(false)
    }
  }

  const linha: [MessageKey, string | null][] = [
    ['decisoes.linha.criada', d.criadaEm],
    ['decisoes.linha.respondida', d.respondidaEm],
    ['decisoes.linha.consultada', d.consultadaEm],
    ['decisoes.linha.entregue', d.entregueEm],
    ['decisoes.linha.retomada', d.retomadaEm],
    ['decisoes.linha.cancelada', d.canceladaEm],
    ['decisoes.linha.encerrada', d.encerradaEm]
  ]
  const podeResponder = d.estado === 'pendente' && (alt !== null || texto.trim().length > 0)
  const rotuloResposta = d.resposta?.alternativa != null ? d.alternativas[d.resposta.alternativa]?.rotulo : null

  return (
    <article className={`dec-cartao ${d.bloqueante && d.estado === 'pendente' ? 'bloqueante' : ''}`}>
      <header className="dec-cartao-topo">
        <span className="dec-tipo">{t(k(`decisoes.tipo.${d.tipo}`))}</span>
        <span className={`dec-selo ${d.bloqueante ? 'forte' : ''}`}>{d.bloqueante ? t('decisoes.bloqueante') : t('decisoes.naoBloqueante')}</span>
        <span className="dec-selo">{t(k(`decisoes.estadoDecisao.${d.estado}`))}</span>
      </header>
      <p className="dec-origem" title={d.sessao}>
        {t('decisoes.origem', { motor: d.motor, sessao: curto(d.sessao) })}
        {d.sessaoEstado && <> · {t('decisoes.origemEstado', { estado: t(k(`decisoes.sessao.${d.sessaoEstado}`)) })}</>}
        {' · '}
        {t('decisoes.solicitadaPor', { quem: d.solicitadaPor })}
      </p>
      <p className="dec-texto dec-pergunta">{d.pergunta}</p>
      <p className="dec-aviso">{t('decisoes.avisoNaoConfiavel')}</p>
      {d.tarefa && <Campo rotulo="decisoes.tarefa" texto={d.tarefa} />}
      {d.artefato && <Campo rotulo="decisoes.artefato" texto={d.artefato} mono />}
      {d.contexto && <Campo rotulo="decisoes.contexto" texto={d.contexto} />}
      {d.alternativas.length > 0 && (
        <div className="dec-campo">
          <span className="dec-rotulo">{t('decisoes.alternativas')}</span>
          <ul className="dec-alternativas">
            {d.alternativas.map((a, i) => (
              <li key={i}>
                {d.estado === 'pendente' ? (
                  <label>
                    <input type="radio" name={`alt-${d.id}`} checked={alt === i} onChange={() => setAlt(i)} /> <span className="dec-texto">{a.rotulo}</span>
                  </label>
                ) : (
                  <span className={`dec-texto ${d.resposta?.alternativa === i ? 'escolhida' : ''}`}>{a.rotulo}</span>
                )}
                {a.consequencia && <span className="dec-texto dec-consequencia">{a.consequencia}</span>}
              </li>
            ))}
            {d.estado === 'pendente' && (
              <li>
                <label>
                  <input type="radio" name={`alt-${d.id}`} checked={alt === null} onChange={() => setAlt(null)} /> {t('decisoes.semAlternativa')}
                </label>
              </li>
            )}
          </ul>
        </div>
      )}
      {d.recomendacao && <Campo rotulo="decisoes.recomendacao" texto={d.recomendacao} />}
      {d.consequencias && <Campo rotulo="decisoes.consequencias" texto={d.consequencias} />}
      {d.resposta && (
        <div className="dec-campo dec-resposta">
          <span className="dec-rotulo">{t('decisoes.resposta')}</span>
          {rotuloResposta && <span className="dec-texto">{t('decisoes.alternativaN', { rotulo: rotuloResposta })}</span>}
          {d.resposta.texto && <span className="dec-texto">{d.resposta.texto}</span>}
        </div>
      )}
      <ol className="dec-linha">
        {linha
          .filter(([, em]) => em)
          .map(([rotulo, em]) => (
            <li key={rotulo}>
              {t(rotulo)} <time>{quando(em)}</time>
            </li>
          ))}
      </ol>
      {d.estado === 'pendente' && (
        <div className="dec-responder">
          <textarea className="input" rows={3} maxLength={2000} placeholder={t('decisoes.suaResposta')} value={texto} onChange={(e) => setTexto(e.target.value)} />
          <p className="dec-aviso">{t('decisoes.notaResposta')}</p>
        </div>
      )}
      {erro && <p className="dec-erro">{erro}</p>}
      <div className="dec-acoes">
        {d.estado === 'pendente' && (
          <button type="button" className="btn btn-primary btn-sm" disabled={!podeResponder || ocupado} onClick={() => void agir(() => window.api.decisoes.responder(d.id, { alternativa: alt, texto: texto.trim() || null }))}>
            {t('decisoes.responder')}
          </button>
        )}
        {d.estado === 'respondida' && d.controlavel && !d.entregueEm && (
          <button type="button" className="btn btn-secondary btn-sm" title={t('decisoes.entregarDica')} disabled={ocupado} onClick={() => void agir(() => window.api.decisoes.entregar(d.id))}>
            {t('decisoes.entregar')}
          </button>
        )}
        {d.estado === 'respondida' && !d.controlavel && <span className="dec-dica">{t('decisoes.externaDica')}</span>}
        {(d.estado === 'pendente' || d.estado === 'respondida') && (
          <button type="button" className="btn btn-secondary btn-sm" disabled={ocupado} onClick={() => void agir(() => window.api.decisoes.encerrar(d.id))}>
            {t('decisoes.encerrar')}
          </button>
        )}
      </div>
    </article>
  )
}

function Campo({ rotulo, texto, mono }: { rotulo: MessageKey; texto: string; mono?: boolean }): React.ReactElement {
  return (
    <div className="dec-campo">
      <span className="dec-rotulo">{t(rotulo)}</span>
      <span className={`dec-texto ${mono ? 'mono' : ''}`}>{texto}</span>
    </div>
  )
}

function Sessoes({ itens }: { itens: SessaoObservada[] }): React.ReactElement {
  if (!itens.length) return <p className="empty-hint">{t('decisoes.vazio.sessoes')}</p>
  return (
    <>
      <p className="dec-aviso">{t('decisoes.semTelemetria')}</p>
      <div className="dec-tabela-rolagem">
        <table className="dec-tabela">
          <thead>
            <tr>
              <th>{t('decisoes.col.motor')}</th>
              <th>{t('decisoes.col.sessao')}</th>
              <th>{t('decisoes.col.origem')}</th>
              <th>{t('decisoes.col.estado')}</th>
              <th>{t('decisoes.col.pasta')}</th>
              <th>{t('decisoes.col.ultimo')}</th>
              <th>{t('decisoes.col.eventos')}</th>
            </tr>
          </thead>
          <tbody>
            {itens.map((s) => (
              <tr key={s.id}>
                <td>{s.motor}</td>
                <td className="mono" title={s.sessao}>
                  {curto(s.sessao)}
                </td>
                <td>
                  {t(k(`decisoes.origemSessao.${s.origem}`))} · {s.fonte}
                </td>
                <td>
                  <span className={`dec-selo estado-${s.estado}`}>{t(k(`decisoes.sessao.${s.estado}`))}</span>
                  {s.estado !== s.estadoObservado && <span className="dec-dica"> {t('decisoes.observadoDif', { estado: t(k(`decisoes.sessao.${s.estadoObservado}`)) })}</span>}
                  {s.subagentesAtivos > 0 && <span className="dec-dica"> {t('decisoes.subagentes', { count: s.subagentesAtivos })}</span>}
                </td>
                <td className="dec-texto">{s.workspace ?? ''}</td>
                <td>
                  {s.ultimoEventoTipo} <time className="dec-dica">{quando(s.ultimoEventoEm)}</time>
                </td>
                <td>{s.eventos}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

function Resultados({ itens }: { itens: ResultadoParaInterface[] }): React.ReactElement {
  if (!itens.length) return <p className="empty-hint">{t('decisoes.vazio.resultados')}</p>
  return (
    <div className="dec-tabela-rolagem">
      <table className="dec-tabela">
        <thead>
          <tr>
            <th>{t('decisoes.col.resultado')}</th>
            <th>{t('decisoes.col.origem')}</th>
            <th>{t('decisoes.tarefa')}</th>
            <th>{t('decisoes.col.validacao')}</th>
            <th>{t('decisoes.col.integracao')}</th>
            <th>{t('decisoes.col.ref')}</th>
          </tr>
        </thead>
        <tbody>
          {itens.map((r) => (
            <tr key={r.id}>
              <td className="mono" title={r.resultado}>
                {r.resultado.slice(0, 12)}
              </td>
              <td title={r.sessao}>
                {r.motor} · {curto(r.sessao)}
              </td>
              <td className="dec-texto">{r.tarefa ?? ''}</td>
              <td>{r.validacao && <span className={`dec-selo validacao-${r.validacao}`}>{t(k(`decisoes.validacao.${r.validacao}`))}</span>}</td>
              <td>
                {r.integracao && <span className={`dec-selo integracao-${r.integracao}`}>{t(k(`decisoes.integracao.${r.integracao}`))}</span>}
                {r.refResultado && r.integracao && r.integracao !== 'aplicado' && <span className="dec-dica"> {t('decisoes.recuperavel', { ref: r.refResultado })}</span>}
              </td>
              <td className="mono dec-texto">{r.refResultado ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Credenciais(): React.ReactElement {
  const api = window.api.decisoes
  const [ativas, setAtivas] = useState<boolean | null>(null)
  const [cfg, setCfg] = useState<ConfiguracaoDaCentral | null>(null)
  const [erro, setErro] = useState('')

  useEffect(() => {
    void api.credenciais().then(
      (r) => setAtivas(r.ativas),
      () => setAtivas(null)
    )
  }, [api])

  async function agir(f: () => Promise<void>): Promise<void> {
    setErro('')
    try {
      await f()
    } catch (e) {
      setErro((e as Error).message)
    }
  }

  return (
    <section className="dec-cred">
      <h3>{t('decisoes.cred.titulo')}</h3>
      <p>{ativas ? t('decisoes.cred.ativas') : t('decisoes.cred.inativas')}</p>
      <p className="dec-aviso">{t('decisoes.cred.nota')}</p>
      <div className="dec-acoes">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() =>
            void agir(async () => {
              setCfg(await api.ativarCredenciais())
              setAtivas(true)
            })
          }
        >
          {t('decisoes.cred.ativar')}
        </button>
        {ativas && (
          <button
            type="button"
            className="btn btn-danger btn-sm"
            onClick={() =>
              void agir(async () => {
                await api.revogarCredenciais()
                setCfg(null)
                setAtivas(false)
              })
            }
          >
            {t('decisoes.cred.revogar')}
          </button>
        )}
        <span className="dec-dica">{t('decisoes.cred.soLocal')}</span>
      </div>
      {erro && <p className="dec-erro">{erro}</p>}
      {cfg && (
        <>
          <Trecho rotulo="decisoes.cred.config" texto={cfg.config} />
          <Trecho rotulo="decisoes.cred.cli" texto={cfg.cli} />
          <Trecho rotulo="decisoes.cred.claude" texto={cfg.trechoClaude} />
          <Trecho rotulo="decisoes.cred.codex" texto={cfg.trechoCodex} />
        </>
      )}
    </section>
  )
}

function Trecho({ rotulo, texto }: { rotulo: MessageKey; texto: string }): React.ReactElement {
  const [copiado, setCopiado] = useState(false)
  return (
    <div className="dec-trecho">
      <div className="dec-trecho-topo">
        <span className="dec-rotulo">{t(rotulo)}</span>
        <button
          type="button"
          className="btn btn-link btn-sm"
          onClick={() =>
            void navigator.clipboard?.writeText(texto).then(() => {
              setCopiado(true)
              setTimeout(() => setCopiado(false), 1500)
            })
          }
        >
          {copiado ? t('decisoes.copiado') : t('decisoes.copiar')}
        </button>
      </div>
      <pre>{texto}</pre>
    </div>
  )
}
