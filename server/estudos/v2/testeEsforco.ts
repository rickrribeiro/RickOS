import crypto from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'

/**
 * Teste FOCAL de reasoning effort (masterclass vNext, Fase 4). Não é bateria de benchmark: duas
 * gerações, uma por braço, com o Lesson Author V1.1 candidato (`estudos.v2.aulaV11`), a fixture
 * introdutória do pacote, modelo astra e o ambiente custom do v2 (instruções neutras, sem
 * ferramentas, MCP, skills nem busca). Só o effort muda: medium × high. Antes de chamar, confere no
 * catálogo local do Codex que o modelo aceita os dois esforços (não simula configuração ausente).
 *
 * Saídas (fora do git, pelo gravar() do laboratório, com redação): docs/studies/benchmark/
 * masterclass-vnext/esforco-<data>/ → as duas aulas com rótulos NEUTROS (Amostra 1/2, ordem
 * sorteada), condições, métricas e o mapa (separado, para ler às cegas). Nada entra no banco.
 * Recusa o diretório de dados padrão do app (as configurações sobrescritas do usuário não valem aqui).
 *
 *   RICKOS_DATA_DIR=<pasta descartável> npx tsx server/estudos/v2/testeEsforco.ts
 */
const padrao = [path.join(os.homedir(), 'Library', 'Application Support', 'time-tracker'), path.join(os.homedir(), '.config', 'time-tracker')]
const dir = process.env.RICKOS_DATA_DIR
if (!dir || padrao.some((p) => path.resolve(dir) === path.resolve(p))) {
  console.error('Defina RICKOS_DATA_DIR para uma pasta descartável (nunca o banco real).')
  process.exit(1)
}

const RAIZ = path.resolve(__dirname, '../../..')
const MODELO = 'gpt-6.2-astra'
const ESFORCOS = ['medium', 'high'] as const
const sha = (s: string): string => crypto.createHash('sha256').update(s).digest('hex')

