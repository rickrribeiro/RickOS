import { LinksVinculados } from '../../links/components/LinksVinculados'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import type { PainelV2, RunV2View } from '../../../../shared/estudosV2'
import { t } from '../../../i18n'
import { CurriculoV2 } from './CurriculoV2'
import { NovoEstudoV2 } from './NovoEstudoV2'
import { UnidadeV2 } from './UnidadeV2'
import { RevisaoV2, type EscopoRevisao } from './RevisaoV2'
import './v2.css'

/**
 * Formação guiada (Learning Engine v2, piloto). A tela principal é de ESTUDO: Continuar, a lista
 * de unidades e a leitura confortável. O gerenciamento do currículo (propostas, revisão, achados,
 * diferenças, aprovação) fica numa aba própria.
 */
export function usePainelV2(topicId: number): { painel: PainelV2 | null; erro: string | null; recarregar: () => void } {
  const [painel, setPainel] = useState<PainelV2 | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const recarregar = useCallback(() => {
    window.api.estudos
      .v2Painel(topicId)
      .then((p) => {
        setPainel(p)
        setErro(null)
      })
      .catch((e: unknown) => setErro(e instanceof Error ? e.message : String(e)))
  }, [topicId])
  useEffect(() => {
    recarregar()
    const offIa = window.api.estudos.onV2Ia((p) => p.topicId === topicId && recarregar())
    const offUp = window.api.estudos.onUpdated((p) => (p.kind === 'v2' || p.kind === 'nodes') && (p.topicId == null || p.topicId === topicId) && recarregar())
    return () => {
      offIa()
      offUp()
    }
  }, [topicId, recarregar])
  return { painel, erro, recarregar }
}

export function rodando(painel: PainelV2 | null, operation: RunV2View['operation']): RunV2View | null {
  return painel?.runs.find((r) => r.operation === operation && r.status === 'running') ?? null
}

/** Tempo desde o início da execução, atualizado a cada segundo (mostra que a geração está viva). */
function Decorrido({ desde }: { desde: string }): React.ReactElement {
  const [agora, setAgora] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setAgora(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])
  const s = Math.max(0, Math.floor((agora - Date.parse(desde)) / 1000))
  const tempo = s < 60 ? `${s}s` : `${Math.floor(s / 60)}min ${String(s % 60).padStart(2, '0')}s`
  return <span className="mp-dica">({t('mp.decorrido', { tempo })})</span>
}

export function StatusRun({ run, onCancelar, onTentar, nota }: { run: RunV2View | null | undefined; onCancelar?: () => void; onTentar?: () => void; nota?: string }): React.ReactElement | null {
  if (!run) return null
  if (run.status === 'running')
    return (
      <div className="mp-status mp-status-rodando">
        <span className="mp-spin" aria-hidden /> {t('mp.gerando')} <Decorrido desde={run.startedAt} />
        {onCancelar && (
          <button className="btn btn-secondary btn-sm" onClick={onCancelar}>
            {t('mp.cancelarGeracao')}
          </button>
        )}
        <span className="mp-dica mp-status-nota">{nota ?? t('mp.segundoPlano')}</span>
      </div>
    )
  if (run.status === 'ok' || run.status === 'canceled') return null
  return (
    <div className="mp-status mp-status-erro">
      {run.status === 'descartada' ? t('mp.descartada') : t('mp.falhou', { erro: run.error ?? run.status })}
      {onTentar && (
        <button className="btn btn-secondary btn-sm" onClick={onTentar}>
          {t('mp.tentarDeNovo')}
        </button>
      )}
    </div>
  )
}

