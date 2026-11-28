import React from 'react'
import { authedUrl } from '../../api/transport'
import { calloutDaLinha, LIMITES_AULA_RICA } from '../../../shared/aulaRica'
import { BlocoCodigo, Callout, DiagramaMermaid, Solucoes, StudyBlockView, type OrcamentoAula } from './aula/AulaRica'

/**
 * Resolve o src de uma imagem: `anexos/<arquivo>` (ou `../anexos/…` vindo de uma exportação) vira a
 * rota autenticada do servidor; https é mostrado como está; o resto não carrega (fica o texto).
 */
export function imageSrc(src: string): string | null {
  const m = /^(?:\.\.\/)*anexos\/([^?#]+)$/.exec(src.trim())
  if (m) return authedUrl(`/api/estudos/anexo/${encodeURIComponent(decodeURIComponent(m[1]))}`)
  if (/^https:\/\//i.test(src)) return src
  return null
}

function Img({ src, alt, block }: { src: string; alt: string; block?: boolean }): React.ReactElement {
  const url = imageSrc(src)
  if (!url) return <span className="md-img-missing" title={src}>🖼 {alt || src}</span>
  const img = <img className="md-img" src={url} alt={alt} loading="lazy" />
  return block ? (
    <figure className="md-figure">
      {img}
      {alt && <figcaption>{alt}</figcaption>}
    </figure>
  ) : (
    img
  )
}

const IMAGE_LINE = /^\s*!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)\s*$/

/** Inline: `code`, **bold**, *italic*, [text](url). React escapes text → XSS-safe. */
function renderInline(text: string, keyBase: string): React.ReactNode[] {
  const out: React.ReactNode[] = []
  const regex = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*]+\*)|(!\[[^\]]*\]\([^)]+\))|(\[[^\]]+\]\([^)]+\))/g
  let last = 0
  let m: RegExpExecArray | null
  let i = 0
  while ((m = regex.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index))
    const tok = m[0]
    const key = `${keyBase}-${i++}`
    if (tok.startsWith('`')) {
      out.push(<code key={key} className="md-code">{tok.slice(1, -1)}</code>)
    } else if (tok.startsWith('**')) {
      out.push(<strong key={key}>{renderInline(tok.slice(2, -2), key)}</strong>)
    } else if (tok.startsWith('*')) {
      out.push(<em key={key}>{renderInline(tok.slice(1, -1), key)}</em>)
    } else if (tok.startsWith('![')) {
      const mm = /!\[([^\]]*)\]\(([^)\s]+)/.exec(tok)
      out.push(mm ? <Img key={key} src={mm[2]} alt={mm[1]} /> : tok)
    } else {
      const mm = /\[([^\]]+)\]\(([^)]+)\)/.exec(tok)
      if (mm) {
        const url = mm[2]
        out.push(
          <a key={key} className="md-link" style={{ cursor: 'pointer' }} onClick={() => window.api.app.openExternal(url)}>
            {mm[1]}
          </a>
        )
      } else out.push(tok)
    }
    last = m.index + tok.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/
const isTableStart = (lines: string[], i: number): boolean =>
  /^\s*\|.*\|/.test(lines[i] ?? '') && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])
function tableCells(line: string): string[] {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim())
}

/**
 * Minimal in-house Markdown renderer (no external lib, no dangerouslySetInnerHTML).
 * Supports: #..###### headings, ``` code fences, > quotes, - / 1. lists, | tables |, and
 * paragraphs with inline formatting. Good enough for study notes.
 *
 * `{ rico: true }` (aulas do estudo guiado e aulas importadas, formato rickos-lesson-renderer/1):
 * código com linguagem, realce e copiar; fences `mermaid` e `study-block`; callouts `> [!NOTE]`;
 * citações com Markdown dentro; soluções da autoverificação recolhidas. Sem `rico`, o resultado é
 * o de sempre (Markdown histórico e os outros módulos não mudam).
 */
export function renderMarkdown(md: string, opts: { rico?: boolean } = {}): React.ReactNode {
  const lines = (md ?? '').replace(/\r\n/g, '\n').split('\n')
  const rico = !!opts.rico
  const blocks = renderBlocks(lines, rico, { mermaid: 0, blocos: 0 }, 'r')
  return <div className={rico ? 'md-preview md-rico' : 'md-preview'}>{blocks}</div>
}

const SOLUCOES = /^(solu[cç](?:[õo]es|[aã]o)|respostas comentadas|gabarito|solutions?|soluciones?)\b/i

function renderFence(info: string, body: string, rico: boolean, orc: OrcamentoAula, k: React.Key): React.ReactNode {
  if (!rico) return <pre key={k} className="ai-output">{body}</pre>
  const lang = info.trim().split(/\s+/)[0]?.toLowerCase() ?? ''
  if (lang === 'mermaid') {
    if (++orc.mermaid > LIMITES_AULA_RICA.mermaidPorAula) return <BlocoCodigo key={k} info="text" codigo={body} />
    return <DiagramaMermaid key={k} fonte={body} />
  }
  if (lang === 'study-block') {
    if (++orc.blocos > LIMITES_AULA_RICA.studyBlocksPorAula) return <BlocoCodigo key={k} info="json" codigo={body} />
    return <StudyBlockView key={k} texto={body} />
  }
  return <BlocoCodigo key={k} info={info} codigo={body} />
}

