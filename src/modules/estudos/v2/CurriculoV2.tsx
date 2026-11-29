import React, { useEffect, useState } from 'react'
import type { Curriculo, DiffV2, PainelV2, PropostaV2 } from '../../../../shared/estudosV2'
import { t } from '../../../i18n'
import { PontoDePartidaV2 } from './CalibracaoV2'
import { rodando, StatusRun } from './FormacaoV2'
import { definirEstrategiaPlanejamento, definirVersaoArquiteto, estrategiaPlanejamento, versaoArquiteto, type EstrategiaPlanejamento, type VersaoArquitetoUi } from './versaoPrompt'
import { PlanejamentoV2 } from './PlanejamentoV2'
import { agruparPropostas, resumoAprovacao, type ResumoAprovacao } from '../../../../shared/aprovacaoCurriculo'

type Acao = (fn: () => Promise<unknown>) => Promise<void>

/** Aba Currículo: gerar, revisar, decidir achados, pedir correção, ver diferenças, aprovar. */
export function CurriculoV2({ painel, acao }: { painel: PainelV2; acao: Acao }): React.ReactElement {
  const arq = rodando(painel, 'arquiteto')
  const [vp, setVp] = useState<VersaoArquitetoUi>(() => versaoArquiteto(painel.topico.id))
  const ultimoArq = painel.runs.find((r) => r.operation === 'arquiteto') ?? null
  // antes da primeira geração: ponto de partida (portão sem IA + calibração opcional)
  const primeira = !painel.ativa && !painel.propostas.length && !arq && !(ultimoArq && ultimoArq.status !== 'ok' && ultimoArq.status !== 'canceled')
  // estratégia: escolha explícita; o planejamento por fases só aparece quando a instância o habilita
  const [fasesHabilitado, setFasesHabilitado] = useState(false)
  const [estrategia, setEstrategia] = useState<EstrategiaPlanejamento>(() => estrategiaPlanejamento(painel.topico.id) ?? 'direto')
  useEffect(() => {
    let vivo = true
    window.api.estudos
      .v2Plano(painel.topico.id)
      .then((e) => {
        if (!vivo) return
        setFasesHabilitado(e.habilitado)
        if (e.plano?.status === 'ativo' && !estrategiaPlanejamento(painel.topico.id)) setEstrategia('fases')
      })
      .catch(() => vivo && setFasesHabilitado(false))
    return () => {
      vivo = false
    }
  }, [painel.topico.id])
  const porFases = fasesHabilitado && estrategia === 'fases'
  const escolher = (v: EstrategiaPlanejamento): void => {
    setEstrategia(v)
    definirEstrategiaPlanejamento(painel.topico.id, v)
  }
  return (
    <div className="mp-curriculo">
      {!painel.ativa && !painel.propostas.length && !primeira && !porFases && <p className="empty-hint">{t('mp.semCurriculo')}</p>}
      {primeira && <PontoDePartidaV2 painel={painel} acao={acao} />}
      {fasesHabilitado && (
        <fieldset className="mp-estrategia">
          <legend>{t('mp.estrategia.titulo')}</legend>
          <label>
            <input type="radio" name={`estrategia-${painel.topico.id}`} checked={estrategia === 'direto'} onChange={() => escolher('direto')} /> <strong>{t('mp.estrategia.direto')}</strong>
            <span className="mp-dica"> — {t('mp.estrategia.diretoDica')}</span>
          </label>
          <label>
            <input type="radio" name={`estrategia-${painel.topico.id}`} checked={estrategia === 'fases'} onChange={() => escolher('fases')} /> <strong>{t('mp.estrategia.fases')}</strong>
            <span className="mp-dica"> — {t('mp.estrategia.fasesDica')}</span>
          </label>
        </fieldset>
      )}
      {porFases && <PlanejamentoV2 painel={painel} acao={acao} />}
      {!porFases && (
      <>
      <div className="mp-gerar">
        {!arq && !primeira && (
          <button className={`btn ${painel.propostas.length || painel.ativa ? 'btn-secondary' : 'btn-primary'} btn-sm`} onClick={() => acao(() => window.api.estudos.v2GerarCurriculo(painel.topico.id, painel.propostas.length > 0 || !!painel.ativa, vp))}>
            {painel.propostas.length || painel.ativa ? t('mp.gerarOutroCurriculo') : t('mp.gerarCurriculo')}
          </button>
        )}
        <select value={painel.arquitetoPerfil} onChange={(e) => acao(() => window.api.estudos.v2SetArquitetoPerfil(painel.topico.id, e.target.value as 'sol' | 'astra'))} title={t('mp.perfilArquiteto')}>
          <option value="sol">{t('mp.perfilSol')}</option>
          <option value="astra">{t('mp.perfilAstra')}</option>
        </select>
        <select
          value={vp}
          onChange={(e) => {
            const v = e.target.value as VersaoArquitetoUi
            setVp(v)
            definirVersaoArquiteto(painel.topico.id, v)
          }}
          title={t('mp.versaoPromptArquiteto')}
          aria-label={t('mp.versaoPromptArquiteto')}
        >
          <option value="1.1">{t('mp.arquitetoV11')}</option>
          <option value="1.2">{t('mp.arquitetoV12')}</option>
          <option value="1.3">{t('mp.arquitetoV13')}</option>
        </select>
      </div>
      <StatusRun run={arq ?? (ultimoArq && ultimoArq.status !== 'ok' ? ultimoArq : null)} onCancelar={arq ? () => acao(() => window.api.estudos.v2Cancelar(arq.id)) : undefined} onTentar={() => acao(() => window.api.estudos.v2GerarCurriculo(painel.topico.id, true, vp))} nota={t('mp.segundoPlanoCurriculo')} />
      </>
      )}

      {(() => {
        // proposta do planejamento por fases em destaque; as demais continuam acessíveis, agrupadas à parte
        const { recomendada, demais } = agruparPropostas(painel.propostas)
        if (!recomendada) return painel.propostas.map((p) => <Proposta key={p.id} painel={painel} p={p} acao={acao} />)
        return (
          <>
            <Proposta key={recomendada.id} painel={painel} p={recomendada} acao={acao} recomendada />
            {demais.length > 0 && (
              <details className="mp-bloco mp-propostas-anteriores">
                <summary>{t('mp.propostasAnteriores', { n: demais.length })}</summary>
                <p className="mp-dica">{t('mp.propostasAnterioresDica')}</p>
                {demais.map((p) => <Proposta key={p.id} painel={painel} p={p} acao={acao} />)}
              </details>
            )}
          </>
        )
      })()}

      {painel.ativa && (
        <section className="mp-bloco">
          <h3>
            {t('mp.ativa', { versao: painel.ativa.version })}
            {painel.ativa.approvedUnreviewed && <span className="mp-sit mp-sit-nao-verificavel"> {t('mp.naoRevisada')}</span>}
          </h3>
          <ArvoreCurriculo c={painel.ativa.conteudo} />
          <EditarJson curriculumId={painel.ativa.id} conteudo={painel.ativa.conteudo} acao={acao} />
        </section>
      )}

      {painel.historico.length > 0 && (
        <details className="mp-bloco">
          <summary>{t('mp.historico')}</summary>
          <ul className="mp-historico">
            {painel.historico.map((v) => (
              <li key={v.id}>
                v{v.version} · {t(`mp.status.${v.status}` as 'mp.status.aprovado')} · {t(`mp.origem.${v.origin}` as 'mp.origem.arquiteto')}
                {v.reason ? ` · ${v.reason}` : ''} · {v.createdAt.slice(0, 16).replace('T', ' ')}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

function Proposta({ painel, p, acao, recomendada = false }: { painel: PainelV2; p: PropostaV2; acao: Acao; recomendada?: boolean }): React.ReactElement {
  const [diff, setDiff] = useState<DiffV2 | null | undefined>(undefined)
  const [confirmando, setConfirmando] = useState<{ resumo: ResumoAprovacao; semRevisao: boolean } | null>(null)
  const [notas, setNotas] = useState<Record<number, string>>({})
  const rev = painel.runs.find((r) => r.requestKey === `revisor:${p.uid}`) ?? null
  const cor = painel.runs.find((r) => r.requestKey === `correcao:${p.uid}`) ?? null
  const aceitos = p.achados.filter((a) => a.status === 'aceito').length
  const bloqueante = p.achados.some((a) => a.severity === 'bloqueante' && a.status !== 'recusado')
  const impedido = cor?.status === 'ok' && !cor.resultUid ? (JSON.parse(cor.validation ?? '{}') as { extra?: { pendencias?: { motivo: string; decisaoNecessaria: string }[] } }).extra?.pendencias ?? [] : []

  // aprovar sempre passa por uma confirmação explícita do que está sendo aprovado, presa a esta versão exata
  function pedirAprovacao(semRevisao: boolean): void {
    setConfirmando({ resumo: resumoAprovacao(painel.topico.nome, p, painel.propostas, painel.ativa), semRevisao })
  }
  async function confirmar(): Promise<void> {
    if (!confirmando) return
    const { resumo, semRevisao } = confirmando
    setConfirmando(null)
    await acao(() => window.api.estudos.v2Aprovar(painel.topico.id, resumo.confirmacao.curriculumId, painel.ativa?.id ?? null, semRevisao, { uid: resumo.confirmacao.uid, versao: resumo.confirmacao.versao }))
  }

  return (
    <section className={`mp-bloco mp-proposta${recomendada ? ' mp-proposta-recomendada' : ''}`}>
      {recomendada && <p className="mp-selo-recomendada">{t('mp.recomendada')}</p>}
      <h3>
        {t('mp.proposta', { versao: p.version })} · <span className="mp-dica">{t(`mp.origem.${p.origin}` as 'mp.origem.arquiteto')}</span>
      </h3>
      {p.revisao ? (
        <p>
          <strong>{t('mp.veredito', { veredito: t(`mp.veredito.${p.revisao.verdict}` as 'mp.veredito.revisar') })}</strong>
          <br />
          <span className="mp-dica">{t('mp.revisaoNaoEAprovacao')}</span>
        </p>
      ) : (
        <p className="mp-aviso">{p.revisaoDesatualizada ? t('mp.revisaoDesatualizada') : t('mp.revisaoPendente')}</p>
      )}
      <StatusRun run={rev && rev.status !== 'ok' ? rev : null} onCancelar={rev?.status === 'running' ? () => acao(() => window.api.estudos.v2Cancelar(rev.id)) : undefined} onTentar={() => acao(() => window.api.estudos.v2Revisar(p.id, true))} />
      {!p.revisao && rev?.status !== 'running' && (
        <button className="btn btn-secondary btn-sm" onClick={() => acao(() => window.api.estudos.v2Revisar(p.id))}>
          {t('mp.revisar')}
        </button>
      )}

      {p.revisao && (
        <div className="mp-achados">
          <h4>{t('mp.achados')}</h4>
          {!p.achados.length && <p className="mp-dica">{t('mp.semAchados')}</p>}
          {p.achados.map((a) => (
            <div key={a.id} className={`mp-achado sev-${a.severity}`}>
              <div className="mp-achado-cab">
                <span className={`mp-sev mp-sev-${a.severity}`}>{a.severity}</span>
                <strong>{a.findingId}</strong> · {a.category} · <em>{t(`mp.status.${a.status}` as 'mp.status.pendente')}</em>
              </div>
              <p>{a.payload.impacto}</p>
              <p className="mp-dica">{a.payload.proposta}</p>
              {a.payload.unidadesAfetadas.length > 0 && <p className="mp-dica">{a.payload.unidadesAfetadas.join(', ')}</p>}
              {(a.status === 'pendente' || a.status === 'aceito' || a.status === 'recusado') && (
                <div className="mp-achado-acoes">
                  {a.status === 'pendente' ? (
                    <>
                      <input placeholder={t('mp.notaAchado')} value={notas[a.id] ?? ''} onChange={(e) => setNotas({ ...notas, [a.id]: e.target.value })} />
                      <button className="btn btn-primary btn-sm" onClick={() => acao(() => window.api.estudos.v2DecidirAchado(a.id, 'aceito', notas[a.id] ?? null))}>{t('mp.aceitar')}</button>
                      <button className="btn btn-secondary btn-sm" onClick={() => acao(() => window.api.estudos.v2DecidirAchado(a.id, 'recusado', null))}>{t('mp.recusar')}</button>
                    </>
                  ) : (
                    <button className="btn btn-secondary btn-sm" onClick={() => acao(() => window.api.estudos.v2DecidirAchado(a.id, 'pendente', null))}>{t('mp.desfazer')}</button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {impedido.length > 0 && (
        <div className="mp-aviso">
          {t('mp.impedido')}
          <ul>{impedido.map((x) => <li key={x.motivo}>{x.motivo} — {x.decisaoNecessaria}</li>)}</ul>
        </div>
      )}
      <StatusRun run={cor && cor.status !== 'ok' ? cor : null} onCancelar={cor?.status === 'running' ? () => acao(() => window.api.estudos.v2Cancelar(cor.id)) : undefined} onTentar={() => acao(() => window.api.estudos.v2Corrigir(p.id))} />

      {p.revisionMeta?.mudancas && p.revisionMeta.mudancas.length > 0 && (
        <details>
          <summary>{t('mp.mudancas')}</summary>
          <ul>{p.revisionMeta.mudancas.map((m, i) => <li key={i}>{m.achadosAceitosIds.join(', ')}: {m.descricao}</li>)}</ul>
        </details>
      )}
      {p.baseId != null && (
        <button className="btn btn-secondary btn-sm" onClick={async () => setDiff(diff === undefined ? await window.api.estudos.v2Diff(p.id) : undefined)}>
          {diff === undefined ? t('mp.verDiff') : t('mp.ocultarDiff')}
        </button>
      )}
      {diff !== undefined && <DiffView d={diff} />}

      <details>
        <summary>{t('mp.fases')}</summary>
        <ArvoreCurriculo c={p.conteudo} />
      </details>

      <div className="mp-acoes">
        {aceitos > 0 && cor?.status !== 'running' && (
          <button className="btn btn-secondary btn-sm" title={t('mp.corrigirDica')} onClick={() => acao(() => window.api.estudos.v2Corrigir(p.id))}>
            {t('mp.corrigir')} ({aceitos})
          </button>
        )}
        {p.revisao ? (
          <button className={`btn ${recomendada || !agruparPropostas(painel.propostas).recomendada ? 'btn-primary' : 'btn-secondary'} btn-sm`} onClick={() => pedirAprovacao(false)}>{t('mp.aprovar')} (v{p.version})</button>
        ) : (
          <button className="btn btn-secondary btn-sm" onClick={() => pedirAprovacao(true)}>{t('mp.aprovarSemRevisao')} (v{p.version})</button>
        )}
        <button className="btn btn-secondary btn-sm" onClick={() => acao(() => window.api.estudos.v2Descartar(p.id))}>{t('mp.descartar')}</button>
      </div>
      {confirmando && <ConfirmarAprovacao r={confirmando.resumo} semRevisao={confirmando.semRevisao} bloqueante={bloqueante} onConfirmar={confirmar} onCancelar={() => setConfirmando(null)} />}
    </section>
  )
}

/** Confirmação explícita: o que exatamente será aprovado e o que acontece com as demais propostas. */
function ConfirmarAprovacao({ r, semRevisao, bloqueante, onConfirmar, onCancelar }: { r: ResumoAprovacao; semRevisao: boolean; bloqueante: boolean; onConfirmar: () => void; onCancelar: () => void }): React.ReactElement {
  const origem = r.origem === 'outra' ? t(`mp.origem.${r.origemBruta}` as 'mp.origem.arquiteto') : t(`mp.conf.origem.${r.origem}`)
  return (
    <div className="mp-confirmar-aprovacao" role="alertdialog" aria-labelledby={`conf-${r.confirmacao.curriculumId}`}>
      <h4 id={`conf-${r.confirmacao.curriculumId}`}>{t('mp.conf.titulo')}</h4>
      <ul>
        <li>{t('mp.conf.formacao', { nome: r.formacao })}</li>
        <li><strong>{t('mp.conf.versao', { versao: r.confirmacao.versao, id: r.confirmacao.curriculumId })}</strong></li>
        <li>{t('mp.conf.origem', { origem })}</li>
        <li>{t('mp.conf.estrutura', { fases: r.fases, unidades: r.unidades, aulas: r.aulas, workshops: r.workshops, diagnosticos: r.diagnosticos })}</li>
        <li>{r.descartadas.length ? t('mp.conf.descarta', { versoes: r.descartadas.map((v) => `v${v}`).join(', ') }) : t('mp.conf.naoDescarta')}</li>
        {r.substitui != null && <li>{t('mp.conf.substitui', { versao: r.substitui })}</li>}
        {semRevisao && <li className="mp-aviso">{t('mp.conf.semRevisao')}</li>}
        {bloqueante && <li className="mp-aviso">{t('mp.conf.bloqueante')}</li>}
      </ul>
      <p className="mp-dica">{t('mp.conf.naoDeclara')}</p>
      <div className="mp-acoes">
        <button className="btn btn-primary btn-sm" onClick={onConfirmar}>{t('mp.conf.confirmar', { versao: r.confirmacao.versao })}</button>
        <button className="btn btn-secondary btn-sm" onClick={onCancelar}>{t('mp.conf.cancelar')}</button>
      </div>
    </div>
  )
}

function DiffView({ d }: { d: DiffV2 | null }): React.ReactElement {
  if (!d || (!d.unidades.length && !d.competencias.length && !d.entregaFinal && !d.ordemMudou && !d.outros.length)) return <p className="mp-dica">{t('mp.diffVazio')}</p>
  return (
    <ul className="mp-diff">
      {d.unidades.map((u, i) => (
        <li key={`u${i}`} className={`mp-diff-${u.relacao}`}>
          {u.idBase ?? '∅'} → {u.idNova ?? '∅'} · {u.relacao} · {u.titulo}
          {u.campos.length > 0 && <span className="mp-dica"> ({t('mp.diffCampos', { campos: u.campos.join(', ') })})</span>}
        </li>
      ))}
      {d.competencias.map((c, i) => (
        <li key={`c${i}`} className={`mp-diff-${c.relacao}`}>
          {c.idBase ?? '∅'} → {c.idNova ?? '∅'} · {c.relacao} · {c.descricao}
        </li>
      ))}
      {d.ordemMudou && <li>{t('mp.diffOrdem')}</li>}
      {d.entregaFinal && <li>{t('mp.diffFinal')}</li>}
      {d.outros.length > 0 && <li>{d.outros.join(', ')}</li>}
    </ul>
  )
}

function ArvoreCurriculo({ c }: { c: Curriculo }): React.ReactElement {
  return (
    <div className="mp-arvore">
      <p className="mp-dica">{c.objetivoInterpretado}</p>
      {c.fases.map((f) => (
        <div key={f.id} className="mp-fase">
          <div className="mp-fase-titulo">{f.id} · {f.titulo}</div>
          <ul>
            {f.unidades.map((u) => (
              <li key={u.id}>
                <span className={`mp-tipo mp-tipo-${u.tipo}`}>{t(`mp.tipoU.${u.tipo}` as 'mp.tipoU.aula')}</span> {u.id} · {u.titulo}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

function EditarJson({ curriculumId, conteudo, acao }: { curriculumId: number; conteudo: Curriculo; acao: Acao }): React.ReactElement {
  const [aberto, setAberto] = useState(false)
  const [texto, setTexto] = useState('')
  const [motivo, setMotivo] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  if (!aberto)
    return (
      <button
        className="btn btn-secondary btn-sm"
        onClick={() => {
          setTexto(JSON.stringify(conteudo, null, 2))
          setAberto(true)
        }}
      >
        {t('mp.editar')}
      </button>
    )
  return (
    <div className="mp-editar">
      <p className="mp-dica">{t('mp.editarDica')}</p>
      <textarea rows={14} value={texto} onChange={(e) => setTexto(e.target.value)} spellCheck={false} />
      <input placeholder={t('mp.motivo')} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      {erro && <p className="mp-erro">{erro}</p>}
      <div className="mp-acoes">
        <button className="btn btn-secondary btn-sm" onClick={() => setAberto(false)}>{t('mp.cancelar')}</button>
        <button
          className="btn btn-primary btn-sm"
          onClick={() =>
            acao(async () => {
              setErro(null)
              let json: unknown
              try {
                json = JSON.parse(texto)
              } catch (e) {
                setErro(e instanceof Error ? e.message : String(e))
                return
              }
              await window.api.estudos.v2Editar(curriculumId, json, motivo || null)
              setAberto(false)
            })
          }
        >
          {t('mp.salvarEdicao')}
        </button>
      </div>
    </div>
  )
}
