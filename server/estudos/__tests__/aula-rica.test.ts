import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { calcularDelta, linguagemDoBloco, mdParaContexto, realcar, validarMermaid, validarStudyBlock, LIMITES_AULA_RICA } from '../../../shared/aulaRica'

/**
 * Aula rica (renderizador rickos-lesson-renderer/1, sem IA): contrato study-block.v1 congelado no
 * pacote masterclass vNext, filtro de Mermaid, realce sem perda, texto para outras chamadas de IA e
 * a aula de referência renderizada (sem script, sem HTML ativo, com fallback quando algo falha).
 */
const RAIZ = path.resolve(__dirname, '../../..')
const PACOTE = path.join(RAIZ, 'server/estudos/lab/r3/pacote-masterclass-vnext')
const REFERENCIA = fs.readFileSync(path.join(PACOTE, 'referencia/terraform-introducao.md'), 'utf8')
const SCHEMA = JSON.parse(fs.readFileSync(path.join(PACOTE, 'contratos/study-block.v1.schema.json'), 'utf8')) as { oneOf: { properties: Record<string, { const?: unknown; type?: string; minLength?: number; maxLength?: number; minimum?: number; maximum?: number; minItems?: number; maxItems?: number }>; required: string[] }[] }

function fences(md: string, lang: string): string[] {
  const out: string[] = []
  const re = new RegExp('^```' + lang + '\\s*\\n([\\s\\S]*?)\\n```\\s*$', 'gm')
  let m: RegExpExecArray | null
  while ((m = re.exec(md))) out.push(m[1])
  return out
}

const comparacao = () => ({ version: 1, type: 'comparison', title: 'T', items: [{ title: 'A', points: ['a'] }, { title: 'B', points: ['b'] }], fallback: 'F' })
const quantidade = () => ({ version: 1, type: 'quantity-delta', title: 'T', entityLabel: 'servidores', currentLabel: 'Atual', desiredLabel: 'Desejado', min: 0, max: 6, current: 1, desired: 3, increaseLabel: 'Criar', preserveLabel: 'Preservar', decreaseLabel: 'Remover', fallback: 'F' })
const ok = (o: unknown): boolean => validarStudyBlock(JSON.stringify(o)).ok

/** O renderizador é .tsx do front (fora do tsconfig do servidor): import por caminho, tipado aqui. */
const RENDERER = path.join(RAIZ, 'src/modules/estudos/markdown.tsx')
const importarRenderer = (): Promise<{ renderMarkdown: (md: string, o?: { rico?: boolean }) => React.ReactNode }> => import(RENDERER)

/** O front importa i18n/transport, que tocam document/localStorage ao carregar: stub mínimo (sem jsdom). */
function stubDoNavegador(): void {
  const g = globalThis as unknown as Record<string, unknown>
  if (g.document) return
  // o Vite trata `import './x.css'`; no Node, CSS não tem efeito no HTML gerado
  ;(require as unknown as { extensions: Record<string, () => void> }).extensions['.css'] = () => undefined
  const mem = new Map<string, string>()
  g.localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) }
  g.document = { documentElement: { lang: 'pt-BR', dataset: {} } }
  g.window = g
}

async function renderizar(md: string): Promise<string> {
  stubDoNavegador()
  const { renderMarkdown } = await importarRenderer()
  return renderToStaticMarkup(React.createElement(React.Fragment, null, renderMarkdown(md, { rico: true })))
}

