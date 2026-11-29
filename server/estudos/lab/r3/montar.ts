import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { MASCARA } from '../avaliacao'
import { blocosDelimitados, DIR_FONTES, escaparDados, lerFrontmatterV1, validarTemplateV1 } from '../prompts'
import { carregarSchema, validarEstrutura, type OperacaoR3 } from './contrato'
import { lerDoPacote } from './pacote'

/**
 * Montagem dos prompts da R3 a partir dos templates externos (preservados no pacote) e dos fixtures
 * autorizados (pacote/cenarios). Reusa o leitor de frontmatter V1, a validação de template e a
 * proteção de interpolação das rodadas R2 (passagem única; `<` de delimitador de bloco vira `&lt;`).
 *
 * Serialização das variáveis (canônica; a mesma de shared/prompts/estudos/v2/base.ts):
 * - texto: literal, como está no fixture;
 * - null: `nulo` (o mesmo token das rodadas R2 para idioma-alvo não aplicável);
 * - lista vazia no nível da variável: `[ausente: nenhum item fornecido]`;
 * - objeto ou lista: JSON com chaves em ordem alfabética (recursiva) e indentação de 2 espaços;
 *   listas mantêm a ordem do fixture. Listas vazias dentro do objeto ficam `[]` (ausência explícita).
 * - curriculo_proposto (revisor): o texto JSON do currículo exatamente como foi congelado, sem
 *   reserializar (o controle é a referência com os bytes preservados).
 */
export const ARQUIVO_TEMPLATE: Record<OperacaoR3, string> = {
  'curriculum-architect': 'prompts/curriculum-architect.v1.md',
  'curriculum-reviewer': 'prompts/curriculum-reviewer.v1.md'
}

export const CENARIOS_R3 = ['terraform', 'mandarim', 'backend-jogos', 'sistemas-distribuidos', 'escopo-curto-controle'] as const

export interface FixtureR3 {
  id: string
  natureza: string
  variaveis: Record<string, unknown>
  arquivo: string
  sha256: string
  texto: string
}

export function carregarFixture(id: string): FixtureR3 {
  if (!(CENARIOS_R3 as readonly string[]).includes(id)) throw new Error(`Cenário R3 desconhecido: ${id}. Disponíveis: ${CENARIOS_R3.join(', ')}`)
  const arquivo = `cenarios/${id}.json`
  const { texto, sha256 } = lerDoPacote(arquivo)
  const j = JSON.parse(texto) as { id: string; natureza: string; variaveis: Record<string, unknown> }
  if (j.id !== id) throw new Error(`${arquivo}: id ${j.id} ≠ ${id}`)
  return { id, natureza: j.natureza, variaveis: j.variaveis, arquivo, sha256, texto }
}

export function canonico(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonico)
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonico((v as Record<string, unknown>)[k])]))
  return v
}

export function serializarVariavel(v: unknown): string {
  if (v === null || v === undefined) return 'nulo'
  if (typeof v === 'string') return v
  if (Array.isArray(v) && !v.length) return '[ausente: nenhum item fornecido]'
  return JSON.stringify(canonico(v), null, 2)
}

export interface TemplateR3 {
  op: OperacaoR3
  arquivo: string
  sha256: string
  meta: Record<string, string>
  variaveis: string[]
  blocos: string[]
  corpo: string
}

/**
 * Versões DERIVADAS de um template externo (ex.: Curriculum Architect V1.1 ou V1.3), descritas em
 * shared/prompts/estudos/v2/fontes/PROVENIENCIA.json. A versão `curriculum-architect-v1.1` corresponde ao ID
 * `curriculum-architect.v1.1`. Vigente: o arquivo está nas fontes de produção. Aposentada: o laboratório usa a
 * cópia registrada em `laboratorio` (com o hash conferido); sem cópia, a versão só existe no histórico Git
 * (`commit` + `caminhoNoCommit`) e não é carregada. Sem `versao`, carrega o template original do pacote R3.
 */
export interface ManifestoDerivado {
  versao: string
  operacao: OperacaoR3
  origem: string
  situacao: 'vigente' | 'aposentada'
  /** caminho absoluto do arquivo usado (fontes de produção ou cópia do laboratório) */
  caminho: string
  arquivo: string
  sha256: string
  derivadoDe: { id: string; sha256: string }
  diff: { caminho: string; sha256: string } | null
}

interface EntradaProveniencia {
  situacao: 'vigente' | 'aposentada'
  sha256: string
  origem: string
  arquivo?: string
  derivadoDe?: { id: string; sha256: string }
  commit?: string
  caminhoNoCommit?: string
  laboratorio?: { arquivo: string; diff?: { arquivo: string; sha256: string } } | null
}

const RAIZ_REPO = path.resolve(__dirname, '../../../..')

