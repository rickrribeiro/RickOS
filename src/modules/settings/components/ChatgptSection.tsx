import React, { useEffect, useMemo, useState } from 'react'
import type { EstadoChatgpt, MetaExecucaoChatgpt, ModeloChatgpt } from '../../../../shared/chatgpt'
import { openExternal } from '../../links/publico'
import { fmtNumber, t } from '../../../i18n'
import { emSegundoPlano } from '../../../utils/segundoPlano'

type Run = MetaExecucaoChatgpt & { texto: string }

const USO = 'https://chatgpt.com/settings/usage'
const ESFORCOS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max']

/** O retorno do login vai para 127.0.0.1: só dá para conectar no computador onde o servidor roda. */
const nesteComputador = (): boolean => !!window.desktop || ['127.0.0.1', 'localhost', '[::1]'].includes(window.location.hostname)

function lerAviso(): boolean {
  try {
    return localStorage.getItem('chatgpt.avisoPlanoVisto') === '1'
  } catch {
    return false
  }
}

/**
 * Sign in with ChatGPT — prova de conceito. Conectar/desconectar, modelos da conta, uma mensagem
 * direta à Responses API com streaming e os metadados da execução. Nenhum token chega aqui.
 */
export function ChatgptSection(): React.ReactElement {
  const [estado, setEstado] = useState<EstadoChatgpt | null>(null)
  const [modelos, setModelos] = useState<ModeloChatgpt[] | null>(null)
  const [modelo, setModelo] = useState('')
  const [effort, setEffort] = useState('')
  const [verbosity, setVerbosity] = useState<'' | 'low' | 'medium' | 'high'>('')
  const [prompt, setPrompt] = useState('')
  const [runs, setRuns] = useState<Run[]>([])
  const [erro, setErro] = useState<string | null>(null)
  const [avisoVisto, setAvisoVisto] = useState(lerAviso)

  useEffect(() => {
    emSegundoPlano(window.api.chatgpt.estado().then(setEstado))
    emSegundoPlano(window.api.chatgpt.execucoes().then(setRuns))
    const a = window.api.chatgpt.onEstado(setEstado)
    const b = window.api.chatgpt.onRun((r) => setRuns((xs) => [r, ...xs.filter((x) => x.runId !== r.runId)]))
    const c = window.api.chatgpt.onDelta((d) => setRuns((xs) => xs.map((x) => (x.runId === d.runId ? { ...x, texto: x.texto + d.texto } : x))))
    return () => {
      a()
      b()
      c()
    }
  }, [])

  const acao = async (fn: () => Promise<unknown>): Promise<void> => {
    setErro(null)
    try {
      await fn()
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    }
  }

  const sel = modelos?.find((m) => m.slug === modelo) ?? null
  const esforcos = sel?.esforcos?.length ? sel.esforcos : ESFORCOS
  const rodando = runs.find((r) => r.status === 'running') ?? null
  const ultimo = runs[0] ?? null
  const podeUsar = !!estado?.conectado && estado.planoAutorizado

  const meta = useMemo(() => {
    if (!ultimo) return []
    const tk = ultimo.tokens
    return [
      [t('cgpt.meta.status'), ultimo.status],
      [t('cgpt.meta.modeloPedido'), ultimo.modeloSolicitado],
      [t('cgpt.meta.modeloEfetivo'), ultimo.modeloEfetivo ?? '—'],
      [t('cgpt.meta.effort'), ultimo.effort ?? t('cgpt.naoEnviado')],
      [t('cgpt.meta.duracao'), ultimo.duracaoMs != null ? `${fmtNumber(Math.round(ultimo.duracaoMs / 100) / 10)} s` : '—'],
      [t('cgpt.meta.tokens'), tk ? `${fmtNumber(tk.entrada)} / ${fmtNumber(tk.saida)} · ${t('cgpt.meta.raciocinio')} ${tk.raciocinio == null ? t('cgpt.naoInformado') : fmtNumber(tk.raciocinio)} · cache ${fmtNumber(tk.cache)}` : '—'],
      [t('cgpt.meta.ids'), [ultimo.respostaId, ultimo.requestId].filter(Boolean).join(' · ') || '—'],
      ...(ultimo.erro ? [[t('cgpt.meta.erro'), [ultimo.erro.codigo, ultimo.erro.param, ultimo.erro.mensagem].filter(Boolean).join(' · ')]] : [])
    ] as [string, string][]
  }, [ultimo])

  return (
    <div className="settings-card cgpt">
      <p className="hint">{t('cgpt.intro')}</p>
      {erro && <p className="cgpt-erro">{erro}</p>}
      {estado?.erro && <p className="cgpt-erro">{estado.erro}</p>}

      {estado?.formatoAntigo && (
        <div className="cgpt-aviso">
          <p>{t('cgpt.formatoAntigo')}</p>
          <button className="btn btn-secondary btn-sm" onClick={() => acao(() => window.api.chatgpt.desconectar())}>{t('cgpt.desconectar')}</button>
        </div>
      )}
      {!estado?.conectado ? (
        <div className="cgpt-linha">
          {estado?.conectando ? (
            <>
              <span className="hint">{t('cgpt.aguardandoNavegador')}</span>
              <button className="btn btn-secondary btn-sm" onClick={() => acao(() => window.api.chatgpt.cancelarConexao())}>{t('cgpt.cancelar')}</button>
            </>
          ) : nesteComputador() ? (
            <button
              className="btn btn-primary"
              onClick={() =>
                acao(async () => {
                  const { url } = await window.api.chatgpt.conectar()
                  openExternal(url)
                })
              }
            >
              {t('cgpt.continuar')}
            </button>
          ) : (
            <span className="hint">{t('cgpt.soNoComputador')}</span>
          )}
        </div>
      ) : (
        <>
          {!avisoVisto && (
            <div className="cgpt-aviso">
              <strong>{t('cgpt.avisoTitulo')}</strong>
              <p>{t('cgpt.avisoTexto')}</p>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  try {
                    localStorage.setItem('chatgpt.avisoPlanoVisto', '1')
                  } catch {
                    /* sem armazenamento: aparece de novo */
                  }
                  setAvisoVisto(true)
                }}
              >
                {t('cgpt.entendi')}
              </button>
            </div>
          )}
          <div className="cgpt-linha">
            <span>
              {t('cgpt.conectadoComo', { email: estado.email ?? '—' })} · {estado.planoAutorizado ? t('cgpt.planoOk') : t('cgpt.planoNao')}
            </span>
            <a className="md-link" style={{ cursor: 'pointer' }} onClick={() => openExternal(USO)}>{t('cgpt.gerenciarUso')}</a>
            <button className="btn btn-secondary btn-sm" onClick={() => acao(() => window.api.chatgpt.desconectar().then(() => setModelos(null)))}>{t('cgpt.desconectar')}</button>
          </div>
        </>
      )}

      {podeUsar && (
        <section className="cgpt-teste">
          <h4>{t('cgpt.testeTitulo')}</h4>
          <div className="cgpt-linha">
            <button className="btn btn-secondary btn-sm" onClick={() => acao(async () => setModelos(await window.api.chatgpt.modelos()))}>{modelos ? t('cgpt.recarregarModelos') : t('cgpt.carregarModelos')}</button>
            {modelos && (
              <select value={modelo} onChange={(e) => setModelo(e.target.value)} aria-label={t('cgpt.modelo')}>
                <option value="">{t('cgpt.escolhaModelo')}</option>
                {modelos.map((m) => (
                  <option key={m.slug} value={m.slug}>
                    {m.nome}
                  </option>
                ))}
              </select>
            )}
            {modelos && (
              <select value={verbosity} onChange={(e) => setVerbosity(e.target.value as '' | 'low' | 'medium' | 'high')} aria-label={t('cgpt.verbosity')}>
                <option value="">{t('cgpt.verbosityPadrao')}</option>
                <option value="low">verbosity: low</option>
                <option value="medium">verbosity: medium</option>
                <option value="high">verbosity: high</option>
              </select>
            )}
            {modelos && (
              <select value={effort} onChange={(e) => setEffort(e.target.value)} aria-label={t('cgpt.effort')}>
                <option value="">{t('cgpt.effortPadrao')}</option>
                {esforcos.map((x) => (
                  <option key={x} value={x}>
                    {x}
                  </option>
                ))}
              </select>
            )}
          </div>
          {modelos && sel && <p className="hint">{sel.esforcos ? t('cgpt.esforcosDaConta', { lista: sel.esforcos.join(', ') }) : t('cgpt.esforcosNaoInformados')}</p>}
          <textarea className="cgpt-prompt" rows={4} placeholder={t('cgpt.promptPlaceholder')} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
          <div className="cgpt-linha">
            <button className="btn btn-primary btn-sm" disabled={!modelo || !prompt.trim() || !!rodando} onClick={() => acao(() => window.api.chatgpt.testar({ modelo, effort: effort || null, prompt, verbosity: verbosity || null }))}>{t('cgpt.enviar')}</button>
            {rodando && <button className="btn btn-secondary btn-sm" onClick={() => acao(() => window.api.chatgpt.cancelar(rodando.runId))}>{t('cgpt.cancelar')}</button>}
            <span className="hint">{t('cgpt.usandoPlano')}</span>
          </div>
          {ultimo && (
            <>
              <pre className="cgpt-saida" aria-live="polite">{ultimo.texto || (ultimo.status === 'running' ? '…' : '')}</pre>
              <table className="cgpt-meta">
                <tbody>
                  {meta.map(([k, v]) => (
                    <tr key={k}>
                      <th>{k}</th>
                      <td>{v}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </section>
      )}
    </div>
  )
}
