import React, { useEffect, useRef, useState } from 'react'
import type { TipoObra } from '../../../../shared/entretenimento'
import { pickFile } from '../../../api/files'
import { t } from '../../../i18n'
import { urlDaCapa } from '../api'
import { prepararCapa } from '../lib/imagem'
import { useEntStore } from '../store/entStore'

/** Hash estável de um texto (variação visual do placeholder). */
function hash(s: string): number {
  let h = 0
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0
  return Math.abs(h)
}

function iniciais(titulo: string): string {
  const p = titulo.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean)
  return ((p[0]?.[0] ?? '?') + (p.length > 1 ? p[1][0] : (p[0]?.[1] ?? ''))).toUpperCase()
}

/** Capa local ou placeholder (iniciais sobre um degradê derivado do tema; nada de cor fixa). */
export function Capa({ nome, titulo, tamanho = 'm' }: { nome: string | null; titulo: string; tipo?: TipoObra; tamanho?: 'p' | 'm' | 'g' }): React.ReactElement {
  const [falhou, setFalhou] = useState(false)
  useEffect(() => setFalhou(false), [nome])
  const src = urlDaCapa(nome)
  if (src && !falhou) return <img className={`ent-capa ent-capa-${tamanho}`} src={src} alt="" loading="lazy" draggable={false} onError={() => setFalhou(true)} />
  const h = hash(titulo)
  const style = { '--ent-mix': `${22 + (h % 34)}%`, '--ent-ang': `${(h >> 3) % 360}deg`, '--ent-hue': `${((h >> 7) % 120) - 60}deg` } as React.CSSProperties
  return (
    <div className={`ent-capa ent-capa-${tamanho} ent-capa-vazia`} style={style} aria-hidden>
      <span>{iniciais(titulo)}</span>
    </div>
  )
}

/** Avaliação de 1 a 5; clicar na estrela atual limpa. */
export function Estrelas({ valor, onChange, pequeno }: { valor: number | null; onChange?: (n: number | null) => void; pequeno?: boolean }): React.ReactElement {
  const [hover, setHover] = useState<number | null>(null)
  const v = hover ?? valor ?? 0
  if (!onChange)
    return (
      <span className={`ent-estrelas ${pequeno ? 'p' : ''}`} aria-label={valor ? t('ent.det.estrelas', { n: valor }) : t('ent.det.semAvaliacao')}>
        {valor ? '★'.repeat(valor) : ''}
      </span>
    )
  return (
    <span className={`ent-estrelas edit ${pequeno ? 'p' : ''}`} onMouseLeave={() => setHover(null)} role="radiogroup" aria-label={t('ent.det.avaliacao')}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" className={n <= v ? 'on' : ''} onMouseEnter={() => setHover(n)} onClick={() => onChange(valor === n ? null : n)} aria-label={t('ent.det.estrelas', { n })} aria-checked={valor === n} role="radio">
          ★
        </button>
      ))}
    </span>
  )
}

export function BotaoFavorito({ ativo, onClick }: { ativo: boolean; onClick: () => void }): React.ReactElement {
  return (
    <button
      type="button"
      className={`ent-fav ${ativo ? 'on' : ''}`}
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
      title={ativo ? t('ent.acao.desfavoritar') : t('ent.acao.favoritar')}
      aria-pressed={ativo}
    >
      {ativo ? '♥' : '♡'}
    </button>
  )
}

