import React, { useCallback, useEffect, useRef, useState } from 'react'
import type { Finalidade, LinkV2 } from '../../../../shared/links/tipos'
import { t } from '../../../i18n'
import { timeAgo } from '../../../utils/dates'
import { useLinksStore } from '../store/linksStore'
import type { AcoesLista } from './ListaLinks'
import { BuscarTitulo } from './BuscarTitulo'
import { TagPicker } from './TagPicker'
import { Avatar, Confirmar, mensagemDe } from './ui'

/**
 * Modo triagem (LK-305): o Inbox um a um, rápido. Classificar só pela finalidade basta; categoria, tags, título e
 * anotação são opcionais e podem ficar para depois. Pular NÃO é organizar. A sessão fica salva neste aparelho e
 * retoma de onde parou; o que foi organizado em outro lugar (outra aba/aparelho) é reconhecido e não é tocado.
 * Desfazer só desfaz se o link não mudou depois (verificação no servidor). Nada aqui chama IA nem faz rede além
 * do servidor do rickOS.
 */
type AcaoTriagem = Finalidade | 'arquivar'
interface Feito {
  id: number
  acao: AcaoTriagem
  antesPurpose: Finalidade
  depoisUpdatedAt: string
  pos: number
}
interface Sessao {
  ids: number[]
  pos: number
  feitos: number[]
  pulados: number[]
  iniciadaEm: string
}

const CHAVE = 'rickos:links:triagem'
function lerSessao(): Sessao | null {
  try {
    const s = JSON.parse(localStorage.getItem(CHAVE) ?? 'null') as Sessao | null
    return s && Array.isArray(s.ids) && Number.isInteger(s.pos) ? { ...s, feitos: s.feitos ?? [], pulados: s.pulados ?? [] } : null
  } catch {
    return null
  }
}
function gravarSessao(s: Sessao | null): void {
  try {
    if (s) localStorage.setItem(CHAVE, JSON.stringify(s))
    else localStorage.removeItem(CHAVE)
  } catch {
    /* sem armazenamento: a sessão só não sobrevive a recarregar */
  }
}
/** Começa uma sessão nova com o Inbox atual (descarta a anterior). */
export function reiniciarTriagem(): void {
  gravarSessao(null)
}

const ACOES: Array<{ acao: AcaoTriagem; tecla: string }> = [
  { acao: 'primary', tecla: '1' },
  { acao: 'later', tecla: '2' },
  { acao: 'library', tecla: '3' },
  { acao: 'arquivar', tecla: '4' }
]

const digitando = (el: Element | null): boolean =>
  !!el && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el as HTMLElement).isContentEditable)

