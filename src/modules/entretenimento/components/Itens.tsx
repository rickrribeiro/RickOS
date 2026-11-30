import React from 'react'
import { numeroDoCapitulo, passosDoTipo, unidadeDoLivro, type ObraResumo, type Passo } from '../../../../shared/entretenimento'
import { capaDaFranquia, filmeAssistido, porTipo, type ItemBiblioteca } from '../../../../shared/entretenimentoBiblioteca'
import { t, type MessageKey } from '../../../i18n'
import { resumoDaObra, rotuloStatus, rotuloTipo, rotuloTipos, textoLancamento, textoProgresso } from '../lib/rotulos'
import { useEntStore } from '../store/entStore'
import { BotaoFavorito, Capa, Estrelas } from './ui'

/** Indicador discreto: saiu algo que ainda não vi (calculado com o último fato confirmado) ou há novidade do Radar. */
export function SeloNovidade({ o, inline }: { o: ObraResumo; inline?: boolean }): React.ReactElement | null {
  const pendente = o.emDia === 'atrasado' && o.ultimoLancado
  if (!pendente && o.novidades <= 0) return null
  const texto = pendente ? t('ent.radar.saiu', { lancamento: textoLancamento(o.ultimoLancado!) }) : t('ent.radar.temNovidade')
  return (
    <span className={`ent-selo ${inline ? 'inline' : ''}`} title={texto}>
      {inline ? ' · ' : ''}● {texto}
    </span>
  )
}

/** Texto do toast depois de um passo: "Frieren: T1 · E5". */
export const textoDoToast = (o: ObraResumo): string => t('ent.acao.registrado', { titulo: o.titulo, progresso: resumoDaObra(o.tipo, o.status, o.ciclo) })

/** Ação principal de um clique da obra (ou null quando não faz sentido: concluída/abandonada, filme visto). */
export function passoPrincipal(o: ObraResumo): Passo | null {
  if (o.status === 'concluido' || o.status === 'abandonado') return null
  // nos cards, o "+1" fica para o que está em andamento/pausado; filme não visto ganha o "Assisti"
  if (o.status === 'quero' && o.tipo !== 'filme') return null
  // cadastrada/importada sem saber onde parou: "+1" marcaria o 1º episódio/capítulo, errado; informe antes
  if (o.ciclo?.datasDoRegistro && o.tipo !== 'filme' && !textoProgresso(o.tipo, o.ciclo.progresso)) return null
  // livro: "+1" só quando lê por capítulo (página e % se digitam: AtualizarLivro)
  if (o.tipo === 'livro') return o.ciclo && unidadeDoLivro(o.ciclo.progresso) === 'capitulo' ? 'capitulo' : null
  return passosDoTipo(o.tipo)[0] ?? null
}

export function BotaoPasso({ obra, passo, compacto }: { obra: ObraResumo; passo?: Passo; compacto?: boolean }): React.ReactElement | null {
  const avancar = useEntStore((s) => s.avancar)
  const pendente = useEntStore((s) => !!s.pendentes[obra.id])
  const p = passo ?? passoPrincipal(obra)
  if (!p) return null
  const especial = p === 'capitulo' && obra.ciclo?.progresso.capitulo != null && numeroDoCapitulo(obra.ciclo.progresso.capitulo) == null
  return (
    <button
      type="button"
      className={`ent-passo ${compacto ? 'compacto' : ''}`}
      disabled={pendente || especial}
      title={especial ? t('ent.acao.especial') : undefined}
      onClick={(e) => {
        e.stopPropagation()
        void avancar(obra.id, p, textoDoToast).catch(() => undefined)
      }}
    >
      {t(`ent.acao.${p}` as MessageKey)}
    </button>
  )
}

/** Uma linha de progresso dentro do card da franquia: "Anime · T21 E1102 [+1 ep]". */
function LinhaDaFranquia({ obras, onAbrir }: { obras: ObraResumo[]; onAbrir: (o: ObraResumo) => void }): React.ReactElement {
  const tipo = obras[0].tipo
  // vários filmes: resumo agregado derivado dos registros ("2 de 3 assistidos")
  if (tipo === 'filme' && obras.length > 1) {
    const vistos = obras.filter(filmeAssistido).length
    return (
      <li>
        <span className="ent-linha-tipo">{rotuloTipos('filme')}</span>
        <span className="ent-linha-prog">{t('ent.prog.filmes', { n: vistos, total: obras.length })}</span>
      </li>
    )
  }
  return (
    <>
      {obras.map((o) => (
        <li key={o.id}>
          <button type="button" className="ent-linha-tipo link" onClick={(e) => (e.stopPropagation(), onAbrir(o))} title={o.titulo}>
            {obras.length > 1 ? o.titulo : rotuloTipo(o.tipo)}
          </button>
          <span className="ent-linha-prog">{resumoDaObra(o.tipo, o.status, o.ciclo)}</span>
          <BotaoPasso obra={o} compacto />
        </li>
      ))}
    </>
  )
}