export function FormacaoV2({ topicId, onVoltar }: { topicId: number; onVoltar: () => void }): React.ReactElement {
  const { painel, erro, recarregar } = usePainelV2(topicId)
  const [abaEscolhida, setAba] = useState<'estudar' | 'curriculo'>('estudar')
  const [unidadeUid, setUnidadeUidBruto] = useState<string | null>(null)
  const [revisao, setRevisao] = useState<EscopoRevisao | null>(null)
  const setUnidadeUid = (uid: string | null): void => {
    setRevisao(null)
    setUnidadeUidBruto(uid)
  }
  const [erroAcao, setErroAcao] = useState<string | null>(null)
  const [editando, setEditando] = useState(false)
  // modo foco: recolhe a trilha e o painel de continuidade; a leitura ocupa a largura
  const [foco, setFoco] = useState<boolean>(() => {
    try {
      return localStorage.getItem('rickos:v2foco') === '1'
    } catch {
      return false
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem('rickos:v2foco', foco ? '1' : '0')
    } catch { /* sem storage */ }
  }, [foco])


  const acao = useCallback(
    async (fn: () => Promise<unknown>) => {
      setErroAcao(null)
      try {
        await fn()
      } catch (e) {
        setErroAcao(e instanceof Error ? e.message : String(e))
      }
      recarregar()
    },
    [recarregar]
  )

  const fases = useMemo(() => {
    const out: { fase: string; unidades: PainelV2['unidades'] }[] = []
    for (const u of painel?.unidades ?? []) {
      const f = out.find((x) => x.fase === u.fase)
      if (f) f.unidades.push(u)
      else out.push({ fase: u.fase, unidades: [u] })
    }
    return out
  }, [painel?.unidades])

  if (!painel) return <div className="module-page"><div className="empty-hint">{erro ? t('mp.erro', { erro }) : '…'}</div></div>
  const unidade = painel.unidades.find((u) => u.uid === unidadeUid) ?? null
  const prog = painel.progresso
  // sem currículo aprovado não há o que estudar: a aba efetiva é a do currículo (derivada, não por efeito,
  // porque o painel chega depois da montagem e `ativa` continua null)
  const aba = painel.ativa ? abaEscolhida : 'curriculo'

  return (
    <div className="module-page mp-page">
      <div className="module-header">
        <div className="mp-titulo">
          <button className="btn btn-secondary btn-sm" onClick={onVoltar}>←</button>
          <h1>{painel.topico.nome}</h1>
          <span className="project-chip">{t('mp.piloto')}</span>
          <button className="btn btn-secondary btn-sm" onClick={() => setEditando(true)}>{t('mp.editarTopico')}</button>
          <LinksVinculados filtro={{ estudoId: topicId }} />
          {painel.ativa && aba === 'estudar' && (
            <button className="btn btn-secondary btn-sm mp-foco-btn" onClick={() => setFoco(!foco)} aria-pressed={foco}>
              {foco ? t('mp.sairFoco') : t('mp.modoFoco')}
            </button>
          )}
        </div>
      </div>

      {painel.ativa && !(foco && unidade) && (
        <div className="mp-continuar">
          <div>
            <strong>{painel.continuar.texto}</strong>
            {painel.continuar.avisos.map((a) => (
              <div key={a} className="mp-aviso">{a}</div>
            ))}
            {prog && <div className="mp-progresso">{t('mp.progresso', { concluidas: prog.concluidasManualmente.length, total: painel.unidades.length, atende: prog.criteriosAtende, criterios: prog.criteriosAplicaveis })}</div>}
          </div>
          {painel.continuar.unidadeUid && (
            <button
              className="btn btn-primary"
              onClick={() => {
                setAba('estudar')
                setUnidadeUid(painel.continuar.unidadeUid)
              }}
            >
              {t('mp.continuar')} · {t(`mp.acao.${painel.continuar.acao}` as 'mp.acao.abrir-aula')}
            </button>
          )}
        </div>
      )}

      <div className="seg-toggle mp-abas" role="tablist">
        <button className={`seg-btn ${aba === 'estudar' ? 'active' : ''}`} onClick={() => setAba('estudar')} disabled={!painel.ativa}>
          {t('mp.abaEstudar')}
        </button>
        <button className={`seg-btn ${aba === 'curriculo' ? 'active' : ''}`} onClick={() => setAba('curriculo')}>
          {t('mp.abaCurriculo')}
          {painel.propostas.length ? ` · ${painel.propostas.length}` : ''}
        </button>
      </div>
      {erroAcao && <p className="mp-erro">{erroAcao}</p>}

      {aba === 'curriculo' && <CurriculoV2 painel={painel} acao={acao} />}

      {aba === 'estudar' && painel.ativa && (
        <div className={`mp-estudo ${unidade || revisao ? 'com-unidade' : ''} ${foco ? 'foco' : ''}`}>
          <nav className="mp-lista" aria-label={t('mp.unidades')}>
            {fases.map((f) => (
              <div key={f.fase} className="mp-fase">
                <div className="mp-fase-titulo">
                  <span>{f.fase}</span>
                  <button className="link-btn mp-fase-revisar" onClick={() => setRevisao({ tipo: 'fase', fase: f.fase })} title={t('mp.rev.revisarFase')}>
                    {t('mp.rev.revisarFase')}
                  </button>
                </div>
                {f.unidades.map((u) => (
                  <button key={u.uid} className={`mp-item ${u.uid === unidadeUid ? 'ativo' : ''}`} onClick={() => setUnidadeUid(u.uid)}>
                    <span className={`mp-tipo mp-tipo-${u.tipo}`}>{t(`mp.tipoU.${u.tipo}` as 'mp.tipoU.aula')}</span>
                    <span className="mp-item-titulo">
                      {u.localId} · {u.titulo}
                    </span>
                    {u.concluida && <span className="mp-check" title={t('mp.concluida')}>✓</span>}
                    {u.pulada && !u.concluida && <span className="mp-dica" title={t('mp.pulada')}>↷</span>}
                    {painel.retomadas.includes(u.uid) && <span className="mp-retomada" title={t('mp.retomada')}>↺</span>}
                  </button>
                ))}
              </div>
            ))}
          </nav>
          <section className="mp-leitura">
            {revisao ? (
              <RevisaoV2 topicId={topicId} painel={painel} escopo={revisao} onAbrir={(uid) => setUnidadeUid(uid)} onFechar={() => setRevisao(null)} />
            ) : unidade ? (
              <UnidadeV2 key={unidade.uid} topicId={topicId} unidade={unidade} painel={painel} acao={acao} onVoltar={() => setUnidadeUid(null)} onRevisar={() => setRevisao({ tipo: 'unidade', uid: unidade.uid })} />
            ) : (
              <AberturaV2 painel={painel} onComecar={() => painel.continuar.unidadeUid && setUnidadeUid(painel.continuar.unidadeUid)} />
            )}
          </section>
        </div>
      )}
      {editando && <NovoEstudoV2 topicId={topicId} onClose={() => setEditando(false)} onSalvo={() => { setEditando(false); recarregar() }} />}
    </div>
  )
}