describe('study-block.v1 (contrato do pacote)', () => {
  it('os exemplos da aula de referência e do prompt são válidos', () => {
    const blocos = fences(REFERENCIA, 'study-block')
    assert.equal(blocos.length, 2)
    for (const b of blocos) assert.ok(validarStudyBlock(b).ok, b)
    assert.ok(ok(comparacao()) && ok(quantidade()))
  })

  it('o validador segue o schema congelado campo a campo (obrigatórios, extras, limites de tamanho)', () => {
    const bases = { comparison: comparacao, 'quantity-delta': quantidade }
    for (const ramo of SCHEMA.oneOf) {
      const tipo = ramo.properties.type.const as keyof typeof bases
      const base = bases[tipo]
      assert.deepEqual(Object.keys(base()).sort(), [...ramo.required].sort(), `${tipo}: campos do exemplo = required do schema`)
      for (const campo of ramo.required) {
        const sem = base() as Record<string, unknown>
        delete sem[campo]
        assert.equal(ok(sem), false, `${tipo}: sem ${campo}`)
      }
      assert.equal(ok({ ...base(), extra: 'x' }), false, `${tipo}: campo extra`)
      for (const [campo, p] of Object.entries(ramo.properties)) {
        if (p.type === 'string' && p.maxLength) {
          assert.ok(ok({ ...base(), [campo]: 'x'.repeat(p.maxLength) }), `${tipo}.${campo} no limite`)
          assert.equal(ok({ ...base(), [campo]: 'x'.repeat(p.maxLength + 1) }), false, `${tipo}.${campo} acima do limite`)
          assert.equal(ok({ ...base(), [campo]: '' }), false, `${tipo}.${campo} vazio`)
        }
        if (p.type === 'integer') {
          assert.equal(ok({ ...base(), [campo]: (p.maximum ?? 20) + 1 }), false, `${tipo}.${campo} > máximo`)
          assert.equal(ok({ ...base(), [campo]: 1.5 }), false, `${tipo}.${campo} não inteiro`)
          assert.equal(ok({ ...base(), [campo]: '3' }), false, `${tipo}.${campo} string`)
        }
      }
    }
  })

  it('regras além do schema: min < max, valores no intervalo, itens 2–3, pontos 1–6, orçamento de bytes', () => {
    assert.equal(ok({ ...quantidade(), min: 4, max: 4, current: 4, desired: 4 }), false)
    assert.equal(ok({ ...quantidade(), max: 2, desired: 3 }), false)
    assert.equal(ok({ ...quantidade(), min: 2, current: 1 }), false)
    assert.equal(ok({ ...comparacao(), items: [comparacao().items[0]] }), false)
    assert.equal(ok({ ...comparacao(), items: [...comparacao().items, ...comparacao().items] }), false)
    assert.equal(ok({ ...comparacao(), items: [{ title: 'A', points: [] }, { title: 'B', points: ['b'] }] }), false)
    assert.equal(ok({ ...comparacao(), items: [{ title: 'A', points: Array(7).fill('p') }, { title: 'B', points: ['b'] }] }), false)
    assert.equal(ok({ ...comparacao(), items: [{ title: 'A', points: [{ html: '<b>x</b>' }] }, { title: 'B', points: ['b'] }] }), false)
    assert.equal(ok({ ...comparacao(), version: 2 }), false)
    assert.equal(ok({ ...comparacao(), type: 'script' }), false)
    assert.equal(validarStudyBlock('{"version":1,').ok, false)
    assert.equal(validarStudyBlock('[1,2]').ok, false)
    assert.equal(validarStudyBlock(' '.repeat(LIMITES_AULA_RICA.bytesStudyBlock + 1)).ok, false)
  })

  it('quantity-delta calcula com a fórmula fixa', () => {
    assert.deepEqual(calcularDelta(1, 3), { aumentar: 2, preservar: 1, diminuir: 0 })
    assert.deepEqual(calcularDelta(5, 3), { aumentar: 0, preservar: 3, diminuir: 2 })
    assert.deepEqual(calcularDelta(0, 0), { aumentar: 0, preservar: 0, diminuir: 0 })
  })
})

describe('Mermaid (primeira barreira)', () => {
  it('os diagramas da referência passam; tipos permitidos', () => {
    const ds = fences(REFERENCIA, 'mermaid')
    assert.equal(ds.length, 8)
    for (const d of ds) assert.ok(validarMermaid(d).ok, d)
    assert.equal(validarMermaid('sequenceDiagram\n  A->>B: oi').ok, true)
    assert.equal(validarMermaid('stateDiagram-v2\n  [*] --> Criado').ok, true)
    assert.equal(validarMermaid('erDiagram\n  CLIENTE ||--o{ PEDIDO : faz').ok, true)
    assert.equal(validarMermaid('graph LR\n  A --> B').ok, true)
  })

  it('recusa tipos fora da lista, diretivas, HTML, links, cliques, estilos e tamanho excessivo', () => {
    const casos = [
      'pie\n  "a": 1',
      'gitGraph\n  commit',
      'architecture-beta\n  service a(cloud)[A]',
      '%%{init: {"securityLevel": "loose"}}%%\nflowchart TD\n  A --> B',
      '---\nconfig:\n  theme: dark\n---\nflowchart TD\n  A --> B',
      'flowchart TD\n  A["<img src=x onerror=alert(1)>"] --> B',
      'flowchart TD\n  A["<script>alert(1)</script>"] --> B',
      'flowchart TD\n  A --> B\n  click A "https://evil.example" _blank',
      'flowchart TD\n  A --> B\n  click A callback',
      'flowchart TD\n  A --> B\n  style A fill:#f00',
      'flowchart TD\n  A --> B\n  classDef x fill:#f00',
      'flowchart TD\n  A:::x --> B',
      'flowchart TD\n  A["javascript:alert(1)"] --> B',
      'flowchart TD\n  A["fa:fa-user"] --> B',
      'flowchart TD\n  A["&#60;b&#62;"] --> B',
      'flowchart TD\n' + '  A --> B\n'.repeat(LIMITES_AULA_RICA.linhasMermaid)
    ]
    for (const c of casos) assert.equal(validarMermaid(c).ok, false, c)
  })
})

