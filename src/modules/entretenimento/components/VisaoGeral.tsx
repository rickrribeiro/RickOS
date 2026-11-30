import React, { useMemo, useState } from 'react'
import { PRAZOS_ESQUECIDA, type ObraResumo, type StatusPessoal } from '../../../../shared/entretenimento'
import { contagens, montarVisao, type Parada } from '../../../../shared/entretenimentoVisao'
import { openExternal } from '../../../api/createApi'
import { t } from '../../../i18n'
import { resumoDaObra, rotuloTipo, textoProxima } from '../lib/rotulos'
import { useEntStore } from '../store/entStore'
import { BotaoPasso, passoPrincipal } from './Itens'
import { AtualizarLivro } from './Livros'
import { pendentes } from './Radar'
import { useRadarStore } from '../store/radarStore'
import { textoData, textoLancamento } from '../lib/rotulos'
import { Capa, Confirmar } from './ui'

/** Para onde os números do resumo levam: a aba e o filtro já aplicado. */
export type Destino = { aba: 'biblioteca' | 'livros'; status?: StatusPessoal; favoritos?: boolean }

interface Props {
  onNova: () => void
  onAbrirObra: (id: number, opts?: { progresso?: boolean }) => void
  onAbrirFranquia: (id: number) => void
  onIr: (d: Destino) => void
  onRadar: () => void
}

