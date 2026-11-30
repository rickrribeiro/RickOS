import React, { useEffect, useMemo, useState } from 'react'
import type { ObraResumo } from '../../../../shared/entretenimento'
import type { ConsultaRadar, EscopoRadar, NovidadeRadar, PlanoRadar } from '../../../../shared/entretenimentoRadar'
import { openExternal } from '../../../api/createApi'
import { fmtDateTime, t } from '../../../i18n'
import { novoReqId, resumoDaObra, rotuloTipo, textoData, textoLancamento } from '../lib/rotulos'
import { useUIStore } from '../../../store/uiStore'
import { useEntStore } from '../store/entStore'
import { useRadarStore } from '../store/radarStore'
import { BotaoPasso } from './Itens'
import { Capa, Confirmar, Modal } from './ui'

/**
 * Botão que dispara o Gemini (o ÚNICO caminho para a IA no módulo). Mostra antes quantas obras e
 * chamadas, e pede confirmação. `rotulo` muda para obra/franquia.
 */
export function BotaoVerificar({ escopo, rotulo, compacto }: { escopo: EscopoRadar; rotulo?: string; compacto?: boolean }): React.ReactElement {
  const verificar = useRadarStore((s) => s.verificar)
  const rodando = useRadarStore((s) => !!s.estado?.rodando)
  const [plano, setPlano] = useState<PlanoRadar | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [abrindo, setAbrindo] = useState(false)
  return (
    <>
      <button
        type="button"
        className={compacto ? 'btn btn-sm btn-secondary' : 'btn btn-primary'}
        disabled={rodando || abrindo}
        onClick={async () => {
          setAbrindo(true)
          setErro(null)
          try {
            setPlano(await window.api.ent.radarPlano(escopo))
          } catch (e) {
            setErro(e instanceof Error ? e.message : t('ent.erro.generico'))
          } finally {
            setAbrindo(false)
          }
        }}
      >
        {rodando ? t('ent.radar.verificando') : (rotulo ?? t('ent.radar.verificar'))}
      </button>
      {erro && <span className="ent-erro">{erro}</span>}
      {plano &&
        (plano.obras ? (
          <Confirmar
            acao={t('ent.radar.verificar')}
            perigo={false}
            texto={`${t('ent.radar.confirma', { count: plano.obras })} ${plano.chamadas > 1 ? t('ent.radar.confirmaLotes', { count: plano.chamadas }) : t('ent.radar.confirmaUma')} ${t('ent.radar.confirmaCusto', { modelo: plano.modelo })}`}
            onClose={() => setPlano(null)}
            onConfirm={() => verificar(escopo)}
          />
        ) : (
          <Modal titulo={t('ent.radar.verificar')} onClose={() => setPlano(null)}>
            <p className="ent-confirma">{t('ent.erro.radarNadaUi')}</p>
            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setPlano(null)}>
                {t('ent.acao.fechar')}
              </button>
            </div>
          </Modal>
        ))}
    </>
  )
}

function Fontes({ urls }: { urls: string[] }): React.ReactElement | null {
  if (!urls.length) return null
  return (
    <span className="ent-radar-fontes">
      {urls.slice(0, 3).map((u, i) => (
        <button key={u} type="button" className="ent-link" onClick={(e) => (e.stopPropagation(), openExternal(u))} title={u}>
          {t('ent.radar.fonte', { n: i + 1 })} ↗
        </button>
      ))}
    </span>
  )
}