async function main(): Promise<void> {
  const { montarChamada, executarChamada } = await import('../../ia/gateway')
  const { diagnosticoCodex } = await import('../../ia/motores/codex')
  const { argsAmbienteV2, AMBIENTE_V2, promptInputCodex } = await import('./ambiente')
  const { hashDeEntrada } = await import('./executor')
  const { canonico, contratoExterno, promptExterno } = await import('../../../shared/prompts/estudos/v2/base')
  const { validarSaidaAula } = await import('./validadores')
  const { parseJson } = await import('../tutor')
  const { gravar, DIR_BENCHMARK } = await import('../lab/registro')
  const { getSetting } = await import('../../database/queries')

  const diag = await diagnosticoCodex([MODELO])
  const m = diag.modelos[0]
  const faltam = ESFORCOS.filter((e) => !m?.efforts.includes(e))
  if (!diag.instalado || !m?.disponivel || faltam.length) throw new Error(`Configuração indisponível no Codex local: ${MODELO} ${faltam.join(', ') || '(modelo ausente)'} — nada foi simulado.`)

  const fixture = JSON.parse(fs.readFileSync(path.join(RAIZ, 'server/estudos/lab/r3/pacote-masterclass-vnext/referencia/fixture-aula.json'), 'utf8')) as Record<string, unknown>
  const montada = await montarChamada('estudos.v2.aulaV11', fixture as never)
  const schema = contratoExterno('json-markdown')
  const amb = await argsAmbienteV2(((await getSetting('codex_command')) || 'codex').trim())
  const bin = ((await getSetting('codex_command')) || 'codex').trim()

  // a entrada visível ao modelo tem que ser a mesma nos dois braços (só métricas: o conteúdo injetado pelo motor nunca é gravado)
  const visivel = async (effort: string): Promise<{ itens: number; caracteres: number; sha256: string; skills: boolean; mcpServidores: boolean; busca: boolean } | null> => {
    const itens = await promptInputCodex(bin, { modelo: MODELO, effort, configArgs: amb.args, cwd: amb.cwd, prompt: montada.prompt })
    if (!itens) return null
    // ids e create_time mudam a cada render: fora do hash (o effort é parâmetro da requisição, não texto visível)
    const estavel = (v: unknown): unknown => (Array.isArray(v) ? v.map(estavel) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'id' && k !== 'create_time').map(([k, x]) => [k, estavel(x)])) : v)
    const txt = JSON.stringify(itens)
    return { itens: itens.length, caracteres: txt.length, sha256: sha(JSON.stringify(canonico(estavel(itens)))), skills: txt.includes('<skills_instructions>'), mcpServidores: !amb.args.includes('mcp_servers={}'), busca: /"web_search"/.test(txt) }
  }

  const ordem = Math.random() < 0.5 ? [...ESFORCOS] : [...ESFORCOS].reverse()
  const rotulo = (e: string): string => `amostra-${ordem.indexOf(e as (typeof ESFORCOS)[number]) + 1}`
  const saida = path.join(DIR_BENCHMARK, 'masterclass-vnext', `esforco-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}`)

  const bracos = await Promise.all(
    ESFORCOS.map(async (effort) => {
      const entradaVisivel = await visivel(effort)
      const inputHash = hashDeEntrada({ chamada: 'estudos.v2.aulaV11', sistema: montada.sistema, prompt: montada.prompt, motor: montada.motor, modelo: MODELO, effort, schema, ambiente: AMBIENTE_V2 })
      let tokens: { input: number; output: number; cached: number; reasoning: number } | null = null
      const t0 = Date.now()
      let bruta = ''
      let erro: string | null = null
      try {
        bruta = await executarChamada('estudos.v2.aulaV11', fixture as never, {
          ferramentas: 'nenhuma',
          cwd: amb.cwd,
          codexArgs: amb.args,
          timeoutMs: 45 * 60_000,
          schemaSaida: schema,
          modelo: MODELO,
          effort,
          usage: { source: 'estudos.v2.testeEsforco' },
          onTokens: (u) => (tokens = u)
        })
      } catch (e) {
        erro = e instanceof Error ? e.message : String(e)
      }
      const duracaoMs = Date.now() - t0
      let markdown: string | null = null
      let validacao: { ok: boolean; erros: string[]; avisos: string[] } | null = null
      if (!erro) {
        try {
          const v = validarSaidaAula(parseJson(bruta))
          validacao = { ok: v.ok, erros: v.erros, avisos: v.avisos }
          markdown = v.markdown
        } catch {
          validacao = { ok: false, erros: ['resposta fora do contrato JSON'], avisos: [] }
        }
      }
      return { effort, rotulo: rotulo(effort), inputHash, entradaVisivel, tokens, duracaoMs, erro, validacao, markdown, respostaSha256: bruta ? sha(bruta) : null }
    })
  )

  for (const b of bracos) if (b.markdown) gravar(saida, `${b.rotulo}.md`, b.markdown)
  const condicoes = {
    formato: 'rickos-masterclass-vnext/teste-esforco/1',
    quando: new Date().toISOString(),
    chamada: 'estudos.v2.aulaV11',
    prompt: { id: 'aula-completa.v1.1-json', sha256Fonte: promptExterno('aula-completa.v1.1-json').sha256, sha256Montado: sha(montada.prompt), caracteres: montada.prompt.length, sistema: montada.sistema },
    contrato: { id: 'json-markdown', sha256: sha(JSON.stringify(canonico(schema))) },
    fixture: { arquivo: 'server/estudos/lab/r3/pacote-masterclass-vnext/referencia/fixture-aula.json', sha256: sha(fs.readFileSync(path.join(RAIZ, 'server/estudos/lab/r3/pacote-masterclass-vnext/referencia/fixture-aula.json'), 'utf8')) },
    motor: montada.motor,
    modelo: MODELO,
    codex: { versao: diag.versao, esforcosNoCatalogo: m.efforts, logado: diag.logado },
    ambiente: AMBIENTE_V2,
    paralelo: true,
    limitacoes: [
      'Uma amostra por condição: não prova superioridade de esforço nem de modelo.',
      'O stream JSON do Codex não informa o modelo efetivamente usado pelo provedor: registra-se o pedido (-m) e o catálogo local.',
      'O Codex pode reportar reasoning_output_tokens = 0; nesse caso não há como confirmar pelo uso que o effort mudou o raciocínio.',
      'A aula de referência do ChatGPT é referência de experiência, não controle pareado (contexto e harness distintos).'
    ]
  }
  const metricas = bracos.map((b) => ({ rotulo: b.rotulo, effort: b.effort, inputHash: b.inputHash, duracaoMs: b.duracaoMs, tokens: b.tokens, erro: b.erro, validacao: b.validacao, respostaSha256: b.respostaSha256, entradaVisivel: b.entradaVisivel, caracteres: b.markdown?.length ?? null, mermaid: (b.markdown?.match(/^```mermaid/gm) ?? []).length, studyBlocks: (b.markdown?.match(/^```study-block/gm) ?? []).length, blocosCodigoComLinguagem: (b.markdown?.match(/^```(?!mermaid|study-block)[A-Za-z]\S*/gm) ?? []).length, callouts: (b.markdown?.match(/^>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|EXAMPLE)\]/gim) ?? []).length }))
  gravar(saida, 'condicoes.json', condicoes)
  gravar(saida, 'metricas.json', metricas.map(({ effort: _e, ...x }) => x))
  gravar(saida, 'mapa-cego.json', Object.fromEntries(bracos.map((b) => [b.rotulo, b.effort])))
  console.log(JSON.stringify({ saida: path.relative(RAIZ, saida), metricas: metricas.map(({ entradaVisivel, ...x }) => ({ ...x, entradaVisivel: entradaVisivel ? { itens: entradaVisivel.itens, sha: entradaVisivel.sha256.slice(0, 12), skills: entradaVisivel.skills, mcpServidores: entradaVisivel.mcpServidores, busca: entradaVisivel.busca } : null })) }, null, 2))
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  }
)
