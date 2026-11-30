import React from 'react'
import { t } from '../../../i18n'
import { useLinksStore, type Visao } from '../store/linksStore'
import { ItemMenu, Popover } from './Popover'

/**
 * Navegação interna do módulo. Desktop: trilho compacto à esquerda do conteúdo. Celular: chips horizontais com
 * as visões principais + "Mais". Só lista o que existe hoje (coleções, sessões, radar entram nas fases deles).
 */
const PRINCIPAIS: Visao[] = ['geral', 'inbox', 'primary', 'later', 'library']
const SECUNDARIAS: Visao[] = ['ativos', 'marcados', 'categorias', 'arquivados']

const ICONE: Record<Visao, string> = {
  triagem: '⚡',
  geral: '◎',
  inbox: '📥',
  primary: '⭐',
  later: '🕒',
  library: '📚',
  ativos: '🔗',
  marcados: '★',
  categorias: '🗂',
  arquivados: '🗄'
}

export function Navegacao({ onOrganizar }: { onOrganizar: () => void }): React.ReactElement {
  const { visao, setVisao, contagens, categorias } = useLinksStore()

  const n = (v: Visao): number | null => {
    if (!contagens) return null
    switch (v) {
      case 'geral':
      case 'triagem':
        return null
      case 'ativos':
        return contagens.ativos
      case 'marcados':
        return contagens.marcados
      case 'arquivados':
        return contagens.arquivados
      case 'categorias':
        return categorias.length
      default:
        return contagens.porFinalidade[v]
    }
  }
  const destaque = (v: Visao): boolean => v === 'inbox' && (contagens?.porFinalidade.inbox ?? 0) > 0

  const ativa = (v: Visao): boolean => visao === v || (v === 'inbox' && visao === 'triagem')
  const item = (v: Visao): React.ReactElement => (
    <button
      key={v}
      type="button"
      className={`lk-nav-item ${ativa(v) ? 'ativa' : ''}`}
      aria-current={ativa(v) ? 'page' : undefined}
      onClick={() => setVisao(v)}
    >
      <span className="lk-nav-ico" aria-hidden="true">
        {ICONE[v]}
      </span>
      <span className="lk-nav-rotulo">{t(`links.visao.${v}`)}</span>
      {n(v) !== null && <span className={`lk-nav-n ${destaque(v) ? 'destaque' : ''}`}>{n(v)}</span>}
    </button>
  )

  const atualSecundaria = SECUNDARIAS.includes(visao)

  return (
    <>
      <nav className="lk-trilho" aria-label={t('links.visoes')}>
        {PRINCIPAIS.map(item)}
        <hr />
        {SECUNDARIAS.map(item)}
        <hr />
        <button type="button" className="lk-nav-item" onClick={onOrganizar}>
          <span className="lk-nav-ico" aria-hidden="true">
            🏷
          </span>
          <span className="lk-nav-rotulo">{t('links.organizar.botao')}</span>
        </button>
      </nav>

      <nav className="lk-chips-nav" aria-label={t('links.visoes')}>
        <div className="lk-chips-rolagem">
          {PRINCIPAIS.map(item)}
          {atualSecundaria && item(visao)}
        </div>
        <Popover rotulo={t('links.nav.mais')} conteudo={<>{t('links.nav.mais')} ▾</>} className="lk-nav-mais">
          {(fechar) => (
            <>
              {SECUNDARIAS.map((v) => (
                <ItemMenu
                  key={v}
                  onClick={() => {
                    fechar()
                    setVisao(v)
                  }}
                >
                  {ICONE[v]} {t(`links.visao.${v}`)}
                  {n(v) !== null && <span className="lk-nav-n">{n(v)}</span>}
                </ItemMenu>
              ))}
              <ItemMenu
                onClick={() => {
                  fechar()
                  onOrganizar()
                }}
              >
                🏷 {t('links.organizar.botao')}
              </ItemMenu>
            </>
          )}
        </Popover>
      </nav>
    </>
  )
}