describe('realce de sintaxe', () => {
  it('não perde nem altera caractere (todas as linguagens da referência)', () => {
    const re = /^```(\w[\w-]*)\s*\n([\s\S]*?)\n```\s*$/gm
    let m: RegExpExecArray | null
    let n = 0
    while ((m = re.exec(REFERENCIA))) {
      const { gramatica } = linguagemDoBloco(m[1])
      assert.equal(realcar(m[2], gramatica).map((t) => t.v).join(''), m[2], m[1])
      n++
    }
    assert.ok(n >= 15)
  })

  it('HCL, TypeScript, Python, shell, YAML, JSON e diff ganham tokens com sentido', () => {
    const hcl = realcar('resource "aws_s3_bucket" "arquivos" {\n  bucket = "x" # nome\n}', 'hcl')
    assert.ok(hcl.some((t) => t.t === 'kw' && t.v === 'resource'))
    assert.ok(hcl.some((t) => t.t === 'str' && t.v === '"aws_s3_bucket"'))
    assert.ok(hcl.some((t) => t.t === 'attr' && t.v === 'bucket'))
    assert.ok(hcl.some((t) => t.t === 'com' && t.v === '# nome'))
    assert.ok(realcar('const x = await f(1)', 'typescript').some((t) => t.t === 'kw' && t.v.includes('const')))
    assert.ok(realcar('def f():\n  return None', 'python').some((t) => t.t === 'kw' && t.v === 'def'))
    assert.ok(realcar('terraform plan -out=x.tfplan # comentário', 'bash').some((t) => t.t === 'fn' && t.v === 'terraform'))
    assert.ok(realcar('servidores:\n  quantidade: 3', 'yaml').some((t) => t.t === 'attr' && t.v === 'quantidade'))
    assert.ok(realcar('{"a": true}', 'json').some((t) => t.t === 'attr' && t.v === '"a"'))
    const d = realcar('- a\n+ b\n', 'diff')
    assert.deepEqual(d.map((t) => t.t), ['del', 'add'])
    assert.equal(linguagemDoBloco('mermaid').gramatica, 'text')
    assert.equal(linguagemDoBloco('tf').rotulo, 'HCL')
    assert.equal(linguagemDoBloco('<script>').rotulo, 'script')
  })

  it('código grande demais fica em texto puro', () => {
    const grande = 'a '.repeat(LIMITES_AULA_RICA.caracteresRealce)
    assert.deepEqual(realcar(grande, 'hcl'), [{ t: 'txt', v: grande }])
  })
})

describe('texto para Practice Designer, Tutor e Technical Reviewer', () => {
  it('aula sem study-block é devolvida byte a byte (hash de entrada não muda)', () => {
    const md = '# Aula\n\n```mermaid\nflowchart TD\n  A --> B\n```\n\nTexto.'
    assert.equal(mdParaContexto(md), md)
  })

  it('study-block válido vira descrição em texto; inválido fica como veio', () => {
    const t = mdParaContexto(REFERENCIA)
    assert.ok(!t.includes('```study-block'))
    assert.ok(t.includes('[Comparação visual: Duas formas de administrar infraestrutura]'))
    assert.ok(t.includes('[Exploração interativa: Experimente o modelo declarativo]'))
    assert.ok(t.includes('modelo simplificado') || t.includes('Modelo simplificado'))
    assert.ok(t.includes('```mermaid'), 'Mermaid continua como texto')
    const invalido = '```study-block\n{"version":1,"type":"x"}\n```'
    assert.equal(mdParaContexto(invalido), invalido)
  })
})

