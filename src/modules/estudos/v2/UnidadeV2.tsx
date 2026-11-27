import React, { useEffect, useRef, useState } from 'react'
import type { ArtefatoVisivelV2, PainelV2, TarefaVisivelV2, UnidadePainelV2 } from '../../../../shared/estudosV2'
import { t } from '../../../i18n'
import { renderMarkdown } from '../markdown'
import { StatusRun } from './FormacaoV2'

type Acao = (fn: () => Promise<unknown>) => Promise<void>

/** Unidade: aula (leitura), diagnóstico (tarefas com parte reservada só depois da tentativa) ou workshop (F7). */
export function UnidadeV2({ topicId, unidade, painel, acao, onVoltar }: { topicId: number; unidade: UnidadePainelV2; painel: PainelV2; acao: Acao; onVoltar: () => void }): React.ReactElement {
  const [artefato, setArtefato] = useState<ArtefatoVisivelV2 | null>(null)
  const [versoes, setVersoes] = useState<{ id: number; version: number; createdAt: string; atual: boolean }[]>([])
  const [verId, setVerId] = useState<number | null>(null)
  const [pedido, setPedido] = useState('')
  const topo = useRef<HTMLElement>(null)
  // celular: a unidade substitui a lista; começa a leitura no topo da unidade
  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 900) topo.current?.scrollIntoView({ block: 'start' })
  }, [unidade.uid])
  const kind = unidade.tipo === 'aula' ? 'aula' : unidade.tipo
  const spec = painel.ativa?.conteudo.fases.flatMap((f) => f.unidades).find((u) => u.id === unidade.localId)
  // runs desta unidade (a chave lógica leva o uid estável): o mais recente decide o aviso
  const chave = `${unidade.tipo === 'aula' ? 'aula' : 'diagnostico'}:${unidade.uid}`
  const ultimo = painel.runs.find((r) => r.requestKey === chave) ?? null
  const emCurso = ultimo?.status === 'running' ? ultimo : null
  const run = ultimo && ultimo.status !== 'ok' ? ultimo : null

  useEffect(() => {
    window.api.estudos.v2Versoes(unidade.uid, kind).then((v) => {
      setVersoes(v)
      const alvo = verId ?? unidade.materialAtual?.id ?? null
      if (alvo) window.api.estudos.v2Abrir(alvo).then(setArtefato)
      else setArtefato(null)
    })
  }, [unidade.uid, unidade.materialAtual?.id, unidade.versoes, verId]) // eslint-disable-line react-hooks/exhaustive-deps

  const gerar = (forcarNova: boolean): Promise<void> =>
    acao(() => (unidade.tipo === 'aula' ? window.api.estudos.v2GerarAula(topicId, unidade.uid, { forcarNova, pedido: pedido || null }) : window.api.estudos.v2GerarDiagnostico(topicId, unidade.uid, { forcarNova, pedido: pedido || null })))
  const novaPendente = versoes.length > 1 && versoes[0] && !versoes[0].atual

  return (
    <article className="mp-unidade" ref={topo}>
      <button className="btn btn-secondary btn-sm mp-voltar" onClick={onVoltar}>{t('mp.voltarLista')}</button>
      <header className="mp-unidade-cab">
        <span className={`mp-tipo mp-tipo-${unidade.tipo}`}>{t(`mp.tipoU.${unidade.tipo}` as 'mp.tipoU.aula')}</span>
        <h2>
          {unidade.localId} · {unidade.titulo}
        </h2>
        <p className="mp-pergunta">{unidade.perguntaCentral}</p>
        {unidade.preRequisitos.length > 0 && <p className="mp-aviso">{t('mp.preRequisito', { ids: unidade.preRequisitos.join(', ') })}</p>}
      </header>

      {unidade.tipo === 'workshop' && (
        <div className="mp-bloco">
          <p className="mp-aviso">{t('mp.workshopPendente')}</p>
          {spec && (
            <>
              <h3>{t('mp.objetivos')}</h3>
              <ul>{spec.objetivos.map((o) => <li key={o}>{o}</li>)}</ul>
              <h3>{t('mp.atividade')}</h3>
              <p>{spec.atividade}</p>
            </>
          )}
        </div>
      )}

      {unidade.tipo !== 'workshop' && (
        <>
          {versoes.length > 0 && (
            <div className="mp-versoes">
              <select value={artefato?.id ?? ''} onChange={(e) => setVerId(Number(e.target.value))}>
                {versoes.map((v) => (
                  <option key={v.id} value={v.id}>
                    {t('mp.versao', { versao: v.version })}
                    {v.atual ? ` (${t('mp.versaoAtual')})` : ''}
                  </option>
                ))}
              </select>
              {artefato && !artefato.atual && (
                <button className="btn btn-secondary btn-sm" onClick={() => acao(() => window.api.estudos.v2Selecionar(artefato.id))}>
                  {t('mp.usarEstaVersao')}
                </button>
              )}
              {novaPendente && <span className="mp-aviso">{t('mp.novaVersaoPronta')}</span>}
            </div>
          )}
          <StatusRun run={emCurso ?? run} onCancelar={emCurso ? () => acao(() => window.api.estudos.v2Cancelar(emCurso.id)) : undefined} onTentar={() => gerar(true)} />
          {!emCurso && (
            <div className="mp-gerar">
              <input placeholder={unidade.tipo === 'aula' ? t('mp.pedidoAula') : t('mp.pedidoDiagnostico')} value={pedido} onChange={(e) => setPedido(e.target.value)} />
              <button className={`btn ${versoes.length ? 'btn-secondary' : 'btn-primary'} btn-sm`} onClick={() => gerar(versoes.length > 0)}>
                {versoes.length ? t('mp.gerarNovaVersao') : unidade.tipo === 'aula' ? t('mp.gerarAula') : t('mp.gerarDiagnostico')}
              </button>
            </div>
          )}
        </>
      )}

      {artefato?.markdown != null && (
        <div className="mp-aula">
          <p className="mp-aviso">{t('mp.semRevisaoTecnica')}</p>
          <div className="md-preview-pane mp-md">{renderMarkdown(artefato.markdown)}</div>
        </div>
      )}

      {artefato?.execucao && <Diagnostico artefato={artefato} onAtualizado={setArtefato} />}

      <footer className="mp-rodape">
        <button className="btn btn-secondary btn-sm" onClick={() => acao(() => window.api.estudos.v2Concluir(topicId, unidade.uid, !unidade.concluida))}>
          {unidade.concluida ? `✓ ${t('mp.desmarcarConcluida')}` : t('mp.marcarConcluida')}
        </button>
        <span className="mp-dica">{t('mp.conclusaoNaoEDominio')}</span>
      </footer>

      {unidade.criterios.length > 0 && (
        <details className="mp-criterios">
          <summary>{t('mp.criterios')}</summary>
          <ul>
            {unidade.criterios.map((c) => (
              <li key={c.uid}>
                <span className={`mp-sit mp-sit-${c.situacao}`}>{t(`mp.sit.${c.situacao}` as 'mp.sit.atende')}</span> {c.texto}
              </li>
            ))}
          </ul>
        </details>
      )}
    </article>
  )
}

