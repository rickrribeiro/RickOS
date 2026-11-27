import React, { useEffect, useState } from 'react'
import type { ItemVisivelV2, MaterialV2 } from '../../../../shared/estudosV2'
import { t } from '../../../i18n'
import { renderMarkdown } from '../markdown'
import { pedirTutorNoExercicio } from './TutorV2'

/**
 * Itens de prática, diagnóstico e workshop. Cada item separa: enunciado → (pista, por ação) →
 * resposta (rascunho salvo localmente, tentativa imutável só ao registrar) → feedback da avaliação
 * → solução/guia (só por ação explícita, com confirmação). O servidor decide a condição da
 * tentativa; a tela só mostra como a próxima resposta vai contar.
 */
const lerRascunho = (k: string): string => {
  try {
    return localStorage.getItem(k) ?? ''
  } catch {
    return ''
  }
}
const gravarRascunho = (k: string, v: string): void => {
  try {
    if (v) localStorage.setItem(k, v)
    else localStorage.removeItem(k)
  } catch { /* sem storage */ }
}

export function MaterialV2View({ material, onMaterial, onErro }: { material: MaterialV2; onMaterial: (m: MaterialV2) => void; onErro: (e: string) => void }): React.ReactElement {
  const acao = async (fn: () => Promise<MaterialV2>): Promise<void> => {
    try {
      onMaterial(await fn())
    } catch (e) {
      onErro(e instanceof Error ? e.message : String(e))
    }
  }
  const sugeridos = material.cartoes.filter((c) => c.status === 'suggested')
  return (
    <div className="mp-material">
      {material.apresentacaoMarkdown && <div className="mp-md mp-intro">{renderMarkdown(material.apresentacaoMarkdown)}</div>}
      {material.sequenciaAviso && <p className="mp-aviso">{material.sequenciaAviso}</p>}
      {material.itens.map((it, i) => (
        <Item key={it.id} n={i + 1} material={material} item={it} acao={acao} onErro={onErro} />
      ))}
      {material.entregaMarkdown && (
        <section className="mp-bloco-leve">
          <h3>{t('mp.entrega')}</h3>
          <div className="mp-md">{renderMarkdown(material.entregaMarkdown)}</div>
        </section>
      )}
      {material.orientacoesMarkdown && (
        <details className="mp-reservado">
          <summary>{t('mp.orientacoes')}</summary>
          <div className="mp-md">{renderMarkdown(material.orientacoesMarkdown)}</div>
        </details>
      )}
      {material.pendencias.length > 0 && (
        <details className="mp-reservado">
          <summary>{t('mp.pendencias')}</summary>
          <div className="mp-md">{renderMarkdown(material.pendencias.join('\n\n'))}</div>
        </details>
      )}
      {material.kind === 'pratica' && (
        <section className="mp-cartoes">
          <h3>{t('mp.cartoes')}</h3>
          {!material.cartoes.length && <p className="mp-dica">{material.semCartoesMotivo ?? t('mp.semCartoes')}</p>}
          {sugeridos.length > 1 && (
            <button className="btn btn-secondary btn-sm" onClick={() => window.api.estudos.v2AprovarCartoes(sugeridos.map((c) => c.id)).then(() => window.api.estudos.v2Material(material.id)).then(onMaterial)}>
              {t('mp.aprovarTodos', { n: sugeridos.length })}
            </button>
          )}
          {material.cartoes.map((c) => (
            <div key={c.id} className={`mp-cartao ${c.status}`}>
              <div className="mp-cartao-cab">
                {c.categoria && <span className="mp-tipo">{c.categoria}</span>}
                <span className="mp-dica">{c.status === 'suggested' ? t('mp.cartaoSugerido') : t('mp.cartaoAtivo')}</span>
              </div>
              <div className="mp-md">{renderMarkdown(c.front)}</div>
              <div className="mp-md mp-verso">{renderMarkdown(c.back)}</div>
              {c.reading && <div className="mp-dica">{c.reading}</div>}
              {c.example && <div className="mp-dica">{c.example}</div>}
              {c.status === 'suggested' && (
                <div className="mp-acoes">
                  <button className="btn btn-primary btn-sm" onClick={() => window.api.estudos.v2AprovarCartoes([c.id]).then(() => window.api.estudos.v2Material(material.id)).then(onMaterial)}>{t('mp.aprovarCartao')}</button>
                  <button className="btn btn-secondary btn-sm" onClick={() => window.api.estudos.v2RecusarCartoes([c.id]).then(() => window.api.estudos.v2Material(material.id)).then(onMaterial)}>{t('mp.recusarCartao')}</button>
                </div>
              )}
            </div>
          ))}
        </section>
      )}
    </div>
  )
}

