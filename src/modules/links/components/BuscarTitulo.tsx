import React, { useState } from 'react'
import type { LinkV2 } from '../../../../shared/links/tipos'
import { tituloProvisorio } from '../../../../shared/links/url'
import { t } from '../../../i18n'
import type { ResultadoTitulo } from '../api'
import { Modal, mensagemDe } from './ui'

const MOTIVOS = ['url_invalida', 'interno', 'porta', 'credenciais', 'ip_privado', 'dns', 'timeout', 'tipo', 'status', 'redirecionamentos', 'rede'] as const
export const textoMotivo = (m: string): string => t(`links.titulo.motivo.${(MOTIVOS as readonly string[]).includes(m) ? m : 'rede'}` as 'links.titulo.motivo.rede')

/**
 * "Buscar título" (LK-306): só por clique; mostra o que encontrou e o usuário decide "Usar" — nada é aplicado
 * sozinho. Sem IA. Links internos nem são buscados (o botão some).
 */
export function BuscarTitulo({ alvo, atual, interno, onUsar }: { alvo: { id?: number; url?: string }; atual: string; interno?: boolean; onUsar: (titulo: string) => void }): React.ReactElement | null {
  const [estado, setEstado] = useState<{ carregando?: boolean; titulo?: string | null; erro?: string } | null>(null)
  if (interno) return null
  async function buscar(): Promise<void> {
    setEstado({ carregando: true })
    try {
      const r = await window.api.links.buscarTitulo(alvo)
      setEstado(r.ok ? { titulo: r.titulo } : { erro: textoMotivo(r.motivo) })
    } catch (e) {
      setEstado({ erro: mensagemDe(e) })
    }
  }
  return (
    <span className="lk-buscar-titulo">
      {!estado || estado.erro ? (
        <button type="button" className="lk-link" onClick={() => void buscar()}>
          🔎 {t('links.titulo.buscar')}
        </button>
      ) : estado.carregando ? (
        <span className="lk-n">{t('links.titulo.buscando')}</span>
      ) : estado.titulo ? (
        estado.titulo === atual ? (
          <span className="lk-n">{t('links.titulo.igual')}</span>
        ) : (
          <span className="lk-sugestao-titulo">
            {t('links.titulo.encontrado')} <b>“{estado.titulo}”</b>{' '}
            <button type="button" className="lk-link" onClick={() => (onUsar(estado.titulo!), setEstado(null))}>
              {t('links.titulo.usar')}
            </button>{' '}
            <button type="button" className="lk-link" onClick={() => setEstado(null)}>
              {t('links.titulo.ignorar')}
            </button>
          </span>
        )
      ) : (
        <span className="lk-n">{t('links.titulo.semTitulo')}</span>
      )}
      {estado?.erro && <span className="lk-n"> {estado.erro}</span>}
    </span>
  )
}

/** Buscar títulos de vários links (≤ 50) e aplicar só os escolhidos (por padrão, só onde o título é provisório). */
export function TitulosEmLote({ links, onClose, onAviso }: { links: LinkV2[]; onClose: () => void; onAviso: (m: string) => void }): React.ReactElement {
  const [resultados, setResultados] = useState<ResultadoTitulo[] | null>(null)
  const [marcados, setMarcados] = useState<Set<number>>(new Set())
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const porId = new Map(links.map((l) => [l.id, l]))
  const elegiveis = links.filter((l) => !l.interno).slice(0, 50)

  async function buscar(): Promise<void> {
    setOcupado(true)
    try {
      const r = await window.api.links.buscarTitulos(elegiveis.map((l) => l.id))
      setResultados(r)
      setMarcados(new Set(r.filter((x) => x.ok && x.titulo && porId.get(x.id!)?.title === tituloProvisorio(porId.get(x.id!)!.url)).map((x) => x.id!)))
    } catch (e) {
      setErro(mensagemDe(e))
    } finally {
      setOcupado(false)
    }
  }
  async function aplicar(): Promise<void> {
    setOcupado(true)
    let ok = 0
    let falhas = 0
    for (const r of resultados ?? []) {
      if (!r.ok || !r.titulo || !marcados.has(r.id!)) continue
      try {
        await window.api.links.edit(r.id!, { title: r.titulo }, { seAtualizadoEm: r.atualizadoEm })
        ok++
      } catch {
        falhas++
      }
    }
    onAviso(t('links.titulo.aplicados', { count: ok, falhas }))
    onClose()
  }

  return (
    <Modal titulo={t('links.titulo.loteTitulo')} onClose={onClose} largo>
      {!resultados ? (
        <>
          <p className="lk-confirma">{t('links.titulo.loteExplica', { count: elegiveis.length, internos: links.length - elegiveis.length })}</p>
          {erro && <p className="lk-erro">{erro}</p>}
          <div className="modal-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              {t('links.acao.cancelar')}
            </button>
            <button type="button" className="btn btn-primary" disabled={ocupado || !elegiveis.length} onClick={() => void buscar()}>
              {ocupado ? t('links.titulo.buscando') : t('links.titulo.buscarN', { count: elegiveis.length })}
            </button>
          </div>
        </>
      ) : (
        <>
          <ul className="lk-imp-itens">
            {resultados.map((r) => {
              const l = porId.get(r.id!)
              if (!l) return null
              return (
                <li key={r.id} className="lk-imp-item">
                  <input type="checkbox" disabled={!r.ok || !r.titulo} checked={marcados.has(r.id!)} onChange={(e) => setMarcados((m) => { const n = new Set(m); e.target.checked ? n.add(r.id!) : n.delete(r.id!); return n })} aria-label={l.title} />
                  <div className="lk-imp-corpo">
                    <span className="lk-imp-url">{l.title}</span>
                    {r.ok ? <span className="lk-imp-titulo">{r.titulo ?? t('links.titulo.semTitulo')}</span> : <span className="lk-imp-nota">{textoMotivo(r.motivo)}</span>}
                  </div>
                </li>
              )
            })}
          </ul>
          <div className="modal-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              {t('links.acao.cancelar')}
            </button>
            <button type="button" className="btn btn-primary" disabled={ocupado || !marcados.size} onClick={() => void aplicar()}>
              {t('links.titulo.aplicarN', { count: marcados.size })}
            </button>
          </div>
        </>
      )}
    </Modal>
  )
}