function Diagnostico({ artefato, onAtualizado }: { artefato: ArtefatoVisivelV2; onAtualizado: (a: ArtefatoVisivelV2) => void }): React.ReactElement {
  const ex = artefato.execucao!
  return (
    <div className="mp-diag">
      <p className="mp-dica">{t('mp.diagnosticoIntro')}</p>
      <div className="md-preview-pane mp-md">{renderMarkdown(ex.apresentacaoMarkdown)}</div>
      {ex.tarefas.map((tf) => (
        <Tarefa key={tf.id} artefatoId={artefato.id} tarefa={tf} onAtualizado={onAtualizado} />
      ))}
      <div className="md-preview-pane mp-md">{renderMarkdown(ex.entregaMarkdown)}</div>
      {ex.orientacoesAposTentativaMarkdown && (
        <div className="mp-liberado">
          <h3>{t('mp.orientacoes')}</h3>
          <div className="md-preview-pane mp-md">{renderMarkdown(ex.orientacoesAposTentativaMarkdown)}</div>
        </div>
      )}
      {ex.pendencias.length > 0 && (
        <div className="mp-aviso">
          <strong>{t('mp.pendencias')}:</strong> {ex.pendencias.join(' · ')}
        </div>
      )}
    </div>
  )
}

function Tarefa({ artefatoId, tarefa, onAtualizado }: { artefatoId: number; tarefa: TarefaVisivelV2; onAtualizado: (a: ArtefatoVisivelV2) => void }): React.ReactElement {
  const [resposta, setResposta] = useState('')
  const [condicao, setCondicao] = useState<'independente' | 'com-apoio' | 'solucao-visivel'>('independente')
  const [auto, setAuto] = useState<'consegui' | 'parcial' | 'nao-consegui' | 'pulei' | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [chave] = useState(() => `${artefatoId}:${tarefa.id}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`)
  const feita = tarefa.tentativas.length > 0

  async function registrar(): Promise<void> {
    setErro(null)
    try {
      onAtualizado(await window.api.estudos.v2Tentativa({ artifactId: artefatoId, taskId: tarefa.id, answer: resposta, condicao, autoavaliacao: auto, idempotencyKey: chave }))
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <section className="mp-tarefa">
      <h3>{t('mp.tarefa', { id: tarefa.id })}</h3>
      <div className="md-preview-pane mp-md">{renderMarkdown(tarefa.enunciadoMarkdown)}</div>
      {tarefa.recursos.length > 0 && (
        <p className="mp-dica">
          {t('mp.recursos')}: {tarefa.recursos.join(' · ')}
        </p>
      )}
      {tarefa.requisitosExternos.length > 0 && (
        <p className="mp-aviso">
          {t('mp.requisitosExternos')}: {tarefa.requisitosExternos.join(' · ')}
        </p>
      )}
      {!feita ? (
        <div className="mp-resposta">
          <label>{t('mp.suaResposta')}</label>
          <textarea rows={4} value={resposta} onChange={(e) => setResposta(e.target.value)} />
          <div className="mp-opcoes">
            <label>{t('mp.condicao')}</label>
            <select value={condicao} onChange={(e) => setCondicao(e.target.value as typeof condicao)}>
              <option value="independente">{t('mp.cond.independente')}</option>
              <option value="com-apoio">{t('mp.cond.comApoio')}</option>
              <option value="solucao-visivel">{t('mp.cond.solucaoVisivel')}</option>
            </select>
            <label>{t('mp.autoavaliacao')}</label>
            <select value={auto ?? ''} onChange={(e) => setAuto((e.target.value || null) as typeof auto)}>
              <option value="">—</option>
              <option value="consegui">{t('mp.auto.consegui')}</option>
              <option value="parcial">{t('mp.auto.parcial')}</option>
              <option value="nao-consegui">{t('mp.auto.naoConsegui')}</option>
              <option value="pulei">{t('mp.auto.pulei')}</option>
            </select>
          </div>
          {erro && <p className="mp-erro">{erro}</p>}
          <button className="btn btn-primary btn-sm" onClick={registrar} disabled={!resposta.trim()}>
            {t('mp.registrar')}
          </button>
        </div>
      ) : (
        <div className="mp-liberado">
          <p className="mp-dica">✓ {t('mp.respostaRegistrada')}</p>
          <blockquote>{tarefa.tentativas[tarefa.tentativas.length - 1].answer}</blockquote>
          {tarefa.liberado && (
            <>
              {tarefa.liberado.apoios.length > 0 && (
                <>
                  <h4>{t('mp.apoios')}</h4>
                  <ul>{tarefa.liberado.apoios.map((a) => <li key={a}>{a}</li>)}</ul>
                </>
              )}
              <h4>{t('mp.guia')}</h4>
              <div className="md-preview-pane mp-md">{renderMarkdown(tarefa.liberado.guiaAvaliadorMarkdown)}</div>
            </>
          )}
        </div>
      )}
    </section>
  )
}
