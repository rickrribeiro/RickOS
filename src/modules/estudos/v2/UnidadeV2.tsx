import React, { useEffect, useRef, useState } from 'react'
import type { MaterialV2, PainelV2, UnidadePainelV2 } from '../../../../shared/estudosV2'
import { t } from '../../../i18n'
import { renderMarkdown } from '../markdown'
import { StatusRun } from './FormacaoV2'
import { MaterialV2View } from './MaterialV2'
import { RevisaoTecnicaV2, TutorV2 } from './TutorV2'
import { definirVersaoAula, versaoAula, type VersaoAulaUi } from './versaoPrompt'
import { AutoriaExternaV2 } from './AutoriaExternaV2'
import type { ProvenienciaAulaV2 } from '../../../../shared/autoriaExterna'

type Acao = (fn: () => Promise<unknown>) => Promise<void>

/** Primeira linha "# título" igual ao título da unidade não se repete na leitura. */
function semTituloDuplicado(md: string, titulo: string): string {
  const m = md.match(/^\s*#\s+(.+)\n/)
  const norm = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  return m && norm(m[1]) === norm(titulo) ? md.slice(m[0].length) : md
}

const STATUS_RT: Record<UnidadePainelV2['revisaoTecnica'], 'mp.rt.naoRevisado' | 'mp.rt.emRevisao' | 'mp.rt.aprovavel' | 'mp.rt.revisar' | 'mp.rt.bloqueado'> = {
  'nao-revisado': 'mp.rt.naoRevisado',
  'em-revisao': 'mp.rt.emRevisao',
  aprovavel: 'mp.rt.aprovavel',
  revisar: 'mp.rt.revisar',
  bloqueado: 'mp.rt.bloqueado'
}

/** Rótulo curto da origem de uma versão de aula (dado real do artefato; nada inventado). */
function rotuloOrigem(promptId: string | null): string {
  if (promptId === 'importacao-externa') return t('mp.origemImportada')
  if (promptId === 'aula-completa.v1.1-json') return t('mp.autorV11Curto')
  if (promptId === 'aula-completa.v1-json') return t('mp.autorV10Curto')
  return promptId ?? '—'
}

function textoProveniencia(p: ProvenienciaAulaV2, versao: number | null): string {
  const v = versao != null ? t('mp.versao', { versao }) : ''
  if (p.origem === 'importada') return t('mp.provImportada', { versao: v, origem: p.origemDeclarada ?? t('mp.origemNaoDeclarada'), sha: p.sha256.slice(0, 12) })
  return t('mp.provGerada', { versao: v, prompt: rotuloOrigem(p.promptId) })
}

/** Unidade: aula (leitura + prática), diagnóstico ou workshop (itens protegidos). */
export function UnidadeV2({ topicId, unidade, painel, acao, onVoltar, onRevisar, slotTutor }: { topicId: number; unidade: UnidadePainelV2; painel: PainelV2; acao: Acao; onVoltar: () => void; onRevisar?: () => void; slotTutor?: (ctx: { aulaArtifactId: number | null; markdown: string | null }) => React.ReactNode }): React.ReactElement {
  const [versoes, setVersoes] = useState<{ id: number; version: number; createdAt: string; atual: boolean; promptId: string | null; importada: boolean }[]>([])
  const [proveniencia, setProveniencia] = useState<ProvenienciaAulaV2 | null>(null)
  const [verId, setVerId] = useState<number | null>(null)
  const [markdown, setMarkdown] = useState<string | null>(null)
  const [material, setMaterial] = useState<MaterialV2 | null>(null)
  const [pratica, setPratica] = useState<MaterialV2 | null>(null)
  const [pedido, setPedido] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [vpAula, setVpAula] = useState<VersaoAulaUi>(() => versaoAula(topicId))
  const topo = useRef<HTMLElement>(null)
  const kind = unidade.tipo
  const artId = verId ?? unidade.materialAtual?.id ?? null
  const op = unidade.tipo === 'aula' ? 'aula' : unidade.tipo
  const ultimo = painel.runs.find((r) => r.requestKey === `${op}:${unidade.uid}`) ?? null
  const emCurso = ultimo?.status === 'running' ? ultimo : null
  const runPratica = markdown != null && artId ? painel.runs.find((r) => r.requestKey.startsWith('pratica:') && r.status === 'running') ?? null : null

  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 900) topo.current?.scrollIntoView({ block: 'start' })
  }, [unidade.uid])

  useEffect(() => {
    window.api.estudos.v2Versoes(unidade.uid, kind).then(setVersoes)
    if (!artId) {
      setMarkdown(null)
      setMaterial(null)
      setPratica(null)
      return
    }
    if (kind === 'aula') {
      window.api.estudos.v2Abrir(artId).then(async (a) => {
        setMarkdown(a.markdown)
        setProveniencia(a.proveniencia)
        const ps = await window.api.estudos.v2VersoesPratica(a.uid)
        const atual = ps.find((p) => p.atual) ?? ps[0]
        setPratica(atual ? await window.api.estudos.v2Material(atual.id) : null)
      })
    } else window.api.estudos.v2Material(artId).then(setMaterial)
  }, [unidade.uid, unidade.materialAtual?.id, unidade.versoes, unidade.pratica?.id, artId, kind, painel.runs.length]) // eslint-disable-line react-hooks/exhaustive-deps

  const gerar = (forcarNova: boolean): Promise<void> =>
    acao(() =>
      kind === 'aula'
        ? window.api.estudos.v2GerarAula(topicId, unidade.uid, { forcarNova, pedido: pedido || null, versaoPrompt: vpAula })
        : kind === 'workshop'
          ? window.api.estudos.v2GerarWorkshop(topicId, unidade.uid, { forcarNova, pedido: pedido || null })
          : window.api.estudos.v2GerarDiagnostico(topicId, unidade.uid, { forcarNova, pedido: pedido || null })
    )
  const rotuloGerar = kind === 'aula' ? t('mp.gerarAula') : kind === 'workshop' ? t('mp.gerarWorkshop') : t('mp.gerarDiagnostico')
  const novaPendente = versoes.length > 1 && versoes[0] && !versoes[0].atual
  const seletorAutor =
    kind === 'aula' ? (
      <select
        value={vpAula}
        onChange={(e) => {
          const v = e.target.value as VersaoAulaUi
          setVpAula(v)
          definirVersaoAula(topicId, v)
        }}
        title={t('mp.versaoPromptAula')}
        aria-label={t('mp.versaoPromptAula')}
      >
        <option value="1.0">{t('mp.autorV10')}</option>
        <option value="1.1">{t('mp.autorV11')}</option>
      </select>
    ) : null

  return (
    <article className="mp-unidade" ref={topo}>
      <button className="btn btn-secondary btn-sm mp-voltar" onClick={onVoltar}>{t('mp.voltarLista')}</button>
      <header className="mp-unidade-cab">
        <span className={`mp-tipo mp-tipo-${unidade.tipo}`}>{t(`mp.tipoU.${unidade.tipo}` as 'mp.tipoU.aula')}</span>
        <h2>
          {unidade.localId} · {unidade.titulo}
        </h2>
        <p className="mp-pergunta">{unidade.perguntaCentral}</p>
        {unidade.preRequisitos.length > 0 && <p className="mp-dica">{t('mp.preRequisito', { ids: unidade.preRequisitos.join(', ') })}</p>}
      </header>

      {erro && <p className="mp-erro">{erro}</p>}
      <StatusRun run={emCurso ?? (ultimo && ultimo.status !== 'ok' ? ultimo : null)} onCancelar={emCurso ? () => acao(() => window.api.estudos.v2Cancelar(emCurso.id)) : undefined} onTentar={() => gerar(true)} />

      {!artId && !emCurso && (
        <div className="mp-gerar">
          <button className="btn btn-primary" onClick={() => gerar(false)}>{rotuloGerar}</button>
          {seletorAutor}
          {kind === 'workshop' && <span className="mp-dica">{t('mp.workshopDica')}</span>}
        </div>
      )}

      {artId != null && (
        <details className="mp-mais">
          <summary>{novaPendente ? `⋯ ${t('mp.versoesERegenerar')} · ${t('mp.novaVersaoPronta')}` : `⋯ ${t('mp.versoesERegenerar')}`}</summary>
          <div className="mp-versoes">
            <select value={artId} onChange={(e) => setVerId(Number(e.target.value))}>
              {versoes.map((v) => (
                <option key={v.id} value={v.id}>
                  {t('mp.versao', { versao: v.version })}
                  {kind === 'aula' ? ` · ${rotuloOrigem(v.promptId)}` : ''}
                  {v.atual ? ` (${t('mp.versaoAtual')})` : ''}
                </option>
              ))}
            </select>
            {versoes.find((v) => v.id === artId && !v.atual) && (
              <button className="btn btn-secondary btn-sm" onClick={() => acao(() => window.api.estudos.v2Selecionar(artId))}>{t('mp.usarEstaVersao')}</button>
            )}
          </div>
          {!emCurso && (
            <div className="mp-gerar">
              <input placeholder={kind === 'aula' ? t('mp.pedidoAula') : t('mp.pedidoDiagnostico')} value={pedido} onChange={(e) => setPedido(e.target.value)} />
              {seletorAutor}
              <button className="btn btn-secondary btn-sm" onClick={() => gerar(true)}>{t('mp.gerarNovaVersao')}</button>
            </div>
          )}
          {kind === 'aula' ? (
            <div>
              <span className="mp-dica">{t('mp.rt.titulo')}</span>
              <RevisaoTecnicaV2 topicId={topicId} artifactId={artId} />
            </div>
          ) : (
            <p className="mp-dica">{t('mp.revisaoTecnicaStatus', { status: t(STATUS_RT[unidade.revisaoTecnica]) })}</p>
          )}
        </details>
      )}

      {kind === 'aula' && painel.ativa && (
        <AutoriaExternaV2
          topicId={topicId}
          unitUid={unidade.uid}
          curriculoId={painel.ativa.id}
          onImportada={(r) => {
            window.api.estudos.v2Versoes(unidade.uid, kind).then(setVersoes)
            setVerId(r.virouAtual ? null : r.artifactId)
          }}
        />
      )}

      {kind === 'aula' && markdown != null && (
        <>
          {proveniencia && artId != null && <p className="mp-proveniencia">{textoProveniencia(proveniencia, versoes.find((v) => v.id === artId)?.version ?? null)}</p>}
          {unidade.revisaoTecnica === 'nao-revisado' && <p className="mp-dica">{t('mp.semRevisaoTecnica')}</p>}
          {unidade.revisaoTecnica === 'bloqueado' && <p className="mp-aviso mp-aviso-forte">{t('mp.rt.bloqueadoAviso')}</p>}
          {artId != null && <TutorV2 topicId={topicId} aulaArtifactId={artId} />}
          {slotTutor?.({ aulaArtifactId: artId, markdown })}
          <div className="mp-md mp-aula">{renderMarkdown(semTituloDuplicado(markdown, unidade.titulo), { rico: true })}</div>
          <section className="mp-pratica">
            <h2>{t('mp.praticar')}</h2>
            {pratica ? (
              <>
                <MaterialV2View material={pratica} onMaterial={setPratica} onErro={setErro} />
                <details className="mp-mais">
                  <summary>⋯ {t('mp.rt.tituloPratica')}</summary>
                  <RevisaoTecnicaV2 topicId={topicId} artifactId={pratica.id} />
                </details>
              </>
            ) : runPratica ? (
              <div className="mp-status"><span className="mp-spin" aria-hidden /> {t('mp.gerando')}</div>
            ) : (
              <>
                <p className="mp-dica">{t('mp.praticaDica')}</p>
                <button className="btn btn-primary" onClick={() => acao(() => window.api.estudos.v2GerarPratica(topicId, artId!))}>{t('mp.gerarPratica')}</button>
              </>
            )}
          </section>
        </>
      )}

      {kind !== 'aula' && material && (
        <>
          {kind === 'diagnostico' && <p className="mp-dica">{t('mp.diagnosticoIntro')} {t('mp.diagnosticoOpcional')}</p>}
          {kind === 'workshop' && <p className="mp-dica">{t('mp.workshopEtapas')}</p>}
          <MaterialV2View material={material} onMaterial={setMaterial} onErro={setErro} />
        </>
      )}

      <footer className="mp-rodape">
        {onRevisar && (
          <button className="btn btn-secondary btn-sm" onClick={onRevisar}>{t('mp.rev.revisarUnidade')}</button>
        )}
        {kind === 'diagnostico' && !unidade.concluida && (
          <button className="btn btn-secondary btn-sm" onClick={() => acao(() => window.api.estudos.v2PularUnidade(topicId, unidade.uid, !unidade.pulada))}>
            {unidade.pulada ? t('mp.desfazerPular') : t('mp.pularSondagem')}
          </button>
        )}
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
                <span className={`mp-sit mp-sit-${c.situacao}`}>{t(`mp.sit.${c.situacao}` as 'mp.sit.atende')}</span>
                {c.autonomia === 'com-apoio' ? <span className="mp-dica"> ({t('mp.cond.comApoio')})</span> : null} {c.texto}
              </li>
            ))}
          </ul>
        </details>
      )}
    </article>
  )
}
