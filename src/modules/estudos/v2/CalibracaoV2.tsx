import React, { useCallback, useEffect, useState } from 'react'
import type { EstadoCalibracaoV2, SaidaCalibracaoPublica } from '../../../../shared/calibracaoInicial'
import type { PainelV2 } from '../../../../shared/estudosV2'
import { t } from '../../../i18n'
import { renderMarkdown } from '../markdown'

type Acao = (fn: () => Promise<unknown>) => Promise<void>

/**
 * Ponto de partida, antes da primeira geração do currículo (calibração inicial). O portão sem IA
 * só RECOMENDA: "Gerar a formação" e "Calibrar" ficam sempre disponíveis. A calibração é proposta
 * até o estudante confirmar; falha/cancelamento nunca impede gerar a partir do briefing.
 */
export function PontoDePartidaV2({ painel, acao }: { painel: PainelV2; acao: Acao }): React.ReactElement {
  const topicId = painel.topico.id
  const [e, setE] = useState<EstadoCalibracaoV2 | null>(null)
  const [rascunho, setRascunho] = useState<Record<string, string>>({})
  const carregar = useCallback(() => {
    window.api.estudos.v2Calibracao(topicId).then(setE).catch(() => setE(null))
  }, [topicId])
  useEffect(() => {
    carregar()
    const a = window.api.estudos.onV2Ia((p) => p.topicId === topicId && p.operation === 'calibracao' && carregar())
    const b = window.api.estudos.onUpdated((p) => p.kind === 'v2' && p.topicId === topicId && carregar())
    return () => {
      a()
      b()
    }
  }, [topicId, carregar])
  if (!e) return <span className="mp-dica">…</span>

  const s = e.sessao
  const rec = e.portao.recomendacao
  const gerar = (): Promise<void> =>
    acao(async () => {
      if (!e.calibracao) await window.api.estudos.v2SemCalibracao(topicId, rec === 'ensino-direto' ? 'nao-necessaria' : 'pulada')
      await window.api.estudos.v2GerarCurriculo(topicId, false)
    })
  const calibrar = (): Promise<void> => acao(() => window.api.estudos.v2CalibrarIniciar(topicId)).then(carregar)
  // com proposta pendente, a decisão é na própria proposta (usar ou descartar): nada de descartá-la sem querer
  const ocupado = s?.fase === 'planejando' || s?.fase === 'interpretando' || s?.fase === 'proposta'

  return (
    <div className="mp-ponto">
      <h3>{t('mp.cal.titulo')}</h3>
      <p className="mp-dica">{t(`mp.cal.motivo.${e.portao.motivo}` as 'mp.cal.motivo.basico')}</p>
      {e.calibracao && <ResumoCalibracao status={e.calibracao.status} resumo={e.calibracao.pontoDePartida?.resumo ?? null} />}

      {!ocupado && (
        <div className="mp-acoes">
          <button className={`btn btn-sm ${rec === 'calibrar' && !s ? 'btn-secondary' : 'btn-primary'}`} onClick={gerar}>
            {t('mp.cal.gerar')}
          </button>
          {!e.calibracao && (!s || s.fase === 'falhou' || s.fase === 'obsoleta') && (
            <button className={`btn btn-sm ${rec === 'calibrar' ? 'btn-primary' : 'btn-secondary'}`} onClick={calibrar}>
              {s?.fase === 'falhou' ? t('mp.cal.tentarDeNovo') : t('mp.cal.calibrar')}
            </button>
          )}
        </div>
      )}
      <p className="mp-dica">{t('mp.cal.opcional')}</p>

      {s && (
        <div className="mp-cal-sessao">
          {s.fase === 'planejando' && <Rodando texto={t('mp.cal.planejando')} onCancelar={() => acao(() => window.api.estudos.v2CalibrarDescartar(topicId, s.uid))} />}
          {s.fase === 'interpretando' && <Rodando texto={t('mp.cal.interpretando')} onCancelar={() => acao(() => window.api.estudos.v2CalibrarDescartar(topicId, s.uid))} />}
          {s.fase === 'falhou' && <p className="mp-erro">{t('mp.cal.falhou', { erro: s.erro ?? '' })}</p>}
          {s.fase === 'obsoleta' && <p className="mp-aviso">{t('mp.cal.obsoleta')}</p>}

          {s.fase === 'sondando' && s.plano && (
            <>
              <p className="mp-dica">{t('mp.cal.sondasIntro', { count: s.plano.sondas.length, min: s.plano.sondas.reduce((a, x) => a + x.tempoEstimadoMin, 0) })}</p>
              {s.erro && <p className="mp-erro">{t('mp.cal.falhou', { erro: s.erro })}</p>}
              {s.plano.sondas.map((x) => {
                const r = s.respostas.find((y) => y.sondaId === x.id)
                return (
                  <div key={x.id} className="mp-cal-sonda">
                    <div className="mp-md">{renderMarkdown(x.enunciadoMarkdown)}</div>
                    <span className="mp-dica">{t('mp.cal.tempo', { min: x.tempoEstimadoMin })}</span>
                    {r && <p className="mp-dica">{r.status === 'respondida' ? t('mp.cal.respondida') : r.status === 'pulada' ? t('mp.cal.pulada') : t('mp.cal.indisponivel')}</p>}
                    <textarea rows={3} value={rascunho[x.id] ?? (r?.status === 'respondida' ? r.resposta ?? '' : '')} onChange={(ev) => setRascunho({ ...rascunho, [x.id]: ev.target.value })} placeholder={t('mp.cal.placeholder')} />
                    <div className="mp-acoes">
                      <button className="btn btn-secondary btn-sm" disabled={!(rascunho[x.id] ?? '').trim()} onClick={() => acao(() => window.api.estudos.v2CalibrarResponder(topicId, s.uid, x.id, 'respondida', rascunho[x.id] ?? ''))}>
                        {t('mp.cal.salvarResposta')}
                      </button>
                      <button className="btn btn-link btn-sm" onClick={() => acao(() => window.api.estudos.v2CalibrarResponder(topicId, s.uid, x.id, 'pulada', null))}>{t('mp.cal.pular')}</button>
                      <button className="btn btn-link btn-sm" onClick={() => acao(() => window.api.estudos.v2CalibrarResponder(topicId, s.uid, x.id, 'indisponivel', null))}>{t('mp.cal.semRecurso')}</button>
                    </div>
                  </div>
                )
              })}
              <div className="mp-acoes">
                <button className="btn btn-primary btn-sm" onClick={() => acao(() => window.api.estudos.v2CalibrarEnviar(topicId, s.uid))}>{t('mp.cal.enviar')}</button>
                <button className="btn btn-link btn-sm" onClick={() => acao(() => window.api.estudos.v2CalibrarDescartar(topicId, s.uid))}>{t('mp.cal.descartar')}</button>
              </div>
            </>
          )}

          {s.fase === 'proposta' && s.proposta && (
            <>
              <Proposta saida={s.proposta.saida} origem={s.proposta.origem} />
              <div className="mp-acoes">
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() =>
                    acao(async () => {
                      await window.api.estudos.v2CalibrarConfirmar(topicId, s.uid)
                      await window.api.estudos.v2GerarCurriculo(topicId, false)
                    })
                  }
                >
                  {t('mp.cal.confirmarEGerar')}
                </button>
                <button className="btn btn-secondary btn-sm" onClick={() => acao(() => window.api.estudos.v2CalibrarConfirmar(topicId, s.uid))}>{t('mp.cal.confirmar')}</button>
                <button className="btn btn-link btn-sm" onClick={() => acao(() => window.api.estudos.v2CalibrarDescartar(topicId, s.uid))}>{t('mp.cal.descartar')}</button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}

function Rodando({ texto, onCancelar }: { texto: string; onCancelar: () => void }): React.ReactElement {
  return (
    <div className="mp-status">
      <span className="mp-spin" aria-hidden /> {texto}
      <button className="btn btn-secondary btn-sm" onClick={onCancelar}>{t('mp.cancelarGeracao')}</button>
    </div>
  )
}

function ResumoCalibracao({ status, resumo }: { status: string; resumo: string | null }): React.ReactElement {
  return (
    <p className="mp-aviso">
      {t(`mp.ab.cal.${status}` as 'mp.ab.cal.pulada')}
      {resumo ? ` ${resumo}` : ''}
    </p>
  )
}

/** O que vai para o arquiteto se o estudante confirmar (nada é domínio). */
function Proposta({ saida, origem }: { saida: SaidaCalibracaoPublica; origem: string }): React.ReactElement {
  return (
    <div className="mp-cal-proposta">
      <strong>{t('mp.cal.propostaTitulo')}</strong>
      <p>{saida.pontoDePartida.resumo}</p>
      {saida.pontoDePartida.porArea.length > 0 && (
        <ul>
          {saida.pontoDePartida.porArea.map((a, i) => (
            <li key={i}>
              <strong>{a.area}</strong> <span className="mp-dica">({t(`mp.cal.sit.${a.situacao}` as 'mp.cal.sit.declarado')})</span>: {a.consequenciaPedagogica}
            </li>
          ))}
        </ul>
      )}
      {saida.evidencias.length > 0 && (
        <>
          <span className="mp-dica">{t('mp.cal.evidencias')}</span>
          <ul>
            {saida.evidencias.map((x, i) => (
              <li key={i}>
                {x.observacao} <span className="mp-dica">· {t(`mp.cal.nat.${x.natureza}` as 'mp.cal.nat.declaracao')} · {t(`mp.cal.forca.${x.forca}` as 'mp.cal.forca.fraca')} · «{x.trechoLiteral}» · {x.limites}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {saida.hipotesesDeTrabalho.length > 0 && <Lista titulo={t('mp.cal.hipoteses')} itens={saida.hipotesesDeTrabalho} />}
      {saida.ausencias.length > 0 && <Lista titulo={t('mp.cal.ausencias')} itens={saida.ausencias} />}
      {saida.incertezas.length > 0 && <Lista titulo={t('mp.cal.incertezas')} itens={saida.incertezas.map((x) => x.descricao)} />}
      <p className="mp-dica">{origem === 'sistema' ? t('mp.cal.semInterpretacao') : t('mp.cal.naoDominio')}</p>
    </div>
  )
}

function Lista({ titulo, itens }: { titulo: string; itens: string[] }): React.ReactElement {
  return (
    <>
      <span className="mp-dica">{titulo}</span>
      <ul>
        {itens.map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ul>
    </>
  )
}
