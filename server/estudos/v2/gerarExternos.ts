import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { blocosDelimitados, lerFrontmatterV1, validarTemplateV1 } from './templateV1'

/**
 * Gera shared/prompts/estudos/v2/externos.gerado.ts com os prompts e contratos EXTERNOS usados pelo
 * Learning Engine v2, copiados BYTE A BYTE das fontes congeladas em shared/prompts/estudos/v2/fontes/
 * (conferidas contra o SHA256SUMS da pasta; proveniência em PROVENIENCIA.json). O texto vai como string TS porque o catálogo de IA
 * também roda no front (Configurações → IA), onde não há leitura de arquivo.
 *
 * Rodar: npx tsx server/estudos/v2/gerarExternos.ts   (o teste de v2 confere que o gerado bate
 * com as fontes; nunca edite o arquivo gerado à mão).
 */
const RAIZ = path.resolve(__dirname, '../../..')
const FONTES = 'shared/prompts/estudos/v2/fontes'

export const FONTES_PROMPTS: Record<string, string> = {
  'curriculum-architect.v1.1': `${FONTES}/prompts/curriculum-architect.v1.1.md`,
  'curriculum-architect.v1.2': `${FONTES}/prompts/curriculum-architect.v1.2.md`,
  'curriculum-architect.v1.3': `${FONTES}/prompts/curriculum-architect.v1.3.md`,
  'curriculum-reviewer.v1': `${FONTES}/prompts/curriculum-reviewer.v1.md`,
  'curriculum-reviewer.v1.1': `${FONTES}/prompts/curriculum-reviewer.v1.1.md`,
  'curriculum-revision.v1': `${FONTES}/prompts/curriculum-revision.v1.md`,
  'diagnostic-designer.v1': `${FONTES}/prompts/diagnostic-designer.v1.md`,
  'workshop-designer.v1': `${FONTES}/prompts/workshop-designer.v1.md`,
  'learning-assessor.v1': `${FONTES}/prompts/learning-assessor.v1.md`,
  'aula-completa.v1-json': `${FONTES}/prompts/aula-completa.v1-json.md`,
  'aula-completa.v1.1-json': `${FONTES}/prompts/aula-completa.v1.1-json.md`,
  // Markdown puro (sem envelope): só para a autoria externa (copiar prompt e gerar fora do rickOS)
  'aula-completa.v1': `${FONTES}/prompts/aula-completa.v1.md`,
  'aula-completa.v1.1': `${FONTES}/prompts/aula-completa.v1.1.md`,
  'material-pratica.v1': `${FONTES}/prompts/material-pratica.v1.md`,
  'technical-reviewer.v1': `${FONTES}/prompts/technical-reviewer.v1.md`,
  'interactive-tutor.v1': `${FONTES}/prompts/interactive-tutor.v1.md`,
  'initial-calibration.v1': `${FONTES}/prompts/initial-calibration.v1.md`,
  // planejamento por fases (aprovados com ajustes em 2026-11-29; propostas preservadas ao lado)
  'curriculum-planner.v1': `${FONTES}/prompts/curriculum-planner.v1.md`,
  'phase-designer.v1': `${FONTES}/prompts/phase-designer.v1.md`
}

export const FONTES_SCHEMAS: Record<string, string> = {
  'curriculum-architect.v1': `${FONTES}/contratos/curriculum-architect.v1.schema.json`,
  'curriculum-reviewer.v1': `${FONTES}/contratos/curriculum-reviewer.v1.schema.json`,
  'curriculum-revision.v1': `${FONTES}/contratos/curriculum-revision.v1.schema.json`,
  'unit-execution.v1': `${FONTES}/contratos/unit-execution.v1.schema.json`,
  'learning-assessor.v1': `${FONTES}/contratos/learning-assessor.v1.schema.json`,
  'json-markdown': `${FONTES}/contratos/json-markdown.schema.json`,
  'technical-reviewer.v1': `${FONTES}/contratos/technical-reviewer.v1.schema.json`,
  'interactive-tutor.v1': `${FONTES}/contratos/interactive-tutor.v1.schema.json`,
  'initial-calibration.v1': `${FONTES}/contratos/initial-calibration.v1.schema.json`,
  'curriculum-planner.v1': `${FONTES}/contratos/curriculum-planner.v1.schema.json`,
  'phase-designer.v1': `${FONTES}/contratos/phase-designer.v1.schema.json`
}

const sha = (b: Buffer | string): string => crypto.createHash('sha256').update(b).digest('hex')

export function gerarExternos(): string {
  const prompts: Record<string, unknown> = {}
  for (const [id, arq] of Object.entries(FONTES_PROMPTS)) {
    const bytes = fs.readFileSync(path.join(RAIZ, arq))
    const texto = bytes.toString('utf8')
    const { meta, variaveis, corpo } = lerFrontmatterV1(texto)
    const erros = validarTemplateV1(meta, variaveis, corpo)
    if (erros.length) throw new Error(`${arq}: ${erros.join('; ')}`)
    prompts[id] = { fonte: arq, sha256: sha(bytes), meta, variaveis, blocos: blocosDelimitados(corpo).map((b) => b.nome), texto }
  }
  const schemas: Record<string, unknown> = {}
  for (const [id, arq] of Object.entries(FONTES_SCHEMAS)) {
    const bytes = fs.readFileSync(path.join(RAIZ, arq))
    schemas[id] = { fonte: arq, sha256: sha(bytes), texto: bytes.toString('utf8') }
  }
  return `/* eslint-disable */
// ARQUIVO GERADO por server/estudos/v2/gerarExternos.ts — NÃO EDITE À MÃO.
// Prompts e contratos externos do Learning Engine v2, byte a byte das fontes congeladas em
// shared/prompts/estudos/v2/fontes/ (cada \`texto\` é o arquivo integral; \`sha256\` é a hash dos bytes da fonte).

export interface PromptExterno {
  fonte: string
  sha256: string
  meta: Record<string, string>
  variaveis: Record<string, string>
  blocos: string[]
  texto: string
}

export interface ContratoExterno {
  fonte: string
  sha256: string
  texto: string
}

export const PROMPTS_EXTERNOS: Record<${Object.keys(prompts).map((k) => JSON.stringify(k)).join(' | ')}, PromptExterno> = ${JSON.stringify(prompts, null, 2)}

export const CONTRATOS_EXTERNOS: Record<${Object.keys(schemas).map((k) => JSON.stringify(k)).join(' | ')}, ContratoExterno> = ${JSON.stringify(schemas, null, 2)}
`
}

if (require.main === module) {
  const destino = path.join(RAIZ, 'shared/prompts/estudos/v2/externos.gerado.ts')
  fs.writeFileSync(destino, gerarExternos())
  console.log(path.relative(process.cwd(), destino))
}
