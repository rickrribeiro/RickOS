import React, { useEffect, useMemo, useRef, useState } from 'react'
import { calcularDelta, linguagemDoBloco, realcar, validarMermaid, validarStudyBlock, type BlocoComparacao, type BlocoQuantidade, type TipoCallout } from '../../../../shared/aulaRica'
import { t } from '../../../i18n'
import { copiarTexto } from './copiar'
import './aula.css'

/**
 * Componentes da aula rica. Todos recebem DADOS (strings, inteiros) e os mostram como texto React;
 * nenhum executa código, avalia expressão, injeta HTML vindo da IA ou busca recurso externo.
 * O único SVG inserido é o que o Mermaid local gera, depois de: filtro do fonte (`validarMermaid`),
 * `securityLevel: 'strict'` sem rótulos HTML, e sanitização com DOMPurify (sem script, link,
 * foreignObject, imagem, `use`, animação, handlers nem `url()` externo).
 */

// ── Código ───────────────────────────────────────────────────────────────────

export function BlocoCodigo({ info, codigo }: { info: string; codigo: string }): React.ReactElement {
  const { rotulo, gramatica } = linguagemDoBloco(info)
  const tokens = useMemo(() => realcar(codigo, gramatica), [codigo, gramatica])
  const [copiado, setCopiado] = useState(false)
  const copiar = async (): Promise<void> => {
    if (await copiarTexto(codigo)) {
      setCopiado(true)
      window.setTimeout(() => setCopiado(false), 1500)
    }
  }
  return (
    <figure className="ar-codigo">
      <figcaption className="ar-codigo-cab">
        <span className="ar-codigo-ling">{rotulo}</span>
        <button type="button" className="ar-codigo-copiar" onClick={copiar} aria-label={t('ar.copiarCodigo')}>
          {copiado ? t('ar.copiado') : t('ar.copiar')}
        </button>
      </figcaption>
      <pre className={`ar-pre ar-lang-${gramatica}`} tabIndex={0}>
        <code>
          {tokens.map((tk, i) => (tk.t === 'txt' ? <React.Fragment key={i}>{tk.v}</React.Fragment> : <span key={i} className={`tk-${tk.t}`}>{tk.v}</span>))}
        </code>
      </pre>
    </figure>
  )
}

// ── Mermaid ──────────────────────────────────────────────────────────────────

type MermaidApi = typeof import('mermaid').default
type Purify = typeof import('dompurify').default

let carga: Promise<{ mermaid: MermaidApi; purify: Purify }> | null = null
let fila: Promise<unknown> = Promise.resolve()
let seq = 0