function ItemNovidade({ n, onAbrir }: { n: NovidadeRadar; onAbrir: (id: number) => void }): React.ReactElement {
  const marcar = useRadarStore((s) => s.marcar)
  const carregar = useRadarStore((s) => s.carregar)
  const [adicionar, setAdicionar] = useState(false)
  const franquias = useEntStore((s) => s.franquias)
  const quando = n.situacao === 'anunciado' ? textoData(n.data, n.precisao) : n.data ? textoData(n.data, n.precisao) : null
  return (
    <li className={`ent-radar-item ${n.status === 'nova' ? 'nova' : ''} ${n.status === 'dispensada' ? 'dispensada' : ''}`} onClick={() => !n.relacionada && onAbrir(n.obraId)}>
      <Capa nome={n.relacionada ? null : n.capa} titulo={n.relacionada?.titulo ?? n.obraTitulo} tamanho="p" />
      <div className="ent-continuar-t">
        <span className="t">{n.relacionada ? n.relacionada.titulo : `${n.obraTitulo}: ${textoLancamento(n)}`}</span>
        <span className="s">
          {n.relacionada ? `${rotuloTipo(n.relacionada.tipo)} · ${t('ent.radar.daFranquia', { obra: n.franquiaTitulo ?? n.obraTitulo })}` : rotuloTipo(n.obraTipo)}
          {n.situacao === 'anunciado' ? ` · ${n.data && n.precisao !== 'desconhecida' ? t('ent.radar.previsto', { data: quando ?? '' }) : t('ent.radar.semDataAnunciada')}` : quando ? ` · ${quando}` : ''}
          {!n.acionavel && ` · ${t('ent.radar.jaConsumido')}`}
        </span>
        <Fontes urls={n.fontes} />
      </div>
      <div className="ent-continuar-a" onClick={(e) => e.stopPropagation()}>
        {n.relacionada && n.status !== 'adicionada' && (
          <button type="button" className="ent-passo compacto" onClick={() => setAdicionar(true)}>
            {t('ent.radar.adicionar')}
          </button>
        )}
        {n.status === 'nova' && (
          <button type="button" className="ent-passo secundario compacto" onClick={() => void marcar(n.id, 'vista')}>
            {t('ent.radar.vista')}
          </button>
        )}
        {n.status === 'dispensada' ? (
          <button type="button" className="ent-passo secundario compacto" onClick={() => void marcar(n.id, 'vista')}>
            {t('ent.radar.recuperar')}
          </button>
        ) : (
          n.status !== 'adicionada' && (
            <button type="button" className="ent-passo secundario compacto" onClick={() => void marcar(n.id, 'dispensada')} title={t('ent.radar.dispensarDica')}>
              {t('ent.radar.dispensar')}
            </button>
          )
        )}
      </div>
      {adicionar && n.relacionada && (
        <span onClick={(e) => e.stopPropagation()}>
          <Confirmar
            acao={t('ent.radar.adicionar')}
            perigo={false}
            texto={t('ent.radar.adicionarConfirma', {
              titulo: n.relacionada.titulo,
              tipo: rotuloTipo(n.relacionada.tipo),
              franquia: franquias.find((f) => f.id === n.relacionada!.franquiaId)?.titulo ?? '—'
            })}
            onClose={() => setAdicionar(false)}
            onConfirm={async () => {
              const r = n.relacionada!
              const o = await window.api.ent.adicionarRelacionada(n.id, { titulo: r.titulo, tipo: r.tipo, franquiaId: r.franquiaId, status: 'quero' }, novoReqId())
              useEntStore.getState().aplicar(o)
              await carregar()
            }}
          />
        </span>
      )}
    </li>
  )
}

/** Obra com conteúdo já lançado que ainda não consumi (calculado aqui, com o último fato confirmado). */
function Pendente({ o, onAbrir }: { o: ObraResumo; onAbrir: (id: number) => void }): React.ReactElement {
  return (
    <li className="ent-radar-item nova" onClick={() => onAbrir(o.id)}>
      <Capa nome={o.capa} titulo={o.titulo} tamanho="p" />
      <div className="ent-continuar-t">
        <span className="t">{o.titulo}</span>
        <span className="s">
          {t('ent.radar.saiu', { lancamento: textoLancamento(o.ultimoLancado!) })} · {t('ent.radar.voceEsta', { progresso: resumoDaObra(o.tipo, o.status, o.ciclo) })}
        </span>
        <Fontes urls={o.ultimoLancado?.fontes ?? []} />
      </div>
      <div className="ent-continuar-a" onClick={(e) => e.stopPropagation()}>
        <BotaoPasso obra={o} compacto />
      </div>
    </li>
  )
}

/** Pendentes priorizados: favoritos, em andamento, depois o resto (pelo título). */
export function pendentes(obras: ObraResumo[], favFranquias: Set<number>): ObraResumo[] {
  const peso = (o: ObraResumo): number => (o.favorito || (o.franquiaId != null && favFranquias.has(o.franquiaId)) ? 2 : 0) + (o.status === 'andamento' ? 1 : 0)
  return obras.filter((o) => o.emDia === 'atrasado' && o.ultimoLancado && o.status !== 'abandonado' && o.tipo !== 'livro').sort((a, b) => peso(b) - peso(a) || a.titulo.localeCompare(b.titulo))
}

