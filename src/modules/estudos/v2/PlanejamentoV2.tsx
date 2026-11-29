import React, { useEffect, useState } from 'react'
import type { PainelV2 } from '../../../../shared/estudosV2'
import type { ConhecimentoMapa, EstadoPlanoV2, MapaPlanner, ProblemaPlano, StatusEtapaPlano } from '../../../../shared/planejamentoV2'
import { t } from '../../../i18n'

type Acao = (fn: () => Promise<unknown>) => Promise<void>

/**
 * Planejamento detalhado por fases (estratégia escolhida explicitamente pelo estudante). Mostra o progresso
 * real por etapa e fase, o mapa global (versões, edição, aprovação), as fases (falhas visíveis, lacunas,
 * propostas de revisão do mapa, regeneração seletiva), a composição e a publicação como proposta — que
 * segue para revisão (Reviewer V1.1) e aprovação final na seção de propostas, como qualquer currículo.
 */
export function PlanejamentoV2({ painel, acao }: { painel: PainelV2; acao: Acao }): React.ReactElement | null {
  const topicId = painel.topico.id
  const [e, setE] = useState<EstadoPlanoV2 | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  useEffect(() => {
    let vivo = true
    const ler = (): void => {
      window.api.estudos
        .v2Plano(topicId)
        .then((x) => vivo && (setE(x), setErro(null)))
        .catch((err: unknown) => vivo && setErro(err instanceof Error ? err.message : String(err)))
    }
    ler()
    const id = window.setInterval(ler, 4000)
    return () => {
      vivo = false
      window.clearInterval(id)
    }
  }, [topicId, painel])
  if (erro) return <p className="mp-aviso">{erro}</p>
  if (!e) return null
  if (!e.habilitado) return <p className="mp-aviso">{t('mp.plano.indisponivel')}</p>
  const p = e.plano
  const ativo = p?.status === 'ativo'
  const rodando = e.emAndamento.length > 0

  if (!p || !ativo)
    return (
      <section className="mp-bloco mp-plano">
        <h3>{t('mp.plano.titulo')}</h3>
        <p className="mp-dica">{t('mp.plano.explica')}</p>
        <button
          className="btn btn-primary btn-sm"
          onClick={() =>
            acao(async () => {
              const uid = await window.api.estudos.v2PlanoCriar(topicId)
              await window.api.estudos.v2PlanoGerarMapa(topicId, uid)
            })
          }
        >
          {t('mp.plano.comecar')}
        </button>
      </section>
    )

  const mapa = e.mapa
  const todasConcluidas = e.fases.length > 0 && e.fases.every((f) => f.etapa === 'concluida')
  const pendentes = e.fases.filter((f) => f.etapa !== 'concluida').length
  return (
    <section className="mp-bloco mp-plano">
      <h3>{t('mp.plano.titulo')}</h3>
      <Progresso e={e} />
      {rodando && (
        <div className="mp-status mp-status-rodando">
          <span className="mp-spin" aria-hidden /> {t('mp.plano.emAndamento', { etapas: e.emAndamento.map((x) => rotuloEtapa(x.etapa)).join(', ') })}
          <button className="btn btn-secondary btn-sm" onClick={() => acao(() => window.api.estudos.v2PlanoCancelar(topicId, p.uid))}>
            {t('mp.cancelarGeracao')}
          </button>
          <span className="mp-dica mp-status-nota">{t('mp.plano.segundoPlano')}</span>
        </div>
      )}
      {p.cancelado && !rodando && <p className="mp-aviso">{t('mp.plano.cancelado')}</p>}

      {/* 1–3: mapa global */}
      <div className="mp-plano-secao">
        <h4>{t('mp.plano.mapa')}</h4>
        {!mapa && !rodando && (
          <>
            <EtapaFalha e={e} chave="mapa" />
            <button className="btn btn-secondary btn-sm" onClick={() => acao(() => window.api.estudos.v2PlanoGerarMapa(topicId, p.uid, true))}>
              {t('mp.plano.gerarMapa')}
            </button>
          </>
        )}
        {mapa && (
          <>
            <p className="mp-dica">
              {t('mp.plano.versaoMapa', { seq: mapa.seq, origem: t(`mp.plano.origem.${mapa.origem}` as 'mp.plano.origem.ia') })} · {mapa.aprovado ? t('mp.plano.mapaAprovado', { em: (mapa.aprovadoEm ?? '').slice(0, 16).replace('T', ' ') }) : mapa.status === 'vigente' ? t('mp.plano.mapaAguardaAprovacao') : t('mp.plano.mapaInvalido')}
            </p>
            <Problemas ps={mapa.problemas} />
            {mapa.conteudo && <MapaView m={mapa.conteudo} />}
            <div className="mp-acoes">
              {mapa.status === 'vigente' && !mapa.aprovado && (
                <button className="btn btn-primary btn-sm" onClick={() => window.confirm(t('mp.plano.confirmarAprovarMapa')) && acao(() => window.api.estudos.v2PlanoAprovarMapa(topicId, p.uid, mapa.sha))}>
                  {t('mp.plano.aprovarMapa')}
                </button>
              )}
              {!rodando && (
                <button className="btn btn-secondary btn-sm" onClick={() => window.confirm(t('mp.plano.confirmarOutroMapa')) && acao(() => window.api.estudos.v2PlanoGerarMapa(topicId, p.uid, true))}>
                  {t('mp.plano.gerarOutroMapa')}
                </button>
              )}
            </div>
            {mapa.conteudo && <EditarMapa topicId={topicId} planUid={p.uid} mapa={mapa.conteudo} sha={mapa.sha} acao={acao} />}
            {mapa.versoes.length > 1 && (
              <details>
                <summary className="mp-dica">{t('mp.plano.versoesMapa', { n: mapa.versoes.length })}</summary>
                <ul className="mp-historico">
                  {mapa.versoes.map((v) => (
                    <li key={v.uid}>
                      v{v.seq} · {t(`mp.plano.origem.${v.origem}` as 'mp.plano.origem.ia')} · {t(`mp.plano.parte.${v.status}` as 'mp.plano.parte.vigente')} · {v.criadoEm.slice(0, 16).replace('T', ' ')}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
      </div>

      {/* 4–5: fases */}
      {mapa?.aprovado && (
        <div className="mp-plano-secao">
          <h4>{t('mp.plano.fases')}</h4>
          {!rodando && pendentes > 0 && (
            <button className="btn btn-primary btn-sm" onClick={() => acao(() => window.api.estudos.v2PlanoExpandir(topicId, p.uid))}>
              {e.fases.some((f) => f.parte) ? t('mp.plano.retomar', { n: pendentes }) : t('mp.plano.expandir', { n: pendentes })}
            </button>
          )}
          {e.fases.map((f) => (
            <FaseView key={f.faseId} f={f} topicId={topicId} planUid={p.uid} rodando={rodando} acao={acao} />
          ))}
        </div>
      )}

      {/* 6: composição e publicação */}
      {mapa?.aprovado && (
        <div className="mp-plano-secao">
          <h4>{t('mp.plano.composicao')}</h4>
          {!todasConcluidas && <p className="mp-dica">{t('mp.plano.composicaoEspera')}</p>}
          {todasConcluidas && !rodando && e.bloqueio && <p className="mp-aviso">{t('mp.plano.sequenciaParou', { motivo: e.bloqueio })}</p>}
          {e.propostas.total > 0 && (
            <p className="mp-dica">
              {[t('mp.plano.resumoPropostas', { count: e.propostas.total }), e.propostas.bloqueantes > 0 ? t('mp.plano.resumoBloqueantes', { count: e.propostas.bloqueantes }) : '', e.propostas.pendentes > 0 ? t('mp.plano.resumoPendentes', { count: e.propostas.pendentes }) : ''].filter(Boolean).join(' · ')}
            </p>
          )}
          {todasConcluidas && !rodando && (!e.composicao || e.composicao.situacao === 'refazer') && (
            <button className="btn btn-primary btn-sm" onClick={() => acao(() => window.api.estudos.v2PlanoCompor(topicId, p.uid))}>
              {t('mp.plano.compor')}
            </button>
          )}
          {e.composicao && (
            <>
              <p className="mp-dica">
                {e.composicao.status === 'vigente' ? t('mp.plano.composta', { n: e.composicao.unidades }) : t('mp.plano.composicaoInvalida')}
                {e.composicao.situacao === 'refazer' ? ` · ${t('mp.plano.composicaoDesatualizada')}` : ''}
              </p>
              <Problemas ps={e.composicao.problemas} />
              {e.composicao.status === 'vigente' && e.composicao.situacao === 'vigente' && !e.proposta && (
                <button className="btn btn-primary btn-sm" onClick={() => window.confirm(t('mp.plano.confirmarPublicar')) && acao(() => window.api.estudos.v2PlanoPublicar(topicId, p.uid, e.composicao!.sha))}>
                  {t('mp.plano.publicar')}
                </button>
              )}
            </>
          )}
          {e.proposta && <p className="mp-dica">{e.proposta.aprovada ? t('mp.plano.propostaAprovada', { versao: e.proposta.versao }) : t('mp.plano.propostaPublicada', { versao: e.proposta.versao })}</p>}
          {e.achados.length > 0 && (
            <details open>
              <summary>{t('mp.plano.achadosAssociados', { n: e.achados.length })}</summary>
              <ul className="mp-plano-lista">
                {e.achados.map((a) => (
                  <li key={a.id}>
                    <strong>{a.id}</strong> · {a.categoria} · {a.severidade} · {a.fases.length ? t('mp.plano.achadoFases', { fases: a.fases.join(', ') }) : t('mp.plano.achadoSemFase')}
                    {a.conhecimentos.length > 0 && ` · ${a.conhecimentos.join(', ')}`} · <em>{t(`mp.plano.encaminhamento.${a.encaminhamento}` as 'mp.plano.encaminhamento.revisar-mapa')}</em>
                  </li>
                ))}
              </ul>
              <p className="mp-dica">{t('mp.plano.correcaoHierarquica')}</p>
            </details>
          )}
        </div>
      )}
      <div className="mp-acoes">
        <button className="btn btn-secondary btn-sm" onClick={() => window.confirm(t('mp.plano.confirmarArquivar')) && acao(() => window.api.estudos.v2PlanoArquivar(topicId, p.uid))}>
          {t('mp.plano.arquivar')}
        </button>
      </div>
    </section>
  )
}

export function rotuloEtapa(etapa: string): string {
  if (etapa.startsWith('fase:')) return t('mp.plano.etapa.fase', { fase: etapa.slice(5) })
  return t(`mp.plano.etapa.${etapa}` as 'mp.plano.etapa.mapa')
}
const rotuloStatus = (s: StatusEtapaPlano): string => t(`mp.plano.status.${s}` as 'mp.plano.status.pendente')

function Progresso({ e }: { e: EstadoPlanoV2 }): React.ReactElement {
  const pct = e.progresso.total ? Math.round((e.progresso.concluidas / e.progresso.total) * 100) : 0
  return (
    <div className="mp-plano-progresso">
      <div className="mp-plano-barra" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ width: `${pct}%` }} />
      </div>
      <p className="mp-dica">{t('mp.plano.progresso', { feitas: e.progresso.concluidas, total: e.progresso.total })}</p>
      <ol className="mp-plano-etapas">
        {e.etapas.map((x) => (
          <li key={x.etapa} className={`mp-plano-etapa mp-plano-${x.status}`}>
            {rotuloEtapa(x.etapa)} · {rotuloStatus(x.status)}
          </li>
        ))}
      </ol>
    </div>
  )
}

function EtapaFalha({ e, chave }: { e: EstadoPlanoV2; chave: string }): React.ReactElement | null {
  const x = e.etapas.find((y) => y.etapa === chave)
  if (!x || (x.status !== 'falhou' && x.status !== 'cancelada')) return null
  return <p className="mp-aviso">{rotuloStatus(x.status)}</p>
}

function Problemas({ ps }: { ps: ProblemaPlano[] }): React.ReactElement | null {
  if (!ps.length) return null
  const erros = ps.filter((p) => p.nivel === 'erro')
  const avisos = ps.filter((p) => p.nivel === 'aviso')
  return (
    <details className="mp-plano-problemas" open={erros.length > 0}>
      <summary className={erros.length ? 'mp-aviso' : 'mp-dica'}>{t('mp.plano.problemas', { erros: erros.length, avisos: avisos.length })}</summary>
      <ul className="mp-plano-lista">
        {[...erros, ...avisos].map((p, i) => (
          <li key={i} className={p.nivel === 'erro' ? 'mp-plano-erro' : ''}>
            {p.mensagem}
          </li>
        ))}
      </ul>
    </details>
  )
}

function MapaView({ m }: { m: MapaPlanner }): React.ReactElement {
  const porFase = (id: string): ConhecimentoMapa[] => m.inventario.filter((k) => k.fase === id)
  return (
    <div className="mp-plano-mapa">
      <p>
        <strong>{m.titulo}</strong>
      </p>
      <p>{m.objetivoInterpretado}</p>
      <details>
        <summary>{t('mp.plano.competencias', { n: m.competencias.length })}</summary>
        <ul className="mp-plano-lista">
          {m.competencias.map((c) => (
            <li key={c.id}>
              <strong>{c.id}</strong> ({c.prioridade}) {c.descricao}
            </li>
          ))}
        </ul>
      </details>
      {m.cenarioCumulativo.descricao && (
        <p className="mp-dica">
          {t('mp.plano.cenario')}: {m.cenarioCumulativo.descricao}
        </p>
      )}
      <p className="mp-dica">{t('mp.plano.resumoMapa', { fases: m.fases.length, conhecimentos: m.inventario.length, marcos: m.fases.reduce((n, f) => n + f.marcosPraticos.length, 0) })}</p>
      {m.fases.map((f) => (
        <details key={f.id} className="mp-plano-fase">
          <summary>
            <strong>{f.id}</strong> · {f.titulo} <span className="mp-dica">· {t('mp.plano.nConhecimentos', { n: porFase(f.id).length })}</span>
          </summary>
          <p>{f.resultado}</p>
          <p className="mp-dica">{f.escopo}</p>
          <p className="mp-dica">
            {t('mp.plano.limites')}: {f.limites}
          </p>
          {f.recursos && (
            <p className="mp-dica">
              {t('mp.plano.recursos')}: {f.recursos}
            </p>
          )}
          {f.recebe.length > 0 && (
            <p className="mp-dica">
              {t('mp.plano.recebe')}: {f.recebe.join(', ')}
            </p>
          )}
          {f.reservadoParaDepois.length > 0 && (
            <p className="mp-dica">
              {t('mp.plano.reservado')}: {f.reservadoParaDepois.map((r) => `${r.conhecimento} → ${r.fase}`).join(', ')}
            </p>
          )}
          <div className="mp-plano-tabela">
            <table>
              <thead>
                <tr>
                  <th>K</th>
                  <th>{t('mp.plano.col.nome')}</th>
                  <th>{t('mp.plano.col.familia')}</th>
                  <th>{t('mp.plano.col.tratamento')}</th>
                  <th>{t('mp.plano.col.prioridade')}</th>
                  <th>{t('mp.plano.col.base')}</th>
                </tr>
              </thead>
              <tbody>
                {porFase(f.id).map((k) => (
                  <tr key={k.id} title={k.descricao}>
                    <td>{k.id}</td>
                    <td>{k.nome}</td>
                    <td>{k.familia}</td>
                    <td>{t(`mp.plano.tratamento.${k.tratamento}` as 'mp.plano.tratamento.aprofundar')}</td>
                    <td>{t(`mp.plano.prioridade.${k.prioridade}` as 'mp.plano.prioridade.essencial')}</td>
                    <td>{k.base.join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {f.marcosPraticos.length > 0 && (
            <ul className="mp-plano-lista">
              {f.marcosPraticos.map((mp) => (
                <li key={mp.id}>
                  <strong>{mp.id}</strong> · {t(`mp.plano.autonomia.${mp.autonomia}` as 'mp.plano.autonomia.guiada')} · {t(`mp.plano.evidencia.${mp.evidencia}` as 'mp.plano.evidencia.analise')} — {mp.descricao} <span className="mp-dica">({mp.integra.join(', ')})</span>
                </li>
              ))}
            </ul>
          )}
        </details>
      ))}
      <details>
        <summary>{t('mp.plano.entregaFinal')}</summary>
        <p>{m.entregaFinal.descricao}</p>
        <ul className="mp-plano-lista">
          {m.entregaFinal.criterios.map((c, i) => (
            <li key={i}>{c}</li>
          ))}
        </ul>
      </details>
      {(m.decisoesEmAberto.length > 0 || m.lacunasEVerificacoes.length > 0) && (
        <details>
          <summary>{t('mp.plano.decisoesLacunas', { n: m.decisoesEmAberto.length + m.lacunasEVerificacoes.length })}</summary>
          <ul className="mp-plano-lista">
            {m.decisoesEmAberto.map((d, i) => (
              <li key={`d${i}`}>{d}</li>
            ))}
            {m.lacunasEVerificacoes.map((l, i) => (
              <li key={`l${i}`}>
                {l.descricao} — <span className="mp-dica">{l.impacto}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

function EditarMapa({ topicId, planUid, mapa, sha, acao }: { topicId: number; planUid: string; mapa: MapaPlanner; sha: string; acao: Acao }): React.ReactElement {
  const [aberto, setAberto] = useState(false)
  const [texto, setTexto] = useState('')
  return (
    <details
      className="mp-editar"
      onToggle={(ev) => {
        const o = (ev.target as HTMLDetailsElement).open
        setAberto(o)
        if (o) setTexto(JSON.stringify(mapa, null, 2))
      }}
    >
      <summary>{t('mp.plano.editarMapa')}</summary>
      {aberto && (
        <>
          <p className="mp-dica">{t('mp.plano.editarMapaDica')}</p>
          <textarea className="mp-json" value={texto} onChange={(ev) => setTexto(ev.target.value)} rows={16} spellCheck={false} />
          <button className="btn btn-secondary btn-sm" onClick={() => acao(() => window.api.estudos.v2PlanoEditarMapa(topicId, planUid, texto, sha))}>
            {t('mp.plano.salvarMapa')}
          </button>
        </>
      )}
    </details>
  )
}

function FaseView({ f, topicId, planUid, rodando, acao }: { f: EstadoPlanoV2['fases'][number]; topicId: number; planUid: string; rodando: boolean; acao: Acao }): React.ReactElement {
  const c = f.parte?.cobertura
  const lacunas = (c?.naoCobertos.length ?? 0) + (c?.dependenciasNaoSatisfeitas.length ?? 0) + (f.parte?.propostas.filter((x) => x.classe === 'bloqueante' && (x.bloqueio === 'triagem' ? !x.decisao : x.decisao?.decisao !== 'resolvida')).length ?? 0)
  return (
    <details className={`mp-plano-fase mp-plano-${f.etapa}`} open={f.etapa === 'falhou' || f.etapa === 'invalida'}>
      <summary>
        <strong>{f.faseId}</strong> · {f.titulo} · <span className={`mp-plano-chip mp-plano-${f.etapa}`}>{rotuloStatus(f.etapa)}</span>
        {f.parte && <span className="mp-dica"> · {t('mp.plano.nUnidades', { n: f.parte.unidades.length })}</span>}
        {f.situacao && f.situacao !== 'compativel' && <span className="mp-dica"> · {t(`mp.plano.situacao.${f.situacao}` as 'mp.plano.situacao.regenerar')}</span>}
        {lacunas > 0 && <span className="mp-dica"> · {t('mp.plano.nLacunas', { n: lacunas })}</span>}
      </summary>
      {f.erro && <p className="mp-aviso">{f.erro}</p>}
      {f.motivos.length > 0 && (
        <ul className="mp-plano-lista mp-dica">
          {f.motivos.map((m, i) => (
            <li key={i}>{m}</li>
          ))}
        </ul>
      )}
      {f.parte && <Problemas ps={f.parte.problemas} />}
      {f.parte && (
        <ol className="mp-plano-lista">
          {f.parte.unidades.map((u) => (
            <li key={u.id}>
              {u.id} · {u.titulo} <span className="mp-dica">({u.tipo}{u.prioridade === 'opcional' ? `, ${u.prioridade}` : ''})</span>
            </li>
          ))}
        </ol>
      )}
      {c && (c.naoCobertos.length > 0 || c.dependenciasNaoSatisfeitas.length > 0) && (
        <div>
          <h5>{t('mp.plano.lacunas')}</h5>
          <ul className="mp-plano-lista">
            {c.naoCobertos.map((n) => (
              <li key={n.conhecimento}>
                {t('mp.plano.naoCoberto', { k: n.conhecimento, prioridade: n.prioridade })}
                {n.justificativa ? ` — ${n.justificativa}` : ''}
              </li>
            ))}
            {c.dependenciasNaoSatisfeitas.map((d, i) => (
              <li key={`d${i}`}>
                {d.unidade}: {d.motivo}
              </li>
            ))}
          </ul>
        </div>
      )}
      {c && c.marcos.length > 0 && <p className="mp-dica">{t('mp.plano.marcosRealizados', { marcos: c.marcos.map((x) => `${x.marco} (${x.unidades.join(', ')})`).join('; ') })}</p>}
      {f.parte && f.parte.propostas.length > 0 && (
        <div>
          <h5>{t('mp.plano.propostasMapa')}</h5>
          <ul className="mp-plano-lista">
            {f.parte.propostas.map((pr) => (
              <li key={pr.chave}>
                <span className={`mp-plano-chip mp-plano-proposta-${pr.classe}`}>{t(`mp.plano.classeProposta.${pr.classe}` as 'mp.plano.classeProposta.bloqueante')}</span> <strong>{pr.tipo}</strong> {pr.conhecimentos.join(', ')} — {pr.descricao} <span className="mp-dica">{pr.justificativa}</span>
                <div className="mp-dica">{pr.motivo}</div>
                {pr.decisao ? (
                  <div className="mp-dica">
                    {t(`mp.plano.decisao.${pr.decisao.decisao}` as 'mp.plano.decisao.resolvida')}
                    {pr.decisao.nota ? ` — ${pr.decisao.nota}` : ''}{' '}
                    {!rodando && (
                      <button className="btn btn-secondary btn-sm" onClick={() => acao(() => window.api.estudos.v2PlanoDecidirProposta(topicId, planUid, pr.parteUid, pr.chave, null))}>
                        {t('mp.plano.desfazerDecisao')}
                      </button>
                    )}
                  </div>
                ) : (
                  !rodando && (
                    <div className="mp-plano-acoes">
                      <button className="btn btn-secondary btn-sm" onClick={() => { const nota = window.prompt(t('mp.plano.notaResolvida')); if (nota !== null) void acao(() => window.api.estudos.v2PlanoDecidirProposta(topicId, planUid, pr.parteUid, pr.chave, 'resolvida', nota)) }}>
                        {t('mp.plano.marcarResolvida')}
                      </button>
                      <button className="btn btn-secondary btn-sm" onClick={() => { const nota = window.prompt(t('mp.plano.notaRejeitada')); if (nota !== null) void acao(() => window.api.estudos.v2PlanoDecidirProposta(topicId, planUid, pr.parteUid, pr.chave, 'rejeitada', nota)) }}>
                        {t('mp.plano.rejeitarProposta')}
                      </button>
                    </div>
                  )
                )}
              </li>
            ))}
          </ul>
          <p className="mp-dica">{t('mp.plano.propostasDica')}</p>
        </div>
      )}
      {f.parte && f.parte.pendencias.length > 0 && (
        <details>
          <summary className="mp-dica">{t('mp.plano.pendencias', { n: f.parte.pendencias.length })}</summary>
          <ul className="mp-plano-lista">
            {f.parte.pendencias.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </details>
      )}
      {!rodando && f.etapa !== 'bloqueada' && (
        <button className="btn btn-secondary btn-sm" onClick={() => (!f.parte || window.confirm(t('mp.plano.confirmarRegenerar', { fase: f.faseId }))) && acao(() => window.api.estudos.v2PlanoExpandir(topicId, planUid, [f.faseId], !!f.parte))}>
          {f.parte ? t('mp.plano.regenerarFase') : t('mp.plano.expandirFase')}
        </button>
      )}
      {f.parte && f.versoes > 1 && <p className="mp-dica">{t('mp.plano.versoesFase', { n: f.versoes })}</p>}
    </details>
  )
}