const TAGS_PROIBIDAS = ['foreignObject', 'script', 'a', 'image', 'img', 'use', 'animate', 'animateMotion', 'animateTransform', 'set', 'iframe', 'object', 'embed', 'feImage']
const CSS_PERIGOSO = /@import|expression\s*\(|url\(\s*['"]?\s*(?!#)/i

function carregar(): Promise<{ mermaid: MermaidApi; purify: Purify }> {
  carga ??= Promise.all([import('mermaid'), import('dompurify')]).then(([m, p]) => {
    const purify = p.default
    // CSS gerado pelo Mermaid só referencia marcadores locais (url(#…)); qualquer outra coisa sai
    purify.addHook('uponSanitizeAttribute', (_n, data) => {
      if (CSS_PERIGOSO.test(data.attrValue)) data.keepAttr = false
    })
    purify.addHook('uponSanitizeElement', (node, data) => {
      if (data.tagName === 'style' && CSS_PERIGOSO.test(node.textContent ?? '')) node.parentNode?.removeChild(node)
    })
    return { mermaid: m.default, purify }
  })
  return carga
}

function cor(nome: string, padrao: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(nome).trim()
  return /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v) ? v : padrao
}

function configMermaid(): Parameters<MermaidApi['initialize']>[0] {
  const escuro = document.documentElement.dataset.theme !== 'light'
  const fundo = cor('--bg-secondary', escuro ? '#1f2128' : '#ffffff')
  const no = cor('--bg-tertiary', escuro ? '#2a2d36' : '#f1f3f7')
  const texto = cor('--text-primary', escuro ? '#e8e8ea' : '#1b1d22')
  const linha = cor('--text-secondary', escuro ? '#a0a3ad' : '#4b5060')
  const borda = cor('--accent', '#6366f1')
  const fonte = getComputedStyle(document.body).fontFamily || 'sans-serif'
  return {
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'base',
    htmlLabels: false,
    suppressErrorRendering: true,
    maxTextSize: 6000,
    maxEdges: 200,
    fontFamily: fonte,
    flowchart: { htmlLabels: false, useMaxWidth: true, curve: 'basis' },
    sequence: { useMaxWidth: true },
    state: { useMaxWidth: true },
    er: { useMaxWidth: true },
    themeVariables: {
      darkMode: escuro,
      background: fundo,
      primaryColor: no,
      primaryTextColor: texto,
      primaryBorderColor: borda,
      secondaryColor: fundo,
      tertiaryColor: fundo,
      lineColor: linha,
      textColor: texto,
      mainBkg: no,
      clusterBkg: fundo,
      clusterBorder: linha,
      edgeLabelBackground: fundo,
      actorBkg: no,
      actorBorder: borda,
      actorTextColor: texto,
      signalColor: linha,
      signalTextColor: texto,
      noteBkgColor: fundo,
      noteTextColor: texto,
      noteBorderColor: linha,
      fontFamily: fonte
    }
  }
}

const comTempo = <T,>(p: Promise<T>, ms: number): Promise<T> => Promise.race([p, new Promise<T>((_, rej) => window.setTimeout(() => rej(new Error('timeout')), ms))])

/** Renderiza em fila (o Mermaid não gosta de renders simultâneos) e devolve o SVG já sanitizado. */
function renderizar(fonte: string): Promise<DocumentFragment> {
  const tarefa = fila.then(async () => {
    const { mermaid, purify } = await carregar()
    mermaid.initialize(configMermaid())
    const id = `ar-mmd-${++seq}`
    try {
      const { svg } = await comTempo(mermaid.render(id, fonte), 5000)
      return purify.sanitize(svg, {
        USE_PROFILES: { svg: true, svgFilters: true },
        ADD_TAGS: ['style'],
        FORBID_TAGS: TAGS_PROIBIDAS,
        FORBID_ATTR: ['href', 'xlink:href', 'src', 'action', 'formaction'],
        RETURN_DOM_FRAGMENT: true
      }) as DocumentFragment
    } finally {
      document.getElementById(id)?.remove()
      document.getElementById(`d${id}`)?.remove()
    }
  })
  fila = tarefa.catch(() => undefined)
  return tarefa
}

function useTema(): string {
  const [tema, setTema] = useState(() => `${document.documentElement.dataset.theme}|${document.documentElement.dataset.skin}|${document.documentElement.dataset.palette}`)
  useEffect(() => {
    const d = document.documentElement
    const obs = new MutationObserver(() => setTema(`${d.dataset.theme}|${d.dataset.skin}|${d.dataset.palette}`))
    obs.observe(d, { attributes: true, attributeFilter: ['data-theme', 'data-skin', 'data-palette'] })
    return () => obs.disconnect()
  }, [])
  return tema
}

function FonteEscapada({ fonte, aviso }: { fonte: string; aviso: string }): React.ReactElement {
  return (
    <div className="ar-fallback">
      <p className="ar-fallback-aviso">{aviso}</p>
      <pre className="ar-pre">
        <code>{fonte}</code>
      </pre>
    </div>
  )
}

export function DiagramaMermaid({ fonte }: { fonte: string }): React.ReactElement {
  const validacao = useMemo(() => validarMermaid(fonte), [fonte])
  const tema = useTema()
  const alvo = useRef<HTMLDivElement>(null)
  const grande = useRef<HTMLDivElement>(null)
  const [estado, setEstado] = useState<'carregando' | 'ok' | 'erro'>('carregando')
  const [svg, setSvg] = useState<DocumentFragment | null>(null)
  const [ampliado, setAmpliado] = useState(false)

  useEffect(() => {
    if (!validacao.ok) return
    let vivo = true
    setEstado('carregando')
    renderizar(fonte.trim())
      .then((frag) => {
        if (!vivo) return
        if (!frag.querySelector('svg')) throw new Error('sem svg')
        setSvg(frag)
        setEstado('ok')
      })
      .catch(() => vivo && setEstado('erro'))
    return () => {
      vivo = false
    }
  }, [fonte, tema, validacao.ok])

  useEffect(() => {
    if (estado !== 'ok' || !svg) return
    for (const [box, solto] of [[alvo.current, false], [ampliado ? grande.current : null, true]] as const) {
      if (!box) continue
      box.replaceChildren(svg.cloneNode(true))
      const el = box.querySelector('svg')
      if (!el) continue
      el.setAttribute('role', 'img')
      el.setAttribute('aria-label', t('ar.diagrama'))
      if (solto) {
        // ampliado: tamanho natural do viewBox, com rolagem dentro do painel
        const vb = el.viewBox?.baseVal
        el.style.maxWidth = 'none'
        if (vb?.width) el.setAttribute('width', String(Math.max(vb.width, 320)))
      }
    }
  }, [estado, svg, ampliado])

  useEffect(() => {
    if (!ampliado) return
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setAmpliado(false)
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [ampliado])

  if (!validacao.ok) return <FonteEscapada fonte={fonte} aviso={t('ar.diagramaNaoPermitido', { motivo: validacao.erro })} />
  if (estado === 'erro') return <FonteEscapada fonte={fonte} aviso={t('ar.diagramaIndisponivel')} />
  return (
    <figure className="ar-diagrama">
      <div className="ar-diagrama-svg" ref={alvo} aria-busy={estado === 'carregando'}>
        {estado === 'carregando' && <span className="ar-diagrama-carregando">{t('ar.carregandoDiagrama')}</span>}
      </div>
      {estado === 'ok' && (
        <figcaption className="ar-diagrama-acoes">
          <button type="button" onClick={() => setAmpliado(true)}>{t('ar.ampliar')}</button>
          <details>
            <summary>{t('ar.verFonte')}</summary>
            <pre className="ar-pre">
              <code>{fonte}</code>
            </pre>
          </details>
        </figcaption>
      )}
      {ampliado && (
        <div className="modal-overlay ar-zoom" onClick={() => setAmpliado(false)} role="dialog" aria-modal="true" aria-label={t('ar.diagrama')}>
          <div className="ar-zoom-painel" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="btn btn-secondary btn-sm ar-zoom-fechar" onClick={() => setAmpliado(false)}>{t('ar.fechar')}</button>
            <div className="ar-zoom-svg" ref={grande} />
          </div>
        </div>
      )}
    </figure>
  )
}

// ── study-block ──────────────────────────────────────────────────────────────

function Comparacao({ b }: { b: BlocoComparacao }): React.ReactElement {
  return (
    <section className="ar-bloco ar-comparacao" aria-label={b.title}>
      <h4 className="ar-bloco-titulo">{b.title}</h4>
      <div className={`ar-comparacao-cols ar-cols-${b.items.length}`}>
        {b.items.map((it, i) => (
          <div key={i} className="ar-comparacao-col">
            <h5>{it.title}</h5>
            <ul>
              {it.points.map((p, k) => (
                <li key={k}>{p}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <p className="ar-bloco-conclusao">{b.fallback}</p>
    </section>
  )
}

function Quantidade({ b }: { b: BlocoQuantidade }): React.ReactElement {
  const [atual, setAtual] = useState(b.current)
  const [desejado, setDesejado] = useState(b.desired)
  const r = calcularDelta(atual, desejado)
  const base = useRef(`ar-q-${Math.random().toString(36).slice(2, 8)}`).current
  const mudou = atual !== b.current || desejado !== b.desired
  const slider = (id: string, rotulo: string, valor: number, set: (n: number) => void): React.ReactElement => (
    <div className="ar-q-slider">
      <label htmlFor={id}>
        {rotulo}: <strong>{valor}</strong> {b.entityLabel}
      </label>
      <input id={id} type="range" min={b.min} max={b.max} step={1} value={valor} onChange={(e) => set(Number(e.target.value))} aria-valuetext={`${valor} ${b.entityLabel}`} />
    </div>
  )
  return (
    <section className="ar-bloco ar-quantidade" aria-label={b.title}>
      <h4 className="ar-bloco-titulo">{b.title}</h4>
      {slider(`${base}-a`, b.currentLabel, atual, setAtual)}
      {slider(`${base}-d`, b.desiredLabel, desejado, setDesejado)}
      <div className="ar-q-resultado" aria-live="polite">
        <span className="ar-q-chip ar-q-mais">
          {b.increaseLabel}: <strong>{r.aumentar}</strong>
        </span>
        <span className="ar-q-chip">
          {b.preserveLabel}: <strong>{r.preservar}</strong>
        </span>
        <span className="ar-q-chip ar-q-menos">
          {b.decreaseLabel}: <strong>{r.diminuir}</strong>
        </span>
      </div>
      <div className="ar-q-rodape">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={!mudou}
          onClick={() => {
            setAtual(b.current)
            setDesejado(b.desired)
          }}
        >
          {t('ar.restaurar')}
        </button>
        <span className="ar-q-nota">{t('ar.exploracaoNaoConta')}</span>
      </div>
      <p className="ar-bloco-conclusao">{b.fallback}</p>
    </section>
  )
}

export function StudyBlockView({ texto }: { texto: string }): React.ReactElement {
  const r = useMemo(() => validarStudyBlock(texto.trim()), [texto])
  if (!r.ok) return <FonteEscapada fonte={texto} aviso={t('ar.blocoInvalido', { motivo: r.erro })} />
  return r.bloco.type === 'comparison' ? <Comparacao b={r.bloco} /> : <Quantidade b={r.bloco} />
}

// ── Callouts e soluções ──────────────────────────────────────────────────────

const ICONE: Record<TipoCallout, string> = { note: 'ℹ️', tip: '💡', important: '❗', warning: '⚠️', example: '🧪' }

export function Callout({ tipo, titulo, children }: { tipo: TipoCallout; titulo: string | null; children: React.ReactNode }): React.ReactElement {
  return (
    <aside className={`ar-callout ar-callout-${tipo}`} role="note">
      <p className="ar-callout-titulo">
        <span aria-hidden="true">{ICONE[tipo]}</span> {titulo ?? t(`ar.callout.${tipo}` as 'ar.callout.note')}
      </p>
      <div className="ar-callout-corpo">{children}</div>
    </aside>
  )
}

/** Soluções da autoverificação ficam recolhidas: tentar antes de ler continua possível. */
export function Solucoes({ titulo, children }: { titulo: React.ReactNode; children: React.ReactNode }): React.ReactElement {
  return (
    <details className="ar-solucoes">
      <summary>
        {titulo} <span className="ar-solucoes-dica">{t('ar.mostrarSolucoes')}</span>
      </summary>
      <div className="ar-solucoes-corpo">{children}</div>
    </details>
  )
}

/** Orçamento por aula: passou do limite, o restante aparece como fonte escapada. */
export interface OrcamentoAula {
  mermaid: number
  blocos: number
}