describe('aula de referência renderizada (sem chamada de IA)', () => {
  it('código com linguagem e copiar, diagramas, blocos, callouts e soluções recolhidas', async () => {
    const html = await renderizar(REFERENCIA)
    assert.equal((html.match(/class="ar-codigo"/g) ?? []).length, 6)
    assert.equal((html.match(/class="ar-diagrama"/g) ?? []).length, 8)
    assert.equal((html.match(/class="ar-bloco ar-comparacao"/g) ?? []).length, 1)
    assert.equal((html.match(/class="ar-bloco ar-quantidade"/g) ?? []).length, 1)
    assert.equal((html.match(/class="ar-callout ar-callout-important"/g) ?? []).length, 1)
    assert.equal((html.match(/class="ar-callout ar-callout-note"/g) ?? []).length, 1)
    assert.ok(/<details class="ar-solucoes">[\s\S]*Soluções comentadas/.test(html))
    for (const l of ['HCL', 'Python', 'TypeScript', 'YAML', 'Diff', 'Texto']) assert.ok(html.includes(`>${l}</span>`), l)
    assert.ok(html.includes('type="range"'))
    assert.ok(html.includes('md-table'))
  })

  it('HTML, script e link ativo vindos da IA aparecem como texto; JSON e Mermaid quebrados têm fallback', async () => {
    const md = [
      '# T',
      '<script>alert(1)</script> <img src=x onerror=alert(1)>',
      '```html\n<script>alert(2)</script>\n```',
      '```study-block\n{"version":1,"type":"comparison","title":"x"\n```',
      '```study-block\n{"version":1,"type":"quantity-delta","title":"t","entityLabel":"e","currentLabel":"a","desiredLabel":"d","min":3,"max":2,"current":2,"desired":2,"increaseLabel":"i","preserveLabel":"p","decreaseLabel":"d","fallback":"f"}\n```',
      '```mermaid\n%%{init: {"securityLevel":"loose"}}%%\nflowchart TD\n  A --> B\n```',
      '```mermaid\npie\n  "a": 1\n```',
      '> [!WARNING]\n> <b>texto</b> **forte**',
      '> [!DANGER]\n> não é callout'
    ].join('\n\n')
    const html = await renderizar(md)
    assert.ok(!/<script/i.test(html) && !/<img/i.test(html) && !/<[^>]*\son[a-z]+=/i.test(html))
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
    assert.equal((html.match(/class="ar-fallback"/g) ?? []).length, 4)
    assert.ok(html.includes('ar-callout-warning') && html.includes('&lt;b&gt;texto&lt;/b&gt;'))
    assert.ok(html.includes('[!DANGER]'), 'marcador desconhecido = citação comum')
  })

  it('sem `rico`, o Markdown histórico continua igual (fence = <pre class="ai-output">)', async () => {
    stubDoNavegador()
    const { renderMarkdown } = await importarRenderer()
    const html = renderToStaticMarkup(React.createElement(React.Fragment, null, renderMarkdown('```hcl\nx = 1\n```\n\n> [!NOTE]\n> a')))
    assert.ok(html.includes('<pre class="ai-output">x = 1</pre>'))
    assert.ok(html.includes('<blockquote class="md-quote">[!NOTE] a</blockquote>'))
    assert.ok(!html.includes('ar-'))
  })

  it('código e itálico dentro de negrito são formatados (sem crases literais)', async () => {
    const html = await renderizar('**Planejar (`terraform plan`).** e *um `x` aqui*')
    assert.ok(html.includes('<strong>Planejar (<code class="md-code">terraform plan</code>).</strong>'), html)
    assert.ok(html.includes('<em>um <code class="md-code">x</code> aqui</em>'), html)
  })

  it('orçamento: diagramas e blocos acima do limite viram texto', async () => {
    const md = Array(LIMITES_AULA_RICA.mermaidPorAula + 2).fill('```mermaid\nflowchart TD\n  A --> B\n```').join('\n\n')
    const html = await renderizar(md)
    assert.equal((html.match(/class="ar-diagrama"/g) ?? []).length, LIMITES_AULA_RICA.mermaidPorAula)
    assert.equal((html.match(/class="ar-codigo"/g) ?? []).length, 2)
  })
})