/** Página inicial do módulo: próximas ações, não painel de números. Só dados reais; nada de IA. */
export function VisaoGeral({ onNova, onAbrirObra, onAbrirFranquia, onIr, onRadar }: Props): React.ReactElement {
  const obras = useEntStore((s) => s.obras)
  const franquias = useEntStore((s) => s.franquias)
  const dias = useEntStore((s) => s.diasEsquecida)
  const definirDias = useEntStore((s) => s.definirDiasEsquecida)
  // "hoje" fixo durante a sessão da página: a lista não pula sozinha enquanto se usa
  const [hoje] = useState(() => new Date())
  const v = useMemo(() => montarVisao(obras, franquias, hoje, dias), [obras, franquias, hoje, dias])
  const c = useMemo(() => contagens(obras, franquias), [obras, franquias])
  const novidades = useRadarStore((s) => s.novidades)
  // novidades: o que já saiu e ainda não vi primeiro (favoritos e em andamento), depois anúncios novos
  const favF = useMemo(() => new Set(franquias.filter((f) => f.favorito).map((f) => f.id)), [franquias])
  const radar = useMemo(() => {
    const pend = pendentes(obras, favF).slice(0, 4)
    const anuncios = novidades.filter((n) => n.status === 'nova' && (n.situacao === 'anunciado' || n.relacionada || !['episodio', 'capitulo', 'temporada'].includes(n.tipo))).slice(0, Math.max(0, 5 - pend.length))
    return { pend, anuncios }
  }, [obras, favF, novidades])

  if (!obras.length)
    return (
      <div className="ent-vazia">
        <div className="ent-vazia-capas" aria-hidden>
          <span />
          <span />
          <span />
        </div>
        <h3>{t('ent.visao.vazia.titulo')}</h3>
        <p>{t('ent.visao.vazia.texto')}</p>
        <button type="button" className="btn btn-primary" onClick={onNova}>
          ＋ {t('ent.acao.adicionar')}
        </button>
      </div>
    )

  const numeros: { chave: string; n: number; livros: number; rotulo: string; destino: Omit<Destino, 'aba'> }[] = [
    { chave: 'andamento', n: c.biblioteca.andamento, livros: c.livros.andamento, rotulo: t('ent.visao.n.andamento'), destino: { status: 'andamento' } },
    { chave: 'quero', n: c.biblioteca.quero, livros: c.livros.quero, rotulo: t('ent.visao.n.quero'), destino: { status: 'quero' } },
    { chave: 'concluido', n: c.biblioteca.concluido, livros: c.livros.concluido, rotulo: t('ent.visao.n.concluido'), destino: { status: 'concluido' } },
    { chave: 'favoritos', n: c.biblioteca.favoritos, livros: c.livros.favoritos, rotulo: t('ent.visao.n.favoritos'), destino: { favoritos: true } }
  ]

  return (
    <div className="ent-visao">
      <div className="ent-resumo" role="list">
        {numeros.map((x) => (
          <div key={x.chave} className="ent-resumo-item" role="listitem">
            <button type="button" className="ent-resumo-n" onClick={() => onIr({ aba: 'biblioteca', ...x.destino })}>
              <b>{x.n}</b>
              <span>{x.rotulo}</span>
            </button>
            {x.livros > 0 && (
              <button type="button" className="ent-resumo-livros" onClick={() => onIr({ aba: 'livros', ...x.destino })}>
                {t('ent.visao.nLivros', { count: x.livros })}
              </button>
            )}
          </div>
        ))}
      </div>

      <div className="ent-visao-colunas">
        <div className="ent-visao-col">
          <Secao titulo={t('ent.visao.continuar')} mais={v.totais.continuar > v.continuar.length ? () => onIr({ aba: 'biblioteca', status: 'andamento' }) : undefined}>
            {v.continuar.length ? (
              <ul className="ent-continuar">
                {v.continuar.map((o) => (
                  <LinhaContinuar key={o.id} obra={o} onAbrir={() => onAbrirObra(o.id)} />
                ))}
              </ul>
            ) : (
              <p className="ent-vazio-p">{v.quero.length ? t('ent.visao.continuarVazioQuero') : t('ent.visao.continuarVazio')}</p>
            )}
          </Secao>

          {(v.paradas.length > 0 || v.continuar.length > 0) && (
            <Secao
              titulo={t('ent.visao.paradas')}
              extra={
                <label className="ent-prazo">
                  {t('ent.visao.prazo')}
                  <select value={dias} onChange={(e) => void definirDias(Number(e.target.value))} aria-label={t('ent.visao.prazoRotulo')}>
                    {PRAZOS_ESQUECIDA.map((d) => (
                      <option key={d} value={d}>
                        {t('ent.visao.dias', { count: d })}
                      </option>
                    ))}
                  </select>
                </label>
              }
            >
              {v.paradas.length ? (
                <ul className="ent-paradas">
                  {v.paradas.map((p) => (
                    <LinhaParada key={p.obra.id} parada={p} onAbrir={(prog) => onAbrirObra(p.obra.id, { progresso: prog })} />
                  ))}
                </ul>
              ) : (
                <p className="ent-vazio-p">{t('ent.visao.semParadas', { count: dias })}</p>
              )}
              {v.totais.paradas > v.paradas.length && <p className="ent-vazio-p">{t('ent.visao.maisParadas', { count: v.totais.paradas - v.paradas.length })}</p>}
            </Secao>
          )}
        </div>

        <div className="ent-visao-col">
          {(radar.pend.length > 0 || radar.anuncios.length > 0) && (
            <Secao titulo={t('ent.visao.novidades')} mais={onRadar}>
              <ul className="ent-quero">
                {radar.pend.map((o) => (
                  <li key={`p${o.id}`} className="ent-quero-item" onClick={() => onAbrirObra(o.id)}>
                    <Capa nome={o.capa} titulo={o.titulo} tamanho="p" />
                    <div className="ent-continuar-t">
                      <span className="t">{o.titulo}</span>
                      <span className="s">{t('ent.radar.saiu', { lancamento: textoLancamento(o.ultimoLancado!) })}</span>
                    </div>
                    <div className="ent-continuar-a">
                      <BotaoPasso obra={o} compacto />
                    </div>
                  </li>
                ))}
                {radar.anuncios.map((n) => (
                  <li key={n.id} className="ent-quero-item" onClick={onRadar}>
                    <Capa nome={n.relacionada ? null : n.capa} titulo={n.relacionada?.titulo ?? n.obraTitulo} tamanho="p" />
                    <div className="ent-continuar-t">
                      <span className="t">{n.relacionada ? n.relacionada.titulo : `${n.obraTitulo}: ${textoLancamento(n)}`}</span>
                      <span className="s">{n.situacao === 'anunciado' ? t('ent.radar.previsto', { data: textoData(n.data, n.precisao) }) : t('ent.radar.lancado')}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </Secao>
          )}

          {v.quero.length > 0 && (
            <Secao titulo={t('ent.visao.quero')} mais={v.totais.quero > v.quero.length ? () => onIr({ aba: 'biblioteca', status: 'quero' }) : undefined}>
              <ul className="ent-quero">
                {v.quero.map((o) => (
                  <LinhaQuero key={o.id} obra={o} onAbrir={() => onAbrirObra(o.id)} />
                ))}
              </ul>
            </Secao>
          )}

          {v.leitura.length > 0 && (
            <Secao titulo={t('ent.visao.leitura')} mais={() => onIr({ aba: 'livros', status: 'andamento' })}>
              <ul className="ent-leitura">
                {v.leitura.map(({ obra: o, dias: d }) => (
                  <li key={o.id}>
                    <button type="button" className="ent-leitura-t" onClick={() => onAbrirObra(o.id)}>
                      <span className="t">{o.titulo}</span>
                      {o.autor && <span className="s">{o.autor}</span>}
                    </button>
                    <span className="ent-leitura-p">
                      {resumoDaObra(o.tipo, o.status, o.ciclo)}
                      {d > 0 && <small> · {t('ent.visao.parado', { count: d })}</small>}
                    </span>
                    <span className="ent-leitura-a">
                      <AtualizarLivro obra={o} />
                    </span>
                  </li>
                ))}
              </ul>
            </Secao>
          )}

          {(v.favoritas.length > 0 || v.franquiasFavoritas.length > 0) && (
            <Secao titulo={t('ent.visao.favoritos')} mais={() => onIr({ aba: 'biblioteca', favoritos: true })}>
              <div className="ent-favs">
                {v.franquiasFavoritas.map((f) => (
                  <button key={`f${f.id}`} type="button" className="ent-fav-chip" onClick={() => onAbrirFranquia(f.id)} title={f.titulo}>
                    <Capa nome={f.capa ?? obras.find((o) => o.franquiaId === f.id && o.capa)?.capa ?? null} titulo={f.titulo} tamanho="p" />
                    <span>{f.titulo}</span>
                  </button>
                ))}
                {v.favoritas.map((o) => (
                  <button key={o.id} type="button" className="ent-fav-chip" onClick={() => onAbrirObra(o.id)} title={o.titulo}>
                    <Capa nome={o.capa} titulo={o.titulo} tamanho="p" />
                    <span>{o.titulo}</span>
                  </button>
                ))}
              </div>
            </Secao>
          )}
        </div>
      </div>
    </div>
  )
}

function Secao({ titulo, mais, extra, children }: { titulo: string; mais?: () => void; extra?: React.ReactNode; children: React.ReactNode }): React.ReactElement {
  return (
    <section className="ent-visao-sec">
      <h3>
        <span>{titulo}</span>
        {extra}
        {mais && (
          <button type="button" className="ent-ver-todas" onClick={mais}>
            {t('ent.visao.verTodas')} →
          </button>
        )}
      </h3>
      {children}
    </section>
  )
}

/** Quem é quem: "Franquia · Tipo" embaixo do título da obra (qual temporada/obra da franquia). */
function Meta({ obra: o }: { obra: ObraResumo }): React.ReactElement {
  return (
    <span className="s">
      {o.franquiaTitulo ? `${o.franquiaTitulo} · ` : ''}
      {rotuloTipo(o.tipo)}
    </span>
  )
}

function LinhaContinuar({ obra: o, onAbrir }: { obra: ObraResumo; onAbrir: () => void }): React.ReactElement {
  const proxima = textoProxima(o.tipo, o.ciclo?.progresso)
  return (
    <li className="ent-continuar-item" onClick={onAbrir}>
      <Capa nome={o.capa} titulo={o.titulo} tamanho="p" />
      <div className="ent-continuar-t">
        <span className="t" title={o.titulo}>
          {o.titulo}
        </span>
        <Meta obra={o} />
        <span className="s ent-so-celular">
          {resumoDaObra(o.tipo, o.status, o.ciclo)}
          {proxima && ` · ${t('ent.visao.proxima', { u: proxima })}`}
        </span>
      </div>
      <div className="ent-continuar-p">
        <span>{resumoDaObra(o.tipo, o.status, o.ciclo)}</span>
        {proxima && <small>{t('ent.visao.proxima', { u: proxima })}</small>}
      </div>
      <div className="ent-continuar-a">
        {o.linkContinuar && (
          <button type="button" className="ent-passo secundario compacto" onClick={(e) => (e.stopPropagation(), openExternal(o.linkContinuar!))} title={o.linkContinuar}>
            {t('ent.visao.abrirLink')} ↗
          </button>
        )}
        <BotaoPasso obra={o} compacto />
      </div>
    </li>
  )
}

function LinhaParada({ parada: { obra: o, dias }, onAbrir }: { parada: Parada; onAbrir: (progresso: boolean) => void }): React.ReactElement {
  const atualizar = useEntStore((s) => s.atualizar)
  const pendente = useEntStore((s) => !!s.pendentes[o.id])
  const [abandonar, setAbandonar] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const mudar = (status: StatusPessoal): Promise<void> =>
    atualizar(o.id, { status })
      .then(() => setErro(null))
      .catch((e) => setErro(e instanceof Error ? e.message : t('ent.erro.generico')))
  return (
    <li className="ent-parada" onClick={() => onAbrir(false)}>
      <Capa nome={o.capa} titulo={o.titulo} tamanho="p" />
      <div className="ent-continuar-t">
        <span className="t" title={o.titulo}>
          {o.titulo}
        </span>
        <span className="s">
          {resumoDaObra(o.tipo, o.status, o.ciclo)} · {t('ent.visao.parado', { count: dias })}
        </span>
        {erro && <span className="ent-erro">{erro}</span>}
      </div>
      <div className="ent-continuar-a" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="ent-passo compacto" disabled={pendente} onClick={() => onAbrir(true)} title={t('ent.visao.retomarDica')}>
          {t('ent.visao.retomar')}
        </button>
        <button type="button" className="ent-passo secundario compacto" disabled={pendente} onClick={() => void mudar('pausado')}>
          {t('ent.visao.pausar')}
        </button>
        <button type="button" className="ent-passo secundario compacto" disabled={pendente} onClick={() => setAbandonar(true)}>
          {t('ent.visao.abandonar')}
        </button>
      </div>
      {abandonar && (
        <span onClick={(e) => e.stopPropagation()}>
          <Confirmar acao={t('ent.visao.abandonar')} texto={t('ent.visao.abandonarConfirma', { titulo: o.titulo })} onClose={() => setAbandonar(false)} onConfirm={() => atualizar(o.id, { status: 'abandonado' }).then(() => undefined)} />
        </span>
      )}
    </li>
  )
}

function LinhaQuero({ obra: o, onAbrir }: { obra: ObraResumo; onAbrir: () => void }): React.ReactElement {
  const atualizar = useEntStore((s) => s.atualizar)
  const pendente = useEntStore((s) => !!s.pendentes[o.id])
  const [ocupado, setOcupado] = useState(false)
  return (
    <li className="ent-quero-item" onClick={onAbrir}>
      <Capa nome={o.capa} titulo={o.titulo} tamanho="p" />
      <div className="ent-continuar-t">
        <span className="t" title={o.titulo}>
          {o.favorito && <span className="ent-coracao">♥ </span>}
          {o.titulo}
        </span>
        <Meta obra={o} />
      </div>
      <div className="ent-continuar-a">
        {/* filme: o "Assisti" de sempre; o resto: começar (abre o ciclo, sem inventar progresso) */}
        {passoPrincipal(o) ? (
          <BotaoPasso obra={o} compacto />
        ) : (
          <button
            type="button"
            className="ent-passo compacto"
            disabled={pendente || ocupado}
            onClick={(e) => {
              e.stopPropagation()
              setOcupado(true)
              void atualizar(o.id, { status: 'andamento' })
                .catch(() => undefined)
                .finally(() => setOcupado(false))
            }}
          >
            {t('ent.visao.comecar')}
          </button>
        )}
      </div>
    </li>
  )
}