export function lerManifestoDerivado(versao: string): ManifestoDerivado {
  if (!/^[a-z0-9.-]+$/i.test(versao)) throw new Error(`Versão inválida: ${versao}`)
  const id = versao.replace(/-v(\d)/, '.v$1')
  const prov = JSON.parse(fs.readFileSync(path.join(DIR_FONTES, 'PROVENIENCIA.json'), 'utf8')) as { prompts: Record<string, EntradaProveniencia> }
  const e = prov.prompts[id]
  if (!e?.derivadoDe) throw new Error(`Versão derivada inexistente: ${versao} (esperado ${id} com derivadoDe em PROVENIENCIA.json).`)
  const operacao = (Object.keys(ARQUIVO_TEMPLATE) as OperacaoR3[]).find((op) => id.startsWith(op))
  if (!operacao) throw new Error(`${versao}: operação desconhecida.`)
  let caminho: string
  let diff: ManifestoDerivado['diff'] = null
  if (e.situacao === 'vigente' && e.arquivo) caminho = path.join(DIR_FONTES, e.arquivo)
  else if (e.laboratorio) {
    caminho = path.join(RAIZ_REPO, e.laboratorio.arquivo)
    if (e.laboratorio.diff) diff = { caminho: path.join(RAIZ_REPO, e.laboratorio.diff.arquivo), sha256: e.laboratorio.diff.sha256 }
  } else throw new Error(`${id} foi aposentada e não tem cópia no laboratório: consulte o Git (${e.commit?.slice(0, 12)} · ${e.caminhoNoCommit}).`)
  return { versao, operacao, origem: e.origem, situacao: e.situacao, caminho, arquivo: path.relative(RAIZ_REPO, caminho), sha256: e.sha256, derivadoDe: e.derivadoDe, diff }
}

export function carregarTemplateR3(op: OperacaoR3, versao?: string): TemplateR3 {
  let arquivo = ARQUIVO_TEMPLATE[op]
  let texto: string
  let sha256: string
  if (versao) {
    const m = lerManifestoDerivado(versao)
    if (m.operacao !== op) throw new Error(`A versão ${versao} é da operação ${m.operacao}, não de ${op}.`)
    const hash = (f: string): string => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
    // a base só é conferida quando está disponível (fontes vigentes ou o pacote R3); bases aposentadas ficam no Git
    const baseFontes = path.join(DIR_FONTES, 'prompts', `${m.derivadoDe.id}.md`)
    const shaBase = fs.existsSync(baseFontes) ? hash(baseFontes) : m.derivadoDe.id === ARQUIVO_TEMPLATE[op].replace(/^prompts\/|\.md$/g, '') ? lerDoPacote(ARQUIVO_TEMPLATE[op]).sha256 : null
    if (shaBase !== null && shaBase !== m.derivadoDe.sha256) throw new Error(`${versao}: a base ${m.derivadoDe.id} não bate com a hash registrada.`)
    const b = fs.readFileSync(m.caminho)
    sha256 = crypto.createHash('sha256').update(b).digest('hex')
    if (sha256 !== m.sha256) throw new Error(`${m.arquivo} foi alterado (SHA-256 ${sha256.slice(0, 12)}…, proveniência ${m.sha256.slice(0, 12)}…).`)
    if (m.diff && (!fs.existsSync(m.diff.caminho) || hash(m.diff.caminho) !== m.diff.sha256)) throw new Error(`${versao}: diff ausente ou alterado.`)
    texto = b.toString('utf8')
    arquivo = m.arquivo
  } else ({ texto, sha256 } = lerDoPacote(arquivo))
  const { meta, variaveis, corpo } = lerFrontmatterV1(texto)
  const erros = validarTemplateV1(meta, variaveis, corpo)
  if (erros.length) throw new Error(`${arquivo}:\n- ${erros.join('\n- ')}`)
  if (meta.output !== 'json') throw new Error(`${arquivo}: output ${meta.output}; a R3 usa contrato JSON.`)
  return { op, arquivo, sha256, meta, variaveis: Object.keys(variaveis), blocos: blocosDelimitados(corpo).map((b) => b.nome), corpo }
}

/** Trechos que denunciam material do avaliador, identidade de motor ou rótulo de condição. */
export function vazamentos(texto: string, opts: { ancoras?: string[]; marcadores?: string[] } = {}): string[] {
  const out: string[] = []
  const motores = texto.match(MASCARA)
  if (motores) out.push(`identidade de motor: ${[...new Set(motores.map((m) => m.toLowerCase()))].join(', ')}`)
  for (const a of opts.ancoras ?? []) if (a.length >= 30 && texto.includes(a)) out.push(`âncora de avaliação: "${a.slice(0, 60)}…"`)
  for (const m of opts.marcadores ?? []) if (texto.includes(m)) out.push(`marcador do laboratório: ${m}`)
  return out
}