export function Triagem({ acoes, onSair, sugerirIa }: { acoes: AcoesLista; onSair: () => void; sugerirIa?: (l: LinkV2) => void }): React.ReactElement {
  const categorias = useLinksStore((s) => s.categorias)
  const [sessao, setSessao] = useState<Sessao | null>(null)
  const [atual, setAtual] = useState<LinkV2 | null>(null)
  const [foraDaqui, setForaDaqui] = useState(0)
  const [historico, setHistorico] = useState<Feito[]>([])
  const [ocupado, setOcupado] = useState(false)
  const [mensagem, setMensagem] = useState<string | null>(null)
  const [verUrl, setVerUrl] = useState(false)
  const [excluindo, setExcluindo] = useState(false)
  const [titulo, setTitulo] = useState('')
  const [nota, setNota] = useState('')
  const raiz = useRef<HTMLDivElement>(null)

  const salvarSessao = (s: Sessao): void => {
    setSessao(s)
    gravarSessao(s)
  }

  /** Avança até o próximo link que ainda está no Inbox (pula os organizados em outro lugar). */
  const carregarAtual = useCallback(async (s: Sessao): Promise<void> => {
    let pos = s.pos
    let fora = 0
    while (pos < s.ids.length) {
      const bloco = s.ids.slice(pos, pos + 20)
      const links = await window.api.links.getMany(bloco).catch(() => [] as LinkV2[])
      const porId = new Map(links.map((l) => [l.id, l]))
      for (const id of bloco) {
        const l = porId.get(id)
        if (l && l.purpose === 'inbox' && !l.archivedAt) {
          const nova = { ...s, pos }
          salvarSessao(nova)
          setAtual(l)
          setTitulo(l.title)
          setNota(l.note ?? '')
          setVerUrl(false)
          setForaDaqui((n) => n + fora)
          return
        }
        if (!s.feitos.includes(id) && !s.pulados.includes(id)) fora++
        pos++
      }
    }
    salvarSessao({ ...s, pos })
    setForaDaqui((n) => n + fora)
    setAtual(null)
  }, [])

  // ao abrir, a triagem recebe o foco (a barra global do app pode ter puxado o foco para um campo de texto,
  // e atalhos nunca disparam enquanto se digita)
  useEffect(() => {
    const ativo = document.activeElement
    if (!raiz.current?.contains(ativo)) raiz.current?.focus()
  }, [atual === null])

  useEffect(() => {
    void (async () => {
      const salva = lerSessao()
      if (salva && salva.pos < salva.ids.length) return carregarAtual(salva)
      const ids = await window.api.links.ids({ finalidades: ['inbox'] }, 'recentes')
      const nova: Sessao = { ids, pos: 0, feitos: [], pulados: [], iniciadaEm: new Date().toISOString() }
      salvarSessao(nova)
      await carregarAtual(nova)
    })()
  }, [carregarAtual])

  async function classificar(acao: AcaoTriagem): Promise<void> {
    if (!atual || !sessao || ocupado) return
    setOcupado(true)
    setMensagem(null)
    try {
      const depois =
        acao === 'arquivar'
          ? await window.api.links.archive(atual.id, true, { seAtualizadoEm: atual.updatedAt })
          : await window.api.links.edit(atual.id, { purpose: acao }, { seAtualizadoEm: atual.updatedAt })
      setHistorico((h) => [...h.slice(-49), { id: atual.id, acao, antesPurpose: atual.purpose, depoisUpdatedAt: depois.updatedAt, pos: sessao.pos }])
      const s = { ...sessao, pos: sessao.pos + 1, feitos: [...sessao.feitos, atual.id], pulados: sessao.pulados.filter((x) => x !== atual.id) }
      await carregarAtual(s)
    } catch (e) {
      setMensagem(mensagemDe(e))
    } finally {
      setOcupado(false)
    }
  }

  async function pular(): Promise<void> {
    if (!atual || !sessao) return
    const s = { ...sessao, pos: sessao.pos + 1, pulados: sessao.pulados.includes(atual.id) ? sessao.pulados : [...sessao.pulados, atual.id] }
    await carregarAtual(s)
  }

  async function desfazer(): Promise<void> {
    const ultimo = historico.at(-1)
    if (!ultimo || !sessao || ocupado) return
    setOcupado(true)
    try {
      if (ultimo.acao === 'arquivar') await window.api.links.archive(ultimo.id, false, { seAtualizadoEm: ultimo.depoisUpdatedAt })
      else await window.api.links.edit(ultimo.id, { purpose: ultimo.antesPurpose }, { seAtualizadoEm: ultimo.depoisUpdatedAt })
      setHistorico((h) => h.slice(0, -1))
      const s = { ...sessao, pos: ultimo.pos, feitos: sessao.feitos.filter((x) => x !== ultimo.id) }
      await carregarAtual(s)
      setMensagem(t('links.tri.desfeito'))
    } catch (e) {
      setHistorico((h) => h.slice(0, -1)) // não dá para desfazer esse com segurança: sai da pilha
      setMensagem(mensagemDe(e))
    } finally {
      setOcupado(false)
    }
  }

  async function complementar(patch: Parameters<typeof window.api.links.edit>[1]): Promise<void> {
    if (!atual) return
    try {
      const l = await window.api.links.edit(atual.id, patch)
      setAtual(l)
      // a classificação anterior já não pode ser desfeita às cegas: a versão mudou
      setHistorico((h) => h.map((x) => (x.id === l.id ? { ...x, depoisUpdatedAt: l.updatedAt } : x)))
    } catch (e) {
      setMensagem(mensagemDe(e))
    }
  }

  // atalhos (desktop); nunca enquanto se digita
  useEffect(() => {
    const k = (e: KeyboardEvent): void => {
      if (digitando(document.activeElement) || excluindo || document.querySelector('.lk-modal-fundo')) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        void desfazer()
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const a = ACOES.find((x) => x.tecla === e.key)
      if (a) {
        e.preventDefault()
        void classificar(a.acao)
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        void pular()
      } else if (e.key.toLowerCase() === 'o' && atual) {
        e.preventDefault()
        acoes.abrir([atual])
      } else if (e.key === 'Escape') onSair()
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  })

  if (!sessao) return <div className="empty-hint">{t('links.lista.carregando')}</div>

  const organizados = sessao.feitos.length
  const pulados = sessao.pulados.length
  const restantes = Math.max(0, sessao.ids.length - sessao.pos)
  const pct = sessao.ids.length ? Math.round((sessao.pos / sessao.ids.length) * 100) : 100
  const categoria = categorias.find((c) => c.id === atual?.categoryId)

  return (
    <section className="lk-tri" ref={raiz} tabIndex={-1} aria-label={t('links.tri.titulo')}>
      <header className="lk-tri-topo">
        <div>
          <h3>{t('links.tri.titulo')}</h3>
          <p className="lk-visao-desc">
            {t('links.tri.progresso', { organizados, pulados, restantes, total: sessao.ids.length })}
            {foraDaqui > 0 && ` · ${t('links.tri.foraDaqui', { count: foraDaqui })}`}
          </p>
        </div>
        <div className="lk-tri-topo-acoes">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void desfazer()} disabled={!historico.length || ocupado} title="Ctrl/⌘ + Z">
            ↶ {t('links.tri.desfazer')}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onSair}>
            {t('links.tri.sair')}
          </button>
        </div>
      </header>
      <div className="lk-tri-barra" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ width: `${pct}%` }} />
      </div>
      {mensagem && (
        <p className="lk-aviso" role="status">
          {mensagem}
        </p>
      )}

      {atual ? (
        <div className="lk-tri-cartao">
          <div className="lk-tri-cabeca">
            <Avatar dominio={atual.domain} titulo={atual.title} />
            <div className="lk-tri-id">
              <input className="lk-tri-titulo" value={titulo} onChange={(e) => setTitulo(e.target.value)} onBlur={() => titulo.trim() && titulo !== atual.title && void complementar({ title: titulo })} aria-label={t('links.campo.titulo')} />
              <span className="lk-dominio">
                {atual.sensivel && '🔒 '}
                {atual.interno && '🏠 '}
                {atual.domain ?? atual.urlExibicao}
              </span>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => acoes.abrir([atual])} disabled={!atual.abrir} title="o">
              ↗ {t('links.acao.abrir')}
            </button>
          </div>
          <div className="lk-tri-meta">
            <button type="button" className="lk-link" onClick={() => setVerUrl(!verUrl)}>
              {verUrl ? t('links.tri.ocultarUrl') : t('links.tri.verUrl')}
            </button>
            {verUrl && <code className="lk-pop-url">{atual.urlExibicao}</code>}
            <span>{t('links.tri.origem', { origem: t(`links.tri.fonte.${(['manual', 'legado', 'colar', 'onetab', 'html', 'json', 'safari'].includes(atual.source) ? atual.source : 'manual') as 'manual'}`) })}</span>
            {atual.originGroup && <span>· {atual.originGroup}</span>}
            <span>· {t('links.tri.salvo', { quando: timeAgo(atual.createdAt) })}</span>
          </div>

          <div className="lk-tri-acoes" role="group" aria-label={t('links.tri.classificar')}>
            {ACOES.map(({ acao, tecla }) => (
              <button key={acao} type="button" className={`btn lk-tri-btn lk-tri-${acao}`} onClick={() => void classificar(acao)} disabled={ocupado}>
                <kbd>{tecla}</kbd> {acao === 'arquivar' ? t('links.acao.arquivar') : t(`links.finalidade.${acao}`)}
              </button>
            ))}
            <button type="button" className="btn btn-secondary lk-tri-btn" onClick={() => void pular()} disabled={ocupado}>
              <kbd>→</kbd> {t('links.tri.pular')}
            </button>
          </div>

          <details className="lk-tri-extra">
            <summary>{t('links.tri.complementar')}</summary>
            <div className="lk-tri-extra-campos">
              <select value={atual.categoryId ?? ''} onChange={(e) => void complementar({ categoryId: e.target.value ? Number(e.target.value) : null })} aria-label={t('links.campo.categoria')}>
                <option value="">{t('links.categoria.nenhuma')}</option>
                {categorias.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.icon ? `${c.icon} ` : ''}
                    {c.name}
                  </option>
                ))}
              </select>
              <TagPicker value={atual.tags.map((x) => x.name)} onChange={(tags) => void complementar({ tags })} />
              <textarea value={nota} rows={2} onChange={(e) => setNota(e.target.value)} onBlur={() => nota !== (atual.note ?? '') && void complementar({ note: nota })} placeholder={t('links.campo.anotacaoPlaceholder')} aria-label={t('links.campo.anotacao')} />
              <BuscarTitulo
                key={atual.id}
                alvo={{ id: atual.id }}
                atual={atual.title}
                interno={atual.interno}
                onUsar={(x) => {
                  setTitulo(x)
                  void complementar({ title: x })
                }}
              />
              <div className="lk-linha-campo">
                {sugerirIa && (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => sugerirIa(atual)}>
                    ✨ {t('links.tri.sugerirIa')}
                  </button>
                )}
                <button type="button" className="btn btn-danger btn-sm" onClick={() => setExcluindo(true)}>
                  {t('links.acao.excluir')}
                </button>
              </div>
            </div>
          </details>
          {(categoria || atual.tags.length > 0) && (
            <div className="lk-linha-meta">
              {categoria && <span className="lk-cat" style={{ borderColor: categoria.color }}>{categoria.name}</span>}
              {atual.tags.map((tg) => (
                <span key={tg.id} className="lk-chip">
                  {tg.name}
                </span>
              ))}
            </div>
          )}
          <p className="lk-tri-atalhos">{t('links.tri.atalhos')}</p>
        </div>
      ) : (
        <div className="lk-vazio-acao">
          <p>{t('links.tri.fim', { organizados, pulados })}</p>
          <div className="lk-linha-campo">
            {pulados > 0 && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  const nova: Sessao = { ids: sessao.pulados, pos: 0, feitos: [], pulados: [], iniciadaEm: new Date().toISOString() }
                  salvarSessao(nova)
                  void carregarAtual(nova)
                }}
              >
                {t('links.tri.revisarPulados', { count: pulados })}
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                gravarSessao(null)
                onSair()
              }}
            >
              {t('links.tri.concluir')}
            </button>
          </div>
        </div>
      )}

      {excluindo && atual && (
        <Confirmar
          titulo={t('links.excluir.titulo')}
          texto={t('links.excluir.texto', { titulo: atual.title })}
          acao={t('links.acao.excluir')}
          onConfirm={async () => {
            await window.api.links.remove(atual.id)
            await carregarAtual({ ...sessao, pos: sessao.pos + 1 })
          }}
          onClose={() => setExcluindo(false)}
        />
      )}
    </section>
  )
}