const CONDICAO: Record<string, 'mp.cond.independente' | 'mp.cond.comApoio' | 'mp.cond.solucaoVisivel'> = { independente: 'mp.cond.independente', 'com-apoio': 'mp.cond.comApoio', 'solucao-visivel': 'mp.cond.solucaoVisivel' }

function Item({ n, material, item, acao, onErro }: { n: number; material: MaterialV2; item: ItemVisivelV2; acao: (fn: () => Promise<MaterialV2>) => Promise<void>; onErro: (e: string) => void }): React.ReactElement {
  const chaveRascunho = `rickos:v2rascunho:${material.uid}:${item.id}`
  const [resposta, setResposta] = useState(() => lerRascunho(chaveRascunho))
  const [auto, setAuto] = useState<'consegui' | 'parcial' | 'nao-consegui' | 'pulei' | ''>('')
  const [enviando, setEnviando] = useState(false)
  useEffect(() => gravarRascunho(chaveRascunho, resposta), [chaveRascunho, resposta])

  if (item.bloqueada)
    return (
      <section className="mp-tarefa mp-bloqueada">
        <h3>{t('mp.etapa', { n })}</h3>
        <p className="mp-dica">{t('mp.etapaBloqueada')}</p>
      </section>
    )

  async function registrar(): Promise<void> {
    setEnviando(true)
    try {
      const r = await window.api.estudos.v2Responder({ artifactId: material.id, itemId: item.id, answer: resposta, idempotencyKey: `${material.uid}:${item.id}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`, autoavaliacao: auto || null })
      setResposta('')
      gravarRascunho(chaveRascunho, '')
      await acao(async () => r.material)
    } catch (e) {
      onErro(e instanceof Error ? e.message : String(e))
    }
    setEnviando(false)
  }

  const ultima = item.tentativas[item.tentativas.length - 1]
  return (
    <section className="mp-tarefa">
      <h3>
        {material.sequencial ? t('mp.etapa', { n }) : item.id}
        {item.titulo ? ` · ${item.titulo}` : ''}
      </h3>
      <div className="mp-md">{renderMarkdown(item.enunciadoMarkdown)}</div>
      {item.recursos.length > 0 && <p className="mp-dica">{t('mp.recursos')}: {item.recursos.join(' · ')}</p>}
      {item.requisitosExternos.length > 0 && <p className="mp-aviso">{t('mp.requisitosExternos')}: {item.requisitosExternos.join(' · ')}</p>}

      {material.kind === 'pratica' && (
        <div className="mp-mede">
          <span className="mp-dica">{t('mp.medeTitulo')}</span>
          {item.competenciaDescrita && <span className="mp-dica"> {t('mp.materialIndica', { texto: item.competenciaDescrita })}</span>}
          {item.criteriosDisponiveis.map((c) => {
            const marcado = item.criteriosMedidos.some((m) => m.uid === c.uid)
            return (
              <label key={c.uid} className="mp-check-criterio">
                <input type="checkbox" checked={marcado} disabled={!item.associacaoEditavel} onChange={(e) => acao(() => window.api.estudos.v2Associar(material.id, item.id, c.uid, e.target.checked))} /> {c.texto}
              </label>
            )
          })}
          {!item.criteriosMedidos.length && <span className="mp-dica">{t('mp.formativo')}</span>}
        </div>
      )}

      {item.temPista && !item.pista && (
        <button className="btn btn-secondary btn-sm" onClick={() => acao(() => window.api.estudos.v2Pista(material.id, item.id))} title={t('mp.pistaDica')}>
          {t('mp.verPista')}
        </button>
      )}
      {item.pista && (
        <div className="mp-pista">
          <strong>{t('mp.pista')}</strong>
          <div className="mp-md">{renderMarkdown(item.pista)}</div>
        </div>
      )}

      {material.kind === 'pratica' && !item.solucao && (
        <button className="btn btn-link btn-sm mp-revelar" title={t('mp.pistaDica')} onClick={() => pedirTutorNoExercicio({ artifactId: material.id, itemId: item.id, modo: item.tentativas.length ? 'feedback' : 'pista' })}>
          💬 {item.tentativas.length ? t('mp.tutor.discutir') : t('mp.tutor.pistaTutor')}
        </button>
      )}
      {item.indisponivel ? (
        <p className="mp-dica">{t('mp.pulada')}</p>
      ) : (
        <div className="mp-resposta">
          <label>{item.tentativas.length ? t('mp.novaResposta') : t('mp.suaResposta')}</label>
          <textarea rows={4} value={resposta} onChange={(e) => setResposta(e.target.value)} />
          <div className="mp-opcoes">
            <span className="mp-dica">{t('mp.contaComo', { condicao: t(CONDICAO[item.proximaCondicao]) })}</span>
            {material.kind !== 'pratica' && (
              <select value={auto} onChange={(e) => setAuto(e.target.value as typeof auto)} title={t('mp.autoavaliacao')}>
                <option value="">{t('mp.autoavaliacao')}</option>
                <option value="consegui">{t('mp.auto.consegui')}</option>
                <option value="parcial">{t('mp.auto.parcial')}</option>
                <option value="nao-consegui">{t('mp.auto.naoConsegui')}</option>
                <option value="pulei">{t('mp.auto.pulei')}</option>
              </select>
            )}
          </div>
          <div className="mp-acoes">
            <button className="btn btn-primary btn-sm" onClick={registrar} disabled={!resposta.trim() || enviando}>{t('mp.registrar')}</button>
            {(item.requisitosExternos.length > 0 || material.sequencial) && !item.tentativas.length && (
              <button className="btn btn-secondary btn-sm" onClick={() => acao(() => window.api.estudos.v2Indisponivel(material.id, item.id, item.requisitosExternos.length ? 'recurso' : 'desistencia'))}>
                {item.requisitosExternos.length ? t('mp.recursoIndisponivel') : t('mp.pularEtapa')}
              </button>
            )}
          </div>
        </div>
      )}

      {item.tentativas.map((tt) => (
        <div key={tt.uid} className="mp-tentativa">
          <div className="mp-dica">{t('mp.tentativaDe', { quando: tt.createdAt.slice(0, 16).replace('T', ' '), condicao: t(CONDICAO[tt.condition] ?? 'mp.cond.independente') })}</div>
          <blockquote>{tt.answer}</blockquote>
          {tt.feedback ? (
            <div className="mp-feedback">
              <strong>{t('mp.feedback')}</strong>
              <div className="mp-md">{renderMarkdown(tt.feedback.markdown)}</div>
              <ul className="mp-resultados">
                {tt.feedback.resultados.map((r) => (
                  <li key={r.criterio}>
                    <span className={`mp-sit mp-sit-${r.resultado}`}>{t(`mp.sit.${r.resultado}` as 'mp.sit.atende')}</span> {r.formativo ? t('mp.criterioFormativo') : item.criteriosMedidos.find((c) => c.uid === r.criterio)?.texto ?? r.criterio}
                  </li>
                ))}
              </ul>
              <span className="mp-dica">{t('mp.avaliacaoIa')}</span>
            </div>
          ) : tt.avaliando ? (
            <div className="mp-status"><span className="mp-spin" aria-hidden /> {t('mp.avaliando')}</div>
          ) : (
            (material.kind === 'pratica' || item.criteriosMedidos.length > 0) && (
              <button className="btn btn-secondary btn-sm" onClick={() => window.api.estudos.v2Avaliar(tt.uid).catch((e: unknown) => onErro(e instanceof Error ? e.message : String(e)))}>{t('mp.pedirFeedback')}</button>
            )
          )}
        </div>
      ))}
      {ultima && material.kind !== 'pratica' && item.apoios && item.apoios.length > 0 && (
        <details className="mp-reservado">
          <summary>{t('mp.apoios')}</summary>
          <ul>{item.apoios.map((a) => <li key={a}>{a}</li>)}</ul>
        </details>
      )}

      {item.solucao ? (
        <details className="mp-reservado" open>
          <summary>{material.kind === 'pratica' ? t('mp.solucao') : t('mp.guiaAvaliador')}</summary>
          {material.kind !== 'pratica' && <p className="mp-dica">{t('mp.guiaAvaliadorDica')}</p>}
          <div className="mp-md">{renderMarkdown(item.solucao)}</div>
        </details>
      ) : (
        <button
          className="btn btn-link btn-sm mp-revelar"
          onClick={() => {
            if (window.confirm(t('mp.confirmarRevelar'))) void acao(() => window.api.estudos.v2Revelar(material.id, item.id))
          }}
        >
          {material.kind === 'pratica' ? t('mp.verSolucao') : t('mp.verGuia')}
        </button>
      )}
    </section>
  )
}