function renderBlocks(lines: string[], rico: boolean, orc: OrcamentoAula, kp: string): React.ReactNode[] {
  const blocks: React.ReactNode[] = []
  let i = 0
  let n = 0
  const nk = (): string => `${kp}${n++}`

  while (i < lines.length) {
    const line = lines[i]
    const key = nk()

    // imagem sozinha na linha → figura com legenda (alt)
    const im = IMAGE_LINE.exec(line)
    if (im) {
      blocks.push(<Img key={key} src={im[2]} alt={im[1]} block />)
      i++
      continue
    }

    // code fence (a de fechamento usa o mesmo número de crases)
    const f = /^(`{3,})(.*)$/.exec(line)
    if (f) {
      const fecho = new RegExp(`^${f[1]}\\s*$`)
      const buf: string[] = []
      i++
      while (i < lines.length && !(rico ? fecho.test(lines[i]) : /^```/.test(lines[i]))) buf.push(lines[i++])
      i++ // closing fence
      blocks.push(renderFence(f[2], buf.join('\n'), rico, orc, key))
      continue
    }

    // heading
    const h = /^(#{1,6})\s+(.*)$/.exec(line)
    if (h) {
      const level = h[1].length
      const Tag = `h${Math.min(6, level + 1)}` as keyof JSX.IntrinsicElements
      const titulo = renderInline(h[2], `h${key}`)
      if (rico && SOLUCOES.test(h[2].replace(/[*_`]/g, '').trim())) {
        const corpo: string[] = []
        i++
        while (i < lines.length && !(/^(#{1,6})\s+/.exec(lines[i]) && (/^(#{1,6})\s+/.exec(lines[i])![1].length <= level))) corpo.push(lines[i++])
        blocks.push(<Solucoes key={key} titulo={<Tag className="md-h">{titulo}</Tag>}>{renderBlocks(corpo, rico, orc, `${key}s`)}</Solucoes>)
        continue
      }
      blocks.push(<Tag key={key} className="md-h">{titulo}</Tag>)
      i++
      continue
    }

    // blockquote (group)
    if (/^>\s?/.test(line)) {
      const buf: string[] = []
      while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ''))
      if (rico) {
        const c = calloutDaLinha(buf[0] ?? '')
        const corpo = c ? buf.slice(1) : buf
        const dentro = renderBlocks(corpo, rico, orc, `${key}q`)
        blocks.push(c ? <Callout key={key} tipo={c.tipo} titulo={c.titulo}>{dentro}</Callout> : <blockquote key={key} className="md-quote">{dentro}</blockquote>)
        continue
      }
      blocks.push(<blockquote key={key} className="md-quote">{renderInline(buf.join(' '), `q${key}`)}</blockquote>)
      continue
    }

    // unordered list
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*[-*]\s+/, ''))
      blocks.push(
        <ul key={key} className="md-list">
          {items.map((it, k) => <li key={k}>{renderInline(it, `ul${key}-${k}`)}</li>)}
        </ul>
      )
      continue
    }

    // ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = []
      const inicio = Number(/^\s*(\d+)\./.exec(line)![1])
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*\d+\.\s+/, ''))
      blocks.push(
        <ol key={key} className="md-list" start={rico && inicio !== 1 ? inicio : undefined}>
          {items.map((it, k) => <li key={k}>{renderInline(it, `ol${key}-${k}`)}</li>)}
        </ol>
      )
      continue
    }

    // table (| a | b | + separator line)
    if (isTableStart(lines, i)) {
      const head = tableCells(lines[i])
      i += 2
      const rows: string[][] = []
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(tableCells(lines[i++]))
      blocks.push(
        <div key={key} className="md-table-wrap">
          <table className="md-table">
            <thead>
              <tr>{head.map((c, k) => <th key={k}>{renderInline(c, `th${key}-${k}`)}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri}>{head.map((_, k) => <td key={k}>{renderInline(r[k] ?? '', `td${key}-${ri}-${k}`)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )
      continue
    }

    // blank line
    if (line.trim() === '') {
      i++
      continue
    }

    // paragraph (group consecutive plain lines)
    const buf: string[] = []
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^```/.test(lines[i]) &&
      !/^(#{1,6})\s+/.test(lines[i]) &&
      !/^>\s?/.test(lines[i]) &&
      !/^\s*[-*]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !IMAGE_LINE.test(lines[i]) &&
      !isTableStart(lines, i)
    ) {
      buf.push(lines[i++])
    }
    blocks.push(
      <p key={key} className="md-p">
        {buf.map((b, k) => (
          <React.Fragment key={k}>
            {k > 0 && <br />}
            {renderInline(b, `p${key}-${k}`)}
          </React.Fragment>
        ))}
      </p>
    )
  }

  return blocks
}
