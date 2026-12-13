import React, { Component, Suspense, useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { t } from '../i18n'
import { CHAVE_RECARGA, ehErroDeChunk, recarregarUmaVez } from '../../shared/recargaDeChunk'

/**
 * Páginas carregadas sob demanda (Fase 3, entrega 3.10; docs/arquitetura/carregamento.md). Cada página vira um
 * chunk próprio, baixado na primeira visita; a rota continua `#/<pagina>` e o estado dos módulos (stores Zustand)
 * não depende de a página estar montada.
 *
 * Build trocado com a página aberta: o chunk antigo some do servidor e o import falha. Nesse caso o app recarrega
 * UMA vez (pega o index.html novo); se falhar de novo em menos de um minuto, mostra o erro com um botão, sem laço.
 */
export function paginaPreguicosa(carregar: () => Promise<ComponentType>): React.LazyExoticComponent<ComponentType> {
  return React.lazy(() => carregar().then((c) => ({ default: c })))
}

interface Estado {
  erro: unknown
  recarregando: boolean
}

/** Limite de erro da página: chunk ausente → recarga controlada; outro erro → mensagem só nesta tela. */
class LimiteDaPagina extends Component<{ children: ReactNode }, Estado> {
  state: Estado = { erro: null, recarregando: false }

  static getDerivedStateFromError(erro: unknown): Partial<Estado> {
    return { erro }
  }

  componentDidCatch(erro: unknown): void {
    if (ehErroDeChunk(erro) && recarregarUmaVez()) this.setState({ recarregando: true })
    else console.error('[rickOS] erro na página', erro)
  }

  render(): ReactNode {
    if (!this.state.erro) return this.props.children
    if (this.state.recarregando) return <Carregando atraso={0} />
    return (
      <div className="pagina-estado pagina-erro" role="alert">
        <p>{ehErroDeChunk(this.state.erro) ? t('shell.pagina.erroCarregar') : t('shell.pagina.erroRender')}</p>
        <button
          className="btn btn-primary"
          onClick={() => {
            try {
              sessionStorage.removeItem(CHAVE_RECARGA)
            } catch {
              /* ignore */
            }
            window.location.reload()
          }}
        >
          {t('shell.pagina.recarregar')}
        </button>
      </div>
    )
  }
}

/** "Carregando…" só depois de um instante (chunk em cache aparece sem piscar). */
function Carregando({ atraso = 200 }: { atraso?: number }) {
  const [visivel, setVisivel] = useState(atraso === 0)
  useEffect(() => {
    if (atraso === 0) return
    const id = setTimeout(() => setVisivel(true), atraso)
    return () => clearTimeout(id)
  }, [atraso])
  return (
    <div className="pagina-estado pagina-carregando" aria-busy="true">
      {visivel && <span>{t('shell.pagina.carregando')}</span>}
    </div>
  )
}

/** Envolve a página atual: Suspense (carregando) + limite de erro. `chave` = página (troca de página zera o erro). */
export function MolduraDaPagina({ chave, children }: { chave: string; children: ReactNode }) {
  return (
    <LimiteDaPagina key={chave}>
      <Suspense fallback={<Carregando />}>{children}</Suspense>
    </LimiteDaPagina>
  )
}