function useEsc(onClose: () => void): void {
  useEffect(() => {
    const k = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
}

/** Painel lateral (desktop) / tela cheia (celular). */
export function Gaveta({ onClose, voltar, children }: { onClose: () => void; voltar?: () => void; children: React.ReactNode }): React.ReactElement {
  useEsc(onClose)
  return (
    <div className="ent-gaveta-fundo" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="ent-gaveta" role="dialog" aria-modal="true">
        <div className="ent-gaveta-topo">
          {voltar ? (
            <button type="button" className="btn btn-sm btn-secondary" onClick={voltar}>
              ←
            </button>
          ) : (
            <span />
          )}
          <button type="button" className="btn btn-sm btn-secondary" onClick={onClose} aria-label={t('ent.acao.fechar')}>
            ✕
          </button>
        </div>
        {children}
      </aside>
    </div>
  )
}

export function Modal({ titulo, onClose, children, largo, extra }: { titulo: string; onClose: () => void; children: React.ReactNode; largo?: boolean; extra?: string }): React.ReactElement {
  useEsc(onClose)
  return (
    <div className="modal-overlay ent-modal-fundo" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ent-modal ${largo ? 'largo' : ''} ${extra ?? ''}`} role="dialog" aria-modal="true">
        <h2>{titulo}</h2>
        {children}
      </div>
    </div>
  )
}

/** Confirmação de ação destrutiva: diz exatamente o que acontece. */
/** `perigo=false`: ação comum (botão principal em vez de vermelho). */
export function Confirmar({ texto, acao, onConfirm, onClose, perigo = true }: { texto: string; acao: string; onConfirm: () => Promise<void> | void; onClose: () => void; perigo?: boolean }): React.ReactElement {
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  return (
    <Modal titulo={acao} onClose={onClose}>
      <p className="ent-confirma">{texto}</p>
      {erro && <p className="ent-erro">{erro}</p>}
      <div className="modal-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          {t('ent.acao.cancelar')}
        </button>
        <button
          type="button"
          className={`btn ${perigo ? 'btn-danger' : 'btn-primary'}`}
          disabled={ocupado}
          onClick={async () => {
            setOcupado(true)
            try {
              await onConfirm()
              onClose()
            } catch (e) {
              setErro(e instanceof Error ? e.message : t('ent.erro.generico'))
              setOcupado(false)
            }
          }}
        >
          {acao}
        </button>
      </div>
    </Modal>
  )
}

/** Toast do "desfazer" da última mudança de progresso (some sozinho). */
export function ToastDesfazer(): React.ReactElement | null {
  const d = useEntStore((s) => s.desfazer)
  const desfazer = useEntStore((s) => s.desfazerUltimo)
  const limpar = useEntStore((s) => s.limparDesfazer)
  const [msg, setMsg] = useState<string | null>(null)
  useEffect(() => {
    if (!d) return
    const id = setTimeout(limpar, 8000)
    return () => clearTimeout(id)
  }, [d, limpar])
  useEffect(() => {
    if (!msg) return
    const id = setTimeout(() => setMsg(null), 3000)
    return () => clearTimeout(id)
  }, [msg])
  if (!d && !msg) return null
  return (
    <div className="ent-toast" role="status">
      <span>{d ? d.texto : msg}</span>
      {d && (
        <button
          type="button"
          onClick={async () => {
            try {
              await desfazer()
              setMsg(t('ent.acao.desfeito'))
            } catch (e) {
              setMsg(e instanceof Error ? e.message : t('ent.erro.generico'))
            }
          }}
        >
          {t('ent.acao.desfazer')}
        </button>
      )}
    </div>
  )
}

/** Capa com menu de trocar/remover (upload pelo seletor de arquivos do navegador, nunca diálogo nativo). */
/** `herdada`: capa de uma obra exibida no lugar da capa (ainda inexistente) da franquia: clicar escolhe uma própria. */
export function CapaEditavel({ alvo, id, nome, titulo, tipo, herdada }: { alvo: 'obra' | 'franquia'; id: number; nome: string | null; titulo: string; tipo?: TipoObra; herdada?: string | null }): React.ReactElement {
  const definir = useEntStore((s) => s.definirCapa)
  const remover = useEntStore((s) => s.removerCapa)
  const [menu, setMenu] = useState(false)
  const [estado, setEstado] = useState<string | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!menu) return
    const f = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) setMenu(false)
    }
    document.addEventListener('mousedown', f)
    return () => document.removeEventListener('mousedown', f)
  }, [menu])
  async function escolher(): Promise<void> {
    setMenu(false)
    const f = await pickFile('image/png,image/jpeg,image/webp,image/gif')
    if (!f) return
    setEstado(t('ent.capa.enviando'))
    try {
      await definir(alvo, id, await prepararCapa(f))
      setEstado(null)
    } catch (e) {
      setEstado(e instanceof Error ? e.message : t('ent.erro.generico'))
    }
  }
  return (
    <div className="ent-capa-edit" ref={ref}>
      <button type="button" className={`ent-capa-botao ${!nome && herdada ? 'herdada' : ''}`} onClick={() => (nome ? setMenu((m) => !m) : void escolher())} title={nome ? t('ent.capa.trocar') : t('ent.capa.escolher')}>
        <Capa nome={nome ?? herdada ?? null} titulo={titulo} tipo={tipo} tamanho="g" />
        <span className="ent-capa-dica">{nome ? t('ent.capa.trocar') : t('ent.capa.escolher')}</span>
      </button>
      {menu && (
        <div className="ent-menu">
          <button type="button" onClick={() => void escolher()}>
            {t('ent.capa.trocar')}
          </button>
          <button
            type="button"
            onClick={async () => {
              setMenu(false)
              try {
                await remover(alvo, id)
              } catch (e) {
                setEstado(e instanceof Error ? e.message : t('ent.erro.generico'))
              }
            }}
          >
            {t('ent.capa.remover')}
          </button>
        </div>
      )}
      {estado && <div className="ent-capa-estado">{estado}</div>}
    </div>
  )
}
