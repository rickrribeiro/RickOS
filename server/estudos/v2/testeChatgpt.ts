import crypto from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'

/**
 * Teste pedagógico FOCAL do motor ChatGPT (Sign in with ChatGPT, Fase 3): UMA geração do Lesson
 * Author V1.1 (`estudos.v2.aulaV11`) com a MESMA fixture e o MESMO prompt efetivo das Amostras 1–3
 * (o sha256 é conferido antes de chamar), inferência direta na Responses API com o plano ChatGPT
 * (sem Codex CLI/SDK), envelope JSON por `text.format` strict. Se a rota recusar `text.format`
 * ANTES de gerar (400 unsupported_capability), repete uma vez sem o schema imposto (o prompt continua
 * pedindo o JSON) e registra. Nenhuma Memória Pessoal; nada gravado no banco (sem `usage`).
 *
 *   RICKOS_DATA_DIR=<pasta da instância isolada> npx tsx server/estudos/v2/testeChatgpt.ts <modelo> <effort>
 */
const padrao = [path.join(os.homedir(), 'Library', 'Application Support', 'time-tracker'), path.join(os.homedir(), '.config', 'time-tracker')]
const dir = process.env.RICKOS_DATA_DIR
if (!dir || padrao.some((p) => path.resolve(dir) === path.resolve(p))) {
  console.error('Defina RICKOS_DATA_DIR para a pasta descartável da instância isolada (nunca o banco real).')
  process.exit(1)
}
const RAIZ = path.resolve(__dirname, '../../..')
const SHA_PROMPT_DO_TESTE = 'f7e413d2b5c81578cb02ec43c5e5251f44a9c14918b81d980ba6701427113a1f'
const sha = (s: string): string => crypto.createHash('sha256').update(s).digest('hex')

async function main(): Promise<void> {
  const [modelo, effort] = process.argv.slice(2)
  if (!modelo || !effort) throw new Error('Uso: testeChatgpt.ts <modelo> <effort>')
  const { montarChamada, executarChamada } = await import('../../ia/gateway')
  const { contratoExterno, canonico } = await import('../../../shared/prompts/estudos/v2/base')
  const { validarSaidaAula } = await import('./validadores')
  const { parseJson } = await import('../tutor')
  const { gravar, DIR_BENCHMARK } = await import('../lab/registro')
  const { estado } = await import('../../ia/chatgpt/conta')

  const st = estado()
  if (!st.conectado || !st.planoAutorizado) throw new Error('ChatGPT não conectado com o uso do plano autorizado.')
  const fixture = JSON.parse(fs.readFileSync(path.join(RAIZ, 'server/estudos/lab/r3/pacote-masterclass-vnext/referencia/fixture-aula.json'), 'utf8')) as Record<string, unknown>
  const montada = await montarChamada('estudos.v2.aulaV11', fixture as never)
  if (sha(montada.prompt) !== SHA_PROMPT_DO_TESTE) throw new Error(`O prompt efetivo mudou (${sha(montada.prompt)}); não é a mesma entrada das Amostras 1–3.`)
  const schema = contratoExterno('json-markdown')

  const tentar = async (comSchema: boolean): Promise<Record<string, unknown>> => {
    const meta: Record<string, unknown> = { comSchema }
    const t0 = Date.now()
    try {
      const bruta = await executarChamada('estudos.v2.aulaV11', fixture as never, {
        motor: 'chatgpt',
        modelo,
        effort,
        timeoutMs: 40 * 60_000,
        ...(comSchema ? { schemaSaida: schema } : {}),
        onTokens: (u) => (meta.tokens = u),
        onMeta: (m) => Object.assign(meta, m)
      })
      meta.duracaoMs = Date.now() - t0
      meta.respostaSha256 = sha(bruta)
      meta.bruta = bruta
    } catch (e) {
      meta.duracaoMs = Date.now() - t0
      const ec = e as { codigo?: string; param?: string; status?: number; requestId?: string }
      meta.erro = { mensagem: e instanceof Error ? e.message : String(e), codigo: ec.codigo ?? null, param: ec.param ?? null, status: ec.status ?? null, requestId: ec.requestId ?? null }
    }
    return meta
  }

  const tentativas = [await tentar(true)]
  const e0 = tentativas[0].erro as { codigo?: string; param?: string } | undefined
  if (e0?.codigo === 'subscription_sharing_unsupported_capability' && /^text/.test(e0.param ?? '')) tentativas.push(await tentar(false))
  const final = tentativas[tentativas.length - 1]
  let markdown: string | null = null
  let validacao: unknown = null
  if (typeof final.bruta === 'string') {
    try {
      const v = validarSaidaAula(parseJson(final.bruta))
      validacao = { ok: v.ok, erros: v.erros, avisos: v.avisos }
      markdown = v.markdown
    } catch {
      validacao = { ok: false, erros: ['resposta fora do envelope JSON'], avisos: [] }
    }
  }
  const saida = path.join(DIR_BENCHMARK, 'masterclass-vnext', `chatgpt-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}`)
  if (markdown) gravar(saida, 'amostra-4.md', markdown)
  else if (typeof final.bruta === 'string') gravar(saida, 'amostra-4-bruta.txt', final.bruta)
  const resumo = {
    formato: 'rickos-masterclass-vnext/teste-chatgpt/1',
    quando: new Date().toISOString(),
    chamada: 'estudos.v2.aulaV11',
    motor: 'chatgpt (Responses API direta, Sign in with ChatGPT)',
    prompt: { sha256: sha(montada.prompt), igualAoTeste: true, caracteres: montada.prompt.length, sistema: montada.sistema },
    contrato: { id: 'json-markdown', sha256: sha(JSON.stringify(canonico(schema))) },
    modeloSolicitado: modelo,
    effort,
    tentativas: tentativas.map(({ bruta, ...x }) => ({ ...x, caracteres: typeof bruta === 'string' ? bruta.length : null })),
    validacao,
    caracteresAula: markdown?.length ?? null,
    recursos: markdown ? { mermaid: (markdown.match(/^```mermaid/gm) ?? []).length, studyBlocks: (markdown.match(/^```study-block/gm) ?? []).length, blocosCodigoComLinguagem: (markdown.match(/^```(?!mermaid|study-block)[A-Za-z]\S*/gm) ?? []).length, callouts: (markdown.match(/^>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|EXAMPLE)\]/gim) ?? []).length } : null,
    diferencasDoCodex: [
      'Sem Codex: sem instruções-base neutras (model_instructions_file); a mensagem vai como input do usuário, sem instructions.',
      'Envelope por text.format json_schema strict (o Codex usava --output-schema).',
      'store=false e stream=true obrigatórios na rota; sem max_output_tokens.'
    ]
  }
  gravar(saida, 'condicoes.json', resumo)
  console.log(JSON.stringify({ saida: path.relative(RAIZ, saida), ...resumo }, null, 2))
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  }
)
