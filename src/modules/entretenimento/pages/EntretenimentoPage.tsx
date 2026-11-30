import React, { useCallback, useEffect, useState } from 'react'
import { t, type MessageKey } from '../../../i18n'
import { Biblioteca } from '../components/Biblioteca'
import { DetalheDaFranquia, DetalheDaObra } from '../components/Detalhes'
import { FormObra } from '../components/FormObra'
import { Historico } from '../components/Historico'
import { Livros } from '../components/Livros'
import { Radar } from '../components/Radar'
import { useRadarStore } from '../store/radarStore'
import { VisaoGeral, type Destino } from '../components/VisaoGeral'
import { ToastDesfazer } from '../components/ui'
import { useEntStore } from '../store/entStore'
import '../entretenimento.css'

/** Entretenimento (Pessoal): séries, animes, filmes, mangás e livros. Ver docs/entretenimento.md. Nada aqui chama IA. */
const ABAS = ['visao', 'biblioteca', 'radar', 'livros', 'historico'] as const
type Aba = (typeof ABAS)[number]
/** Abas que ainda não têm conteúdo (próximas etapas): mostram só um aviso honesto, sem dado fictício. */
const PRONTAS: Aba[] = ['visao', 'biblioteca', 'radar', 'livros', 'historico']

type Aberto = { tipo: 'obra'; id: number; progresso?: boolean } | { tipo: 'franquia'; id: number }

function abaSalva(): Aba {
  try {
    const v = localStorage.getItem('rickos:ent:aba') as Aba | null
    return v && ABAS.includes(v) ? v : 'visao'
  } catch {
    return 'visao'
  }
}

export function EntretenimentoPage(): React.ReactElement {
  const { carregar, carregado, carregando, erro } = useEntStore()
  const temObras = useEntStore((s) => s.obras.length > 0)
  const [aba, setAba] = useState<Aba>(abaSalva)
  const [nova, setNova] = useState(false)
  const [pilha, setPilha] = useState<Aberto[]>([])
  /** Filtro pedido por outra aba (ex.: número da Visão geral); `n` remonta a aba para aplicá-lo. */
  const [pedido, setPedido] = useState<{ n: number; filtro: Omit<Destino, 'aba'> }>({ n: 0, filtro: {} })

  useEffect(() => {
    void carregar()
    // só lê o que está salvo; nunca consulta o Gemini
    const radar = (): void => void useRadarStore.getState().carregar().catch(() => undefined)
    radar()
    // outro cliente (celular/desktop) mudou algo: recarrega, agrupando rajadas
    let timer: ReturnType<typeof setTimeout> | null = null
    const off = window.api.ent.onUpdated(() => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        void carregar()
        radar()
      }, 400)
    })
    return () => {
      off()
      if (timer) clearTimeout(timer)
    }
  }, [carregar])

  const trocarAba = (a: Aba): void => {
    setAba(a)
    try {
      localStorage.setItem('rickos:ent:aba', a)
    } catch {
      /* sem storage */
    }
  }
  const ir = (d: Destino): void => {
    const { aba: destino, ...filtro } = d
    setPedido((p) => ({ n: p.n + 1, filtro }))
    trocarAba(destino)
  }
  const abrir = useCallback((a: Aberto, empilhar: boolean) => setPilha((p) => (empilhar ? [...p, a] : [a])), [])
  const topo = pilha[pilha.length - 1]
  const nav = {
    onClose: () => setPilha([]),
    voltar: pilha.length > 1 ? () => setPilha((p) => p.slice(0, -1)) : undefined,
    abrirObra: (id: number) => abrir({ tipo: 'obra', id }, true),
    abrirFranquia: (id: number) => abrir({ tipo: 'franquia', id }, true)
  }

  return (
    <div className="module-page ent-pagina">
      <div className="ent-cabecalho">
        <div>
          <h2>{t('nav.page.entretenimento')}</h2>
          <p>{t('ent.subtitulo')}</p>
        </div>
        {aba === 'visao' && carregado && temObras && (
          <button type="button" className="btn btn-primary" onClick={() => setNova(true)}>
            ＋ <span className="ent-so-desktop">{t('ent.acao.adicionar')}</span>
          </button>
        )}
      </div>
      <nav className="ent-abas" role="tablist">
        {ABAS.map((a) => (
          <button key={a} type="button" role="tab" aria-selected={aba === a} className={`${aba === a ? 'active' : ''} ${PRONTAS.includes(a) ? '' : 'futura'}`} onClick={() => trocarAba(a)}>
            {t(`ent.aba.${a}` as MessageKey)}
          </button>
        ))}
      </nav>

      {!PRONTAS.includes(aba) ? (
        <p className="ent-em-breve">{t('ent.aba.emBreve')}</p>
      ) : erro && !carregado ? (
        <div className="ent-estado">
          <p>{t('ent.bib.erro')}</p>
          <p className="muted">{erro}</p>
          <button type="button" className="btn btn-secondary" onClick={() => void carregar()}>
            {t('ent.bib.tentar')}
          </button>
        </div>
      ) : !carregado ? (
        <div className="ent-estado">{carregando ? t('ent.bib.carregando') : null}</div>
      ) : aba === 'visao' ? (
        <VisaoGeral onNova={() => setNova(true)} onAbrirObra={(id, o) => abrir({ tipo: 'obra', id, progresso: o?.progresso }, false)} onAbrirFranquia={(id) => abrir({ tipo: 'franquia', id }, false)} onIr={ir} onRadar={() => trocarAba('radar')} />
      ) : aba === 'radar' ? (
        <Radar onAbrirObra={(id) => abrir({ tipo: 'obra', id }, false)} />
      ) : aba === 'historico' ? (
        <Historico onAbrirObra={(id) => abrir({ tipo: 'obra', id }, false)} />
      ) : aba === 'livros' ? (
        <Livros key={pedido.n} filtroInicial={pedido.filtro} onNova={() => setNova(true)} onAbrir={(id) => abrir({ tipo: 'obra', id }, false)} />
      ) : (
        <Biblioteca
          key={pedido.n}
          filtroInicial={pedido.filtro}
          onNova={() => setNova(true)}
          onAbrirObra={(o) => abrir({ tipo: 'obra', id: o.id }, false)}
          onAbrirFranquia={(id) => abrir({ tipo: 'franquia', id }, false)}
        />
      )}

      {topo?.tipo === 'obra' && <DetalheDaObra key={`o${topo.id}`} id={topo.id} editarProgresso={topo.progresso} {...nav} />}
      {topo?.tipo === 'franquia' && <DetalheDaFranquia key={`f${topo.id}`} id={topo.id} {...nav} />}
      {nova && <FormObra tipoInicial={aba === 'livros' ? 'livro' : undefined} onClose={() => setNova(false)} />}
      <ToastDesfazer />
    </div>
  )
}