function Consulta({ c }: { c: ConsultaRadar }): React.ReactElement {
  const usd = (v: number | null): string => (v == null ? '—' : `US$ ${v.toFixed(v < 0.01 ? 4 : 3)}`)
  return (
    <tr>
      <td>{fmtDateTime(c.inicio, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
      <td>{t(`ent.radar.status.${c.status}` as 'ent.radar.status.ok')}</td>
      <td>{c.obras}</td>
      <td>{Object.values(c.desfechos).filter((d) => d === 'inconclusivo' || d === 'erro').length}</td>
      <td>{c.pesquisas ?? '—'}</td>
      <td>{c.tokensEntrada != null ? `${c.tokensEntrada} / ${c.tokensSaida}` : '—'}</td>
      <td title={t('ent.radar.custoDica')}>
        {usd(c.custoInferenciaUsd)}
        {c.custoPesquisaMaxUsd ? ` + ≤ ${usd(c.custoPesquisaMaxUsd)}` : ''}
      </td>
      <td>{c.modelo ?? '—'}</td>
    </tr>
  )
}

const PREF_LEMBRETE = 'ent_radar_lembrete_dispensado'

/** Lembrete de melhoria futura (dispensável; a preferência fica nas Configurações do servidor). */
function Lembrete({ modelo }: { modelo: string }): React.ReactElement | null {
  const [visivel, setVisivel] = useState(false)
  const setPage = useUIStore((s) => s.setPage)
  useEffect(() => {
    let vivo = true
    void window.api.settings
      .get(PREF_LEMBRETE)
      .then((v) => vivo && setVisivel(v !== '1'))
      .catch(() => undefined)
    return () => {
      vivo = false
    }
  }, [])
  if (!visivel) return null
  return (
    <div className="ent-radar-lembrete">
      <span>
        {t('ent.radar.lembrete')} {t('ent.radar.modeloAtual', { modelo })}
      </span>
      <span className="ent-radar-lembrete-a">
        <button type="button" className="ent-link" onClick={() => setPage('settings')} title={t('ent.radar.configurarModeloDica')}>
          {t('ent.radar.configurarModelo')}
        </button>
        <button
          type="button"
          className="ent-link"
          onClick={() => {
            setVisivel(false)
            void window.api.settings.set(PREF_LEMBRETE, '1').catch(() => undefined)
          }}
        >
          {t('ent.radar.dispensarLembrete')}
        </button>
      </span>
    </div>
  )
}

/** Aba Radar: botão, estado da última verificação, novidades e o que saiu e ainda não vi. */
export function Radar({ onAbrirObra }: { onAbrirObra: (id: number) => void }): React.ReactElement {
  const obras = useEntStore((s) => s.obras)
  const franquias = useEntStore((s) => s.franquias)
  const { estado, novidades, dispensadas, mostrarDispensadas, carregado } = useRadarStore()
  const [historico, setHistorico] = useState(false)
  const favF = useMemo(() => new Set(franquias.filter((f) => f.favorito).map((f) => f.id)), [franquias])
  const pend = useMemo(() => pendentes(obras, favF), [obras, favF])
  // novidades de conteúdo que já viraram "pendentes" (episódio/capítulo/temporada) não se repetem
  const visiveis = novidades.filter((n) => n.relacionada || n.situacao === 'anunciado' || !['episodio', 'capitulo', 'temporada'].includes(n.tipo) || dispensadas)
  const lancadas = visiveis.filter((n) => !n.relacionada && n.situacao === 'lancado')
  const anunciadas = visiveis.filter((n) => !n.relacionada && n.situacao === 'anunciado')
  const relacionadas = visiveis.filter((n) => n.relacionada)
  const ultima = estado?.ultima ?? []
  const inconclusivas = [...new Set(ultima.flatMap((c) => Object.entries(c.desfechos).filter(([, d]) => d === 'inconclusivo' || d === 'erro').map(([id]) => Number(id))))].filter((id) => obras.some((o) => o.id === id))
  const fontes = ultima.flatMap((c) => c.fontes)
  const sugestoes = ultima.map((c) => c.sugestoesHtml).filter((h): h is string => !!h)
  const statusUltima = ultima.some((c) => c.status === 'erro') ? 'erro' : ultima.some((c) => c.status === 'parcial') ? 'parcial' : ultima[0]?.status

  if (!carregado || !estado) return <div className="ent-estado">{t('ent.bib.carregando')}</div>
  return (
    <div className="ent-radar">
      <div className="ent-radar-cab">
        <div>
          <div className="ent-radar-n">{t('ent.radar.monitoradas', { count: estado.monitoradas })}</div>
          <div className="ent-radar-ultima">
            {estado.rodando
              ? estado.rodando.chamadas > 1
                ? t('ent.radar.rodandoLotes', { count: estado.rodando.obras, feitas: estado.rodando.feitas, total: estado.rodando.chamadas })
                : t('ent.radar.rodando', { count: estado.rodando.obras })
              : ultima.length
                ? `${t('ent.radar.ultima', { data: fmtDateTime(ultima[ultima.length - 1].inicio, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) })} · ${t(`ent.radar.status.${statusUltima}` as 'ent.radar.status.ok')}`
                : t('ent.radar.nunca')}
          </div>
          {!estado.rodando && ultima.find((c) => c.erro)?.erro && (
            <div className="ent-erro" title={ultima.find((c) => c.erro)!.detalhe ?? undefined}>
              {ultima.find((c) => c.erro)!.erro}
            </div>
          )}
        </div>
        <div className="ent-radar-acoes">
          {inconclusivas.length > 0 && !estado.rodando && <BotaoVerificar compacto escopo={{ tipo: 'obras', ids: inconclusivas }} rotulo={t('ent.radar.reconsultar', { count: inconclusivas.length })} />}
          <BotaoVerificar escopo={{ tipo: 'todas' }} />
        </div>
      </div>

      {/* resultados de pesquisa da IA, não fatos infalíveis: aviso permanente */}
      <p className="ent-radar-aviso">ⓘ {t('ent.radar.aviso')}</p>
      <Lembrete modelo={estado.modelo} />

      {!ultima.length && !pend.length && !novidades.length ? (
        <p className="ent-sem-resultado">{estado.monitoradas ? t('ent.radar.vazioNunca') : t('ent.radar.vazioSemObras')}</p>
      ) : (
        <>
          {(pend.length > 0 || lancadas.length > 0) && (
            <section className="ent-visao-sec">
              <h3>
                <span>{t('ent.radar.disponivel')}</span>
              </h3>
              <ul className="ent-continuar">
                {pend.map((o) => (
                  <Pendente key={`p${o.id}`} o={o} onAbrir={onAbrirObra} />
                ))}
                {lancadas.map((n) => (
                  <ItemNovidade key={n.id} n={n} onAbrir={onAbrirObra} />
                ))}
              </ul>
            </section>
          )}
          {anunciadas.length > 0 && (
            <section className="ent-visao-sec">
              <h3>
                <span>{t('ent.radar.anunciado')}</span>
              </h3>
              <ul className="ent-continuar">
                {anunciadas.map((n) => (
                  <ItemNovidade key={n.id} n={n} onAbrir={onAbrirObra} />
                ))}
              </ul>
            </section>
          )}
          {relacionadas.length > 0 && (
            <section className="ent-visao-sec">
              <h3>
                <span>{t('ent.radar.relacionadas')}</span>
              </h3>
              <ul className="ent-continuar">
                {relacionadas.map((n) => (
                  <ItemNovidade key={n.id} n={n} onAbrir={onAbrirObra} />
                ))}
              </ul>
            </section>
          )}
          {ultima.length > 0 && statusUltima !== 'erro' && !pend.length && !visiveis.length && <p className="ent-sem-resultado">{t('ent.radar.semNovidades')}</p>}
        </>
      )}

      <div className="ent-radar-rodape">
        <label className="ent-check">
          <input type="checkbox" checked={dispensadas} onChange={(e) => void mostrarDispensadas(e.target.checked)} />
          {t('ent.radar.mostrarDispensadas')}
        </label>
        <button type="button" className="ent-limpar" onClick={() => setHistorico((h) => !h)} aria-expanded={historico}>
          {t('ent.radar.historico')}
        </button>
      </div>

      {(fontes.length > 0 || sugestoes.length > 0) && (
        <section className="ent-radar-google">
          <h4>{t('ent.radar.fontesConsulta')}</h4>
          <div className="ent-radar-fontes-lista">
            {fontes.slice(0, 12).map((f, i) => (
              <button key={`${f.uri}${i}`} type="button" className="ent-link" onClick={() => openExternal(f.uri)}>
                {f.titulo || f.uri} ↗
              </button>
            ))}
          </div>
          {/* Search Suggestions do Google: exibidas junto do resultado, como pedem os termos do grounding */}
          {sugestoes.slice(0, 1).map((h, i) => (
            <iframe key={i} className="ent-radar-sugestoes" title={t('ent.radar.sugestoes')} sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={h} />
          ))}
        </section>
      )}

      {historico && (
        <div className="ent-radar-hist">
          {estado.historico.length ? (
            <table>
              <thead>
                <tr>
                  <th>{t('ent.radar.h.quando')}</th>
                  <th>{t('ent.radar.h.estado')}</th>
                  <th>{t('ent.radar.h.obras')}</th>
                  <th>{t('ent.radar.h.inconclusivas')}</th>
                  <th>{t('ent.radar.h.pesquisas')}</th>
                  <th>{t('ent.radar.h.tokens')}</th>
                  <th>{t('ent.radar.h.custo')}</th>
                  <th>{t('ent.radar.h.modelo')}</th>
                </tr>
              </thead>
              <tbody>
                {estado.historico.map((c) => (
                  <Consulta key={c.id} c={c} />
                ))}
              </tbody>
            </table>
          ) : (
            <p className="ent-vazio-p">{t('ent.radar.nunca')}</p>
          )}
        </div>
      )}
    </div>
  )
}