/** Linhas de âncora/rubrica do RUBRICAS-R3.md (para provar que não entram nos prompts). */
export function linhasDeAncora(): string[] {
  const { texto } = lerDoPacote('RUBRICAS-R3.md')
  return texto
    .split('\n')
    .map((l) => l.replace(/^\s*(?:[-*]|\d+\.)\s+/, '').trim())
    .filter((l) => l.length >= 40 && !l.startsWith('|') && !l.startsWith('#'))
    .map((l) => l.slice(0, 80))
}

/** Marcadores do laboratório que nunca podem chegar ao revisor junto do currículo. */
export const MARCADORES_LAB = ['rickos-estudos-lab', 'mutante-', 'severidadeEsperada', 'condicaoAceite', 'idsAfetados', 'controle não mutado']

export interface PromptR3 {
  op: OperacaoR3
  cenario: string
  prompt: string
  template: { arquivo: string; sha256: string; id: string; version: string }
  fixture: { arquivo: string; sha256: string }
  schema: { arquivo: string; sha256: string; schema: Record<string, unknown> }
  variaveis: Record<string, string>
  escapes: number
  observacoes: string[]
}

export function montarPromptR3(op: OperacaoR3, cenario: string, extras: { curriculoProposto?: string; versao?: string } = {}): PromptR3 {
  const t = carregarTemplateR3(op, extras.versao)
  const f = carregarFixture(cenario)
  const k = carregarSchema(op)
  const esperadas = t.variaveis.filter((v) => v !== 'curriculo_proposto')
  const faltam = esperadas.filter((v) => !(v in f.variaveis))
  const sobram = Object.keys(f.variaveis).filter((v) => !esperadas.includes(v))
  if (faltam.length || sobram.length) throw new Error(`Fixture ${cenario} × ${t.arquivo}: faltam ${faltam.join(', ') || '—'}; sobram ${sobram.join(', ') || '—'}`)
  const variaveis: Record<string, string> = Object.fromEntries(esperadas.map((v) => [v, serializarVariavel(f.variaveis[v])]))
  const observacoes: string[] = []
  if (op === 'curriculum-reviewer') {
    const cp = extras.curriculoProposto
    if (!cp?.trim()) throw new Error('O revisor exige o currículo a auditar (curriculo_proposto).')
    let j: unknown
    try {
      j = JSON.parse(cp)
    } catch (e) {
      throw new Error(`curriculo_proposto não é JSON: ${(e as Error).message}`)
    }
    const estrutura = validarEstrutura(j, carregarSchema('curriculum-architect').schema)
    if (estrutura.length) throw new Error(`curriculo_proposto fora do contrato do arquiteto (campos extras podem vazar rótulos): ${estrutura.slice(0, 5).join('; ')}`)
    const v = vazamentos(cp, { marcadores: MARCADORES_LAB })
    if (v.length) throw new Error(`curriculo_proposto contém ${v.join('; ')}. A entrada do revisor não leva autor, nota, rótulo de condição nem métricas.`)
    variaveis.curriculo_proposto = cp
  } else if (extras.curriculoProposto) throw new Error('O arquiteto não recebe currículo.')
  const naoNulas = Object.entries(variaveis).filter(([, x]) => !x.trim())
  if (naoNulas.length) throw new Error(`Variáveis vazias: ${naoNulas.map(([x]) => x).join(', ')}`)
  const vaz = vazamentos(Object.entries(variaveis).filter(([k]) => k !== 'curriculo_proposto').map(([, x]) => x).join('\n'), { ancoras: linhasDeAncora(), marcadores: ['rickos-estudos-lab', 'curriculoReferencia', 'roteiro antigo'] })
  if (vaz.length) throw new Error(`Fixture ${cenario} contém material proibido: ${vaz.join('; ')}`)
  let escapes = 0
  const prompt =
    t.corpo
      .replace(/\{\{(\w+)\}\}/g, (_, nome: string) => {
        const r = escaparDados(variaveis[nome], t.blocos)
        escapes += r.trocas
        return r.texto
      })
      .trim() + '\n'
  observacoes.push('Contrato JSON entregue ao motor pelo mecanismo de output schema (codex --output-schema), com as descrições dos campos; o texto do schema não é acrescentado ao prompt (o template externo não muda).')
  if (typeof f.variaveis.pedido_original === 'string') observacoes.push('pedido_original: o fixture traz o texto literal, sem campo de proveniência; vai como veio (a natureza do fixture está no próprio arquivo e não é enviada).')
  return {
    op,
    cenario,
    prompt,
    template: { arquivo: t.arquivo, sha256: t.sha256, id: t.meta.id, version: t.meta.version },
    fixture: { arquivo: f.arquivo, sha256: f.sha256 },
    schema: { arquivo: k.arquivo, sha256: k.sha256, schema: k.schema as Record<string, unknown> },
    variaveis,
    escapes,
    observacoes
  }
}
