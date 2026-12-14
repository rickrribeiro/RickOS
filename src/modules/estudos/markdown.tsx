import React from 'react'
import { calloutDaLinha, LIMITES_AULA_RICA } from '../../../shared/aulaRica'
import { renderMarkdown as renderizar, type ExtensaoMarkdown } from '../../components/markdown'
import { BlocoCodigo, Callout, DiagramaMermaid, Solucoes, StudyBlockView, type OrcamentoAula } from './aula/AulaRica'

export { imageSrc } from '../../components/markdown'

const SOLUCOES = /^(solu[cç](?:[õo]es|[aã]o)|respostas comentadas|gabarito|solutions?|soluciones?)\b/i

/**
 * Modo rico das aulas (estudo guiado e aulas importadas, formato rickos-lesson-renderer/1), como extensão do
 * Markdown da plataforma (src/components/markdown.tsx): código com linguagem, realce e copiar; fences `mermaid` e
 * `study-block` (com orçamento por aula); callouts `> [!NOTE]`; citações com Markdown dentro; soluções da
 * autoverificação recolhidas; listas numeradas no número escrito.
 */
function extensaoRica(): ExtensaoMarkdown {
  const orc: OrcamentoAula = { mermaid: 0, blocos: 0 }
  return {
    classe: 'md-rico',
    cercaExata: true,
    inicioDaLista: true,
    cerca(info, body, k) {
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
    },
    secaoRecolhida: (texto) =>
      SOLUCOES.test(texto) ? (titulo, corpo, k) => <Solucoes key={k} titulo={titulo}>{corpo}</Solucoes> : null,
    citacao(buf, k, blocos) {
      const c = calloutDaLinha(buf[0] ?? '')
      const dentro = blocos(c ? buf.slice(1) : buf, `${k}q`)
      return c ? <Callout key={k} tipo={c.tipo} titulo={c.titulo}>{dentro}</Callout> : <blockquote key={k} className="md-quote">{dentro}</blockquote>
    }
  }
}

/** Markdown de Estudos: o da plataforma; `{ rico: true }` liga a extensão das aulas. */
export function renderMarkdown(md: string, opts: { rico?: boolean } = {}): React.ReactNode {
  return renderizar(md, opts.rico ? extensaoRica() : null)
}
