import crypto from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'

/**
 * Teste pedagógico FOCAL do motor ChatGPT (Sign in with ChatGPT, Fase 3): UMA geração do Lesson
 * Author V1.1 (`estudos.v2.aulaV11`) com a MESMA fixture e o MESMO prompt efetivo das Amostras 1–3
 * (o sha256 é conferido antes de chamar), inferência direta na Responses API com o plano ChatGPT
 * (sem Codex CLI/SDK), envelope JSON por `text.format` strict (aceito pela rota desde a Amostra 4).
 * Registra o usage ORIGINAL, o objeto final sem conteúdo, o corpo enviado (prompt por hash) e os
 * tipos de evento do stream. Nenhuma Memória Pessoal; nada gravado no banco (sem `usage`).
 *
 *   RICKOS_DATA_DIR=<pasta da instância isolada> npx tsx server/estudos/v2/testeChatgpt.ts <modelo>:<effort>:<rotulo>[:<verbosity>] [...]
 * Vários braços rodam em paralelo NO MESMO processo (um único dono da sessão: refresh serializado).
 * Pula, sem chamar, braço cujo modelo/effort não esteja no catálogo real da conta.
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
  // braços "modelo:effort:rotulo", ex.: gpt-6.2-sol:high:amostra-5 gpt-6.2-astra:high:amostra-6
  const bracosPedidos = process.argv.slice(2).map((a) => {
    const [modelo, effort, rotulo, verbosity] = a.split(':')
    if (!modelo || !effort || !rotulo) throw new Error('Uso: testeChatgpt.ts <modelo>:<effort>:<rotulo>[:<verbosity>] [...]')
    if (verbosity && !['low', 'medium', 'high'].includes(verbosity)) throw new Error(`verbosity inválido: ${verbosity}`)
    return { modelo, effort, rotulo, verbosity: (verbosity || undefined) as 'low' | 'medium' | 'high' | undefined }
  })
  if (!bracosPedidos.length) throw new Error('Uso: testeChatgpt.ts <modelo>:<effort>:<rotulo> [...]')
  const { montarChamada, executarChamada } = await import('../../ia/gateway')
  const { contratoExterno, canonico } = await import('../../../shared/prompts/estudos/v2/base')
  const { validarSaidaAula } = await import('./validadores')
  const { parseJson } = await import('../tutor')
  const { gravar, DIR_BENCHMARK } = await import('../lab/registro')
  const { estado, listarModelos } = await import('../../ia/chatgpt/conta')

  const st = estado()
  if (!st.conectado || !st.planoAutorizado) throw new Error('ChatGPT não conectado com o uso do plano autorizado.')
  const fixture = JSON.parse(fs.readFileSync(path.join(RAIZ, 'server/estudos/lab/r3/pacote-masterclass-vnext/referencia/fixture-aula.json'), 'utf8')) as Record<string, unknown>
  const montada = await montarChamada('estudos.v2.aulaV11', fixture as never)
  if (sha(montada.prompt) !== SHA_PROMPT_DO_TESTE) throw new Error(`O prompt efetivo mudou (${sha(montada.prompt)}); não é a mesma entrada das Amostras 1–4.`)
  const schema = contratoExterno('json-markdown')
  const catalogo = await listarModelos()

  const saida = path.join(DIR_BENCHMARK, 'masterclass-vnext', `chatgpt-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}`)
  const resultados = await Promise.all(
    bracosPedidos.map(async (b) => {
      const m = catalogo.find((x) => x.slug === b.modelo)
      if (!m) return { ...b, pulado: 'modelo ausente do catálogo da conta (nenhuma chamada feita)' }
      if (m.esforcos && !m.esforcos.includes(b.effort)) return { ...b, pulado: `effort fora do catálogo da conta (${m.esforcos.join(', ')}); nenhuma chamada feita` }
      const meta: Record<string, unknown> = {}
      const t0 = Date.now()
      let bruta: string | null = null
      try {
        bruta = await executarChamada('estudos.v2.aulaV11', fixture as never, {
          motor: 'chatgpt',
          modelo: b.modelo,
          effort: b.effort,
          timeoutMs: 40 * 60_000,
          schemaSaida: schema,
          ...(b.verbosity ? { verbosity: b.verbosity } : {}),
          onMeta: (x) => Object.assign(meta, x)
        })
      } catch (e) {
        const ec = e as { codigo?: string; param?: string; status?: number; requestId?: string }
        meta.erro = { mensagem: e instanceof Error ? e.message : String(e), codigo: ec.codigo ?? null, param: ec.param ?? null, status: ec.status ?? null, requestId: ec.requestId ?? null }
      }
      const duracaoMs = Date.now() - t0
      let markdown: string | null = null
      let validacao: unknown = null
      if (bruta) {
        try {
          const v = validarSaidaAula(parseJson(bruta))
          validacao = { ok: v.ok, erros: v.erros, avisos: v.avisos }
          markdown = v.markdown
        } catch {
          validacao = { ok: false, erros: ['resposta fora do envelope JSON'], avisos: [] }
        }
      }
      if (markdown) gravar(saida, `${b.rotulo}.md`, markdown)
      else if (bruta) gravar(saida, `${b.rotulo}-bruta.txt`, bruta)
      return {
        ...b,
        catalogo: { esforcos: m.esforcos, esforcoPadrao: m.esforcoPadrao },
        duracaoMs,
        respostaSha256: bruta ? sha(bruta) : null,
        validacao,
        caracteresAula: markdown?.length ?? null,
        recursos: markdown ? { mermaid: (markdown.match(/^```mermaid/gm) ?? []).length, studyBlocks: (markdown.match(/^```study-block/gm) ?? []).length, blocosCodigoComLinguagem: (markdown.match(/^```(?!mermaid|study-block)[A-Za-z]\S*/gm) ?? []).length, callouts: (markdown.match(/^>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|EXAMPLE)\]/gim) ?? []).length, tabelas: (markdown.match(/^\|.*\|\s*\n\|\s*:?-{2,}/gm) ?? []).length, titulos: (markdown.match(/^#{1,6}\s/gm) ?? []).length } : null,
        ...meta
      }
    })
  )
  const resumo = {
    formato: 'rickos-masterclass-vnext/teste-chatgpt/2',
    quando: new Date().toISOString(),
    chamada: 'estudos.v2.aulaV11',
    motor: 'chatgpt (Responses API direta, Sign in with ChatGPT)',
    prompt: { sha256: sha(montada.prompt), igualAoTeste: true, caracteres: montada.prompt.length, sistema: montada.sistema },
    contrato: { id: 'json-markdown', sha256: sha(JSON.stringify(canonico(schema))) },
    paralelo: true,
    bracos: resultados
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