export function CardItem({ item, onAbrirObra, onAbrirFranquia }: { item: ItemBiblioteca; onAbrirObra: (o: ObraResumo) => void; onAbrirFranquia: (id: number) => void }): React.ReactElement {
  const atualizar = useEntStore((s) => s.atualizar)
  const atualizarFranquia = useEntStore((s) => s.atualizarFranquia)
  if (item.tipo === 'obra') {
    const o = item.obra
    const prog = textoProgresso(o.tipo, o.ciclo?.progresso)
    return (
      <article className={`ent-card ${o.capa ? '' : 'sem-capa'}`} onClick={() => onAbrirObra(o)}>
        {/* sem capa: selo pequeno de iniciais, card compacto (a maior parte da coleção não tem imagem) */}
        <Capa nome={o.capa} titulo={o.titulo} tipo={o.tipo} tamanho={o.capa ? 'm' : 'p'} />
        <div className="ent-card-corpo">
          <div className="ent-card-topo">
            <h3 title={o.titulo}>{o.titulo}</h3>
            <BotaoFavorito ativo={o.favorito} onClick={() => void atualizar(o.id, { favorito: !o.favorito })} />
          </div>
          <div className="ent-card-meta">
            {rotuloTipo(o.tipo)}
            {o.franquiaTitulo && <> · {o.franquiaTitulo}</>}
          </div>
          <SeloNovidade o={o} />
          <div className="ent-card-prog">
            {prog ? <strong>{prog}</strong> : null}
            <span className={`ent-status s-${o.status}`}>{rotuloStatus(o.tipo, o.status)}</span>
          </div>
          <div className="ent-card-rodape">
            <Estrelas valor={o.nota} pequeno />
            <BotaoPasso obra={o} />
          </div>
        </div>
      </article>
    )
  }
  const { franquia, obras, fora, total } = item
  const grupos = porTipo(obras)
  const MAX = 4
  let linhas = 0
  const visiveis: typeof grupos = []
  for (const g of grupos) {
    const custo = g.tipo === 'filme' && g.obras.length > 1 ? 1 : g.obras.length
    if (linhas + custo > MAX && visiveis.length) break
    visiveis.push(g)
    linhas += custo
  }
  const escondidas = grupos.slice(visiveis.length).reduce((n, g) => n + g.obras.length, 0)
  return (
    <article className={`ent-card franquia ${capaDaFranquia(franquia, obras) ? '' : 'sem-capa'}`} onClick={() => onAbrirFranquia(franquia.id)}>
      <Capa nome={capaDaFranquia(franquia, obras)} titulo={franquia.titulo} tamanho={capaDaFranquia(franquia, obras) ? 'm' : 'p'} />
      <div className="ent-card-corpo">
        <div className="ent-card-topo">
          <h3 title={franquia.titulo}>{franquia.titulo}</h3>
          <BotaoFavorito ativo={franquia.favorito} onClick={() => void atualizarFranquia(franquia.id, { favorito: !franquia.favorito })} />
        </div>
        <div className="ent-card-meta">{total ? grupos.map((g) => (g.obras.length > 1 ? `${g.obras.length} ${rotuloTipos(g.tipo).toLowerCase()}` : rotuloTipo(g.tipo))).join(' · ') : t('ent.bib.franquiaVazia')}</div>
        {obras.length > 0 && (
          <ul className="ent-linhas">
            {visiveis.map((g) => (
              <LinhaDaFranquia key={g.tipo} obras={g.obras} onAbrir={onAbrirObra} />
            ))}
          </ul>
        )}
        {(escondidas > 0 || fora > 0) && (
          <div className="ent-card-nota">
            {escondidas > 0 && t('ent.bib.mais', { count: escondidas })}
            {escondidas > 0 && fora > 0 && ' · '}
            {fora > 0 && t('ent.bib.fora', { count: fora })}
          </div>
        )}
      </div>
    </article>
  )
}

/** Linha da visualização em lista (uma obra por linha, denso). */
export function LinhaObra({ obra: o, onAbrir }: { obra: ObraResumo; onAbrir: (o: ObraResumo) => void }): React.ReactElement {
  const atualizar = useEntStore((s) => s.atualizar)
  return (
    <div className="ent-linha" role="row" onClick={() => onAbrir(o)}>
      <Capa nome={o.capa} titulo={o.titulo} tamanho="p" />
      <div className="ent-linha-titulo">
        <span className="t" title={o.titulo}>
          {o.titulo}
        </span>
        <span className="s">
          {rotuloTipo(o.tipo)}
          {o.franquiaTitulo && <> · {o.franquiaTitulo}</>}
          <SeloNovidade o={o} inline />
        </span>
        <span className="s ent-so-celular">
          {resumoDaObra(o.tipo, o.status, o.ciclo)}
          {o.nota ? ` · ${'★'.repeat(o.nota)}` : ''}
        </span>
      </div>
      <span className="ent-linha-c prog">{textoProgresso(o.tipo, o.ciclo?.progresso) ?? '—'}</span>
      <span className={`ent-linha-c ent-status s-${o.status}`}>{rotuloStatus(o.tipo, o.status)}</span>
      <span className="ent-linha-c nota">
        <Estrelas valor={o.nota} pequeno />
      </span>
      <span className="ent-linha-c acoes">
        <BotaoFavorito ativo={o.favorito} onClick={() => void atualizar(o.id, { favorito: !o.favorito })} />
        <BotaoPasso obra={o} compacto />
      </span>
    </div>
  )
}