/**
 * Abertura simples da formação (sem IA): objetivo, ponto de partida, etapas e o primeiro passo
 * recomendado. Não simula aula nem pede respostas sobre o que ainda será ensinado.
 */
function AberturaV2({ painel, onComecar }: { painel: PainelV2; onComecar: () => void }): React.ReactElement {
  const pf = painel.perfil
  const cal = pf.perfil.calibracao
  const nivel = pf.perfil.declarado.nivelEspecifico
  const fases: { fase: string; aulas: number; outras: number }[] = []
  for (const u of painel.unidades) {
    const f = fases.find((x) => x.fase === u.fase) ?? (fases.push({ fase: u.fase, aulas: 0, outras: 0 }), fases[fases.length - 1])
    if (u.tipo === 'aula') f.aulas++
    else f.outras++
  }
  const ponto = cal ? t(`mp.ab.cal.${cal.status}` as 'mp.ab.cal.pulada') : nivel ? t('mp.ab.nivel', { nivel: t(`mp.nivel.${nivel}` as 'mp.nivel.basico') }) : t('mp.ab.semNivel')
  return (
    <div className="mp-abertura">
      <h2>{t('mp.ab.titulo')}</h2>
      {pf.objetivoFormacao && (
        <p>
          <strong>{t('mp.ab.objetivo')}:</strong> {pf.objetivoFormacao}
        </p>
      )}
      <p className="mp-dica">{ponto}</p>
      <ol className="mp-ab-fases">
        {fases.map((f) => (
          <li key={f.fase}>
            {f.fase} <span className="mp-dica">· {t('mp.ab.aulas', { count: f.aulas })}{f.outras ? ` · ${t('mp.ab.outras', { count: f.outras })}` : ''}</span>
          </li>
        ))}
      </ol>
      <p className="mp-dica">{t('mp.ab.comoFunciona')}</p>
      {painel.continuar.unidadeUid && (
        <button className="btn btn-primary" onClick={onComecar}>
          {t('mp.ab.comecar')} · {painel.continuar.texto}
        </button>
      )}
    </div>
  )
}
