import crypto from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'

/**
 * UMA geração real de aula a partir de uma unidade expandida pelo piloto do Phase Designer.
 *
 * Lesson Author V1.1 sem alteração (`estudos.v2.aulaV11`, prompt externo `aula-completa.v1.1-json`), na
 * configuração padrão já testada dessa chamada: Codex, `PERFIL_AULA_V11` (gpt-6.2-astra · medium),
 * ambiente custom do v2 (instruções neutras, sem ferramentas, MCP, skills nem busca), contrato
 * `json-markdown`. Nenhum exemplo adicional (a masterclass de referência não entra). Banco temporário do
 * laboratório: as configurações sobrescritas do usuário não valem aqui. Recusa uma segunda execução real
 * na mesma pasta.
 *
 *   npx tsx server/estudos/lab/r3/gerarAulaDaFase.ts --piloto <dir do piloto> --unidade U20 --saida <dir> [--seco]
 */
process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-estudos-lab-'))
const sha = (s: string): string => crypto.createHash('sha256').update(s).digest('hex')
const TITULO_CURRICULO_PILOTO = 'Terraform na AWS: planejamento por fases (piloto, fase HCL)'

async function main(): Promise<void> {
  const arg = (n: string): string | undefined => {
    const i = process.argv.indexOf(n)
    return i >= 0 ? process.argv[i + 1] : undefined
  }
  const piloto = path.resolve(arg('--piloto') ?? '')
  const unidade = arg('--unidade') ?? ''
  const saida = path.resolve(arg('--saida') ?? '')
  const seco = process.argv.includes('--seco')
  if (!unidade) throw new Error('--unidade obrigatório')
  if (!seco && fs.existsSync(path.join(saida, 'resposta-bruta.txt'))) throw new Error('Já existe uma geração real nesta pasta: esta etapa tem uma única geração.')
  fs.mkdirSync(saida, { recursive: true })
  const ler = (f: string): never => JSON.parse(fs.readFileSync(path.join(piloto, f), 'utf8')) as never

  const { dadosAulaDaFase } = await import('./aulaDaFase')
  const { validarCurriculo } = await import('../../v2/contrato')
  const { montarChamada, executarChamada } = await import('../../../ia/gateway')
  const { diagnosticoCodex } = await import('../../../ia/motores/codex')
  const { argsAmbienteV2, AMBIENTE_V2, promptInputCodex } = await import('../../v2/ambiente')
  const { hashDeEntrada } = await import('../../v2/executor')
  const { canonico, contratoExterno, promptExterno } = await import('../../../../shared/prompts/estudos/v2/base')
  const { PERFIL_AULA_V11 } = await import('../../../../shared/prompts/estudos/v2/aulaV11')
  const { validarSaidaAula } = await import('../../v2/validadores')
  const { parseJson } = await import('../../tutor')
  const { getSetting } = await import('../../../database/queries')

  const base = ler('entrada/variaveis-base.json')
  const mapa = ler('entrada/mapa-provisorio.json')
  const contrato = ler('entrada/contrato-fase-hcl.json')
  const fase = ler('execucao/fase.json')
  const { dados, curriculo } = dadosAulaDaFase(base, fase, contrato, mapa, unidade, TITULO_CURRICULO_PILOTO)
  const vc = validarCurriculo(curriculo)
  if (!vc.ok) throw new Error(`Currículo de laboratório inválido: ${vc.problemas.filter((p) => p.nivel === 'erro').map((p) => p.mensagem).join('; ')}`)

  const modelo = PERFIL_AULA_V11.modelo.padrao
  const effort = PERFIL_AULA_V11.effort.padrao
  const montada = await montarChamada('estudos.v2.aulaV11', dados as never)
  if (montada.modelo !== modelo || montada.effort !== effort) throw new Error(`Configuração inesperada no banco temporário: ${montada.modelo}/${montada.effort}`)
  const schema = contratoExterno('json-markdown')
  const bin = ((await getSetting('codex_command')) || 'codex').trim()
  const amb = await argsAmbienteV2(bin)
  const diag = await diagnosticoCodex([modelo])
  const m = diag.modelos[0]
  if (!diag.instalado || !m?.disponivel || !m.efforts.includes(effort)) throw new Error(`Configuração indisponível no Codex local: ${modelo}/${effort}; nada foi simulado.`)

  const grava = (n: string, c: unknown): void => fs.writeFileSync(path.join(saida, n), typeof c === 'string' ? c : JSON.stringify(c, null, 2) + '\n')
  grava('entrada-variaveis.json', dados)
  grava('prompt-efetivo.md', montada.prompt)
  grava('curriculo-laboratorio.json', curriculo)

  const itens = await promptInputCodex(bin, { modelo, effort, configArgs: amb.args, cwd: amb.cwd, prompt: montada.prompt })
  const txt = itens ? JSON.stringify(itens) : ''
  const entradaVisivel = itens ? { itens: itens.length, caracteres: txt.length, skills: txt.includes('<skills_instructions>'), mcpServidores: !amb.args.includes('mcp_servers={}'), busca: /"web_search"/.test(txt) } : null
  const inputHash = hashDeEntrada({ chamada: 'estudos.v2.aulaV11', sistema: montada.sistema, prompt: montada.prompt, motor: montada.motor, modelo, effort, schema, ambiente: AMBIENTE_V2 })
  const condicoes = {
    formato: 'rickos-estudos-lab/aula-da-fase/1',
    quando: new Date().toISOString(),
    unidade,
    chamada: 'estudos.v2.aulaV11',
    prompt: { id: 'aula-completa.v1.1-json', sha256Fonte: promptExterno('aula-completa.v1.1-json').sha256, sha256Montado: sha(montada.prompt), caracteres: montada.prompt.length, sistema: montada.sistema },
    contrato: { id: 'json-markdown', sha256: sha(JSON.stringify(canonico(schema))) },
    motor: montada.motor,
    modelo,
    effort,
    configuracao: 'padrão da chamada estudos.v2.aulaV11 (PERFIL_AULA_V11), a mesma das Amostras 1/2 do teste de esforço (braço medium); sem verbosity, sem Responses API',
    codex: { versao: diag.versao, esforcosNoCatalogo: m.efforts },
    ambiente: AMBIENTE_V2,
    entradaVisivel,
    inputHash,
    fontes: {
      variaveisBase: sha(fs.readFileSync(path.join(piloto, 'entrada/variaveis-base.json'), 'utf8')),
      mapa: sha(fs.readFileSync(path.join(piloto, 'entrada/mapa-provisorio.json'), 'utf8')),
      contrato: sha(fs.readFileSync(path.join(piloto, 'entrada/contrato-fase-hcl.json'), 'utf8')),
      fase: sha(fs.readFileSync(path.join(piloto, 'execucao/fase.json'), 'utf8'))
    },
    curriculoLaboratorio: { titulo: curriculo.titulo, unidades: vc.contagens.unidades, erros: vc.erros, avisos: vc.avisos },
    exemploAdicional: null,
    estado: 'sem projeção: todos os critérios nao-avaliado; pré-requisitos sem registro de estudo'
  }
  grava('condicoes.json', condicoes)
  if (seco) {
    console.log(JSON.stringify({ seco: true, caracteres: montada.prompt.length, sha: sha(montada.prompt).slice(0, 12), entradaVisivel }, null, 2))
    return
  }

  let tokens: unknown = null
  const t0 = Date.now()
  const bruta = await executarChamada('estudos.v2.aulaV11', dados as never, {
    ferramentas: 'nenhuma',
    cwd: amb.cwd,
    codexArgs: amb.args,
    timeoutMs: 45 * 60_000,
    schemaSaida: schema,
    modelo,
    effort,
    usage: { source: 'estudos.lab.aulaDaFase' },
    onTokens: (u) => (tokens = u)
  })
  const duracaoMs = Date.now() - t0
  grava('resposta-bruta.txt', bruta)
  let validacao: { ok: boolean; erros: string[]; avisos: string[] }
  let markdown: string | null = null
  try {
    const v = validarSaidaAula(parseJson(bruta))
    validacao = { ok: v.ok, erros: v.erros, avisos: v.avisos }
    markdown = v.markdown
  } catch {
    validacao = { ok: false, erros: ['resposta fora do contrato JSON'], avisos: [] }
  }
  if (markdown) grava('aula.md', markdown)
  const recursos = markdown
    ? {
        caracteres: markdown.length,
        mermaid: (markdown.match(/^```mermaid/gm) ?? []).length,
        studyBlocks: (markdown.match(/^```study-block/gm) ?? []).length,
        blocosCodigoComLinguagem: (markdown.match(/^```(?!mermaid|study-block)[A-Za-z]\S*/gm) ?? []).length,
        callouts: (markdown.match(/^>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|EXAMPLE)\]/gim) ?? []).length,
        tabelas: (markdown.match(/^\|[-: |]+\|$/gm) ?? []).length,
        titulos: (markdown.match(/^#{1,6} /gm) ?? []).length
      }
    : null
  grava('metricas.json', { duracaoMs, tokens, validacao, respostaSha256: sha(bruta), recursos })
  console.log(JSON.stringify({ duracaoMs, tokens, validacao, recursos }, null, 2))
}

main()
  .then(() => {
    fs.rmSync(process.env.RICKOS_DATA_DIR!, { recursive: true, force: true })
    process.exit(0)
  })
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e)
    fs.rmSync(process.env.RICKOS_DATA_DIR!, { recursive: true, force: true })
    process.exit(1)
  })
