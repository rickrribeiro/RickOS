import React, { useEffect, useState } from 'react'
import type { LinkV2 } from '../../../../shared/links/tipos'
import { t } from '../../../i18n'
import { abrirLinks } from '../lib/abrir'
import { Avatar } from './ui'
import '../links.css'

/**
 * L8 — links vinculados exibidos DENTRO de outro módulo (página do projeto, tópico de Estudos). Só leitura e
 * abertura: o link continua um registro único do módulo Links (nada é duplicado). Vincular/desvincular é feito no
 * editor ou nas ações do Links.
 */
export function LinksVinculados({ filtro, titulo }: { filtro: { projetoId: number } | { estudoId: number }; titulo?: string }): React.ReactElement | null {
  const [links, setLinks] = useState<LinkV2[] | null>(null)
  const chave = JSON.stringify(filtro)
  useEffect(() => {
    const carregar = (): void => void window.api.links.list({ ...filtro, arquivados: 'nao' }, 'titulo', 100, 0).then((p) => setLinks(p.itens)).catch(() => setLinks([]))
    carregar()
    return window.api.links.onChanged(carregar)
  }, [chave])
  if (!links) return null
  return (
    <details className="lk-vinculados" open={links.length > 0 && links.length <= 8}>
      <summary>
        🔗 {titulo ?? t('links.vinc.titulo')} <span className="lk-n">{links.length}</span>
      </summary>
      {!links.length ? (
        <p className="lk-visao-desc">{t('links.vinc.vazio')}</p>
      ) : (
        <ul className="lk-hoje">
          {links.map((l) => (
            <li key={l.id}>
              <Avatar dominio={l.domain} titulo={l.title} />
              <button type="button" className="lk-titulo" onClick={() => void abrirLinks([l], () => true)} disabled={!l.abrir} title={l.resumo?.summary ?? l.urlExibicao}>
                {l.title}
              </button>
              <span className="lk-dominio">{l.domain}</span>
            </li>
          ))}
        </ul>
      )}
    </details>
  )
}
