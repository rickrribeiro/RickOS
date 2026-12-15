import fs from 'fs'
import path from 'path'
import { EFFORTS_DO_MOTOR } from '../../../shared/prompts/motores'
import { argsClaude, argsCodexCustom, argsDeConfig, binarioReal, camadasCodex, promptInputCodex, skillsDoCodex, versaoCli, type Ambiente } from './ambientes'
import { DIR_LAB, type CenarioCarregado, type Operacao } from './cenarios'
import { conferirOperacao, type Variante } from './experimentos'
import { calcularIndicadores } from './indicadores'
import { contarBuscasWeb, respostaLegivel, textoPrincipal } from './leitura'
import { capturarPromptDeProducao } from './producao'
import { carregarContexto } from './contexto'
import { carregarInstrucoesBase, hash, montarPromptExperimental, sha256 } from './prompts'
import { gravar, pastaExecucao, redigir, type RegistroExecucao } from './registro'

/**
 * Executa UMA variante num cenário/operação e grava tudo o que é preciso para comparar depois:
 * prompt efetivamente enviado, argumentos, instruções-base, schema, saída bruta do CLI, resposta
 * bruta e legível, entrada visível ao modelo (Codex), latência, tokens, erros e indicadores.
 *
 * A chamada passa pelo gateway (`executarChamada('estudos.laboratorio')`) num banco temporário; o
 * comando do CLI aponta para bin/captura.sh, que registra args/stdin/stdout e repassa ao binário real.
 */
export const WRAPPER = path.join(DIR_LAB, 'bin', 'captura.sh')
const DEZ_MIN = 10 * 60_000

function exigirIsolamento(): string {
  const d = process.env.RICKOS_DATA_DIR
  if (!d || !d.includes('rickos-estudos-lab-')) throw new Error('O laboratório só executa com o banco temporário criado pelo cli.ts (RICKOS_DATA_DIR rickos-estudos-lab-*).')
  return d
}

export interface Bruto {
  status: 'ok' | 'erro' | 'seco'
  erro: string | null
  bruta: string
  efetivo: RegistroExecucao['efetivo']
  metricas: RegistroExecucao['metricas']
  arquivos: string[]
}

export interface PedidoBruto {
  pasta: string
  motor: 'codex' | 'claude-code'
  modelo: string
  effort: string
  ambiente: Ambiente
  instrucoesBase: string | null
  entrada: string
  schema: Record<string, unknown> | null
  timeoutMs: number
  seco?: boolean
  /** Padrão: 'desabilitada'. 'padrao' só para reproduzir rodadas antigas. */
  buscaWeb?: 'desabilitada' | 'padrao'
}

/** Execução de baixo nível (também usada pelo juiz). Grava os arquivos na `pasta`. */
export async function executarPrompt(p: PedidoBruto): Promise<Bruto> {
  const dataDir = exigirIsolamento()
  const arquivos: string[] = []
  const salvar = (nome: string, c: string | object): void => {
    gravar(p.pasta, nome, c)
    arquivos.push(nome)
  }
  if (p.effort && !EFFORTS_DO_MOTOR[p.motor].includes(p.effort)) throw new Error(`Effort "${p.effort}" não existe para ${p.motor} (${EFFORTS_DO_MOTOR[p.motor].join(', ')}).`)
  const cwd = path.join(dataDir, 'estudos', 'codex-vazio') // o mesmo diretório vazio da produção
  fs.mkdirSync(cwd, { recursive: true })
  const nomeBin = p.motor === 'codex' ? 'codex' : 'claude'
  const real = await binarioReal(nomeBin)
  const cli = await versaoCli(real)
  const ib = p.instrucoesBase ? carregarInstrucoesBase(p.instrucoesBase) : null
  if (p.ambiente === 'custom' && !ib) throw new Error('Ambiente custom exige instruções-base.')

  salvar('prompt.md', p.entrada)
  if (p.schema) salvar('schema.json', p.schema)
  if (ib) salvar('instrucoes-base.md', ib.texto)

  let codexArgs: string[] = []
  let claudeArgs: string[] = []
  const buscaDesabilitada = (p.buscaWeb ?? 'desabilitada') === 'desabilitada'
  if (p.motor === 'codex') {
    if (p.ambiente === 'custom') codexArgs = argsCodexCustom(ib!.arquivo, await skillsDoCodex(real, cwd))
    // Mecanismo oficial, por execução (não toca o config.toml): `web_search` aceita disabled|cached|indexed|live
    if (buscaDesabilitada) codexArgs = [...codexArgs, '-c', 'web_search="disabled"']
  } else claudeArgs = argsClaude(p.ambiente, ib?.arquivo ?? null, p.schema)

  const efetivo: RegistroExecucao['efetivo'] = {
    cli,
    modelo: null,
    modeloFonte: null,
    effort: p.effort || null,
    argumentos: null,
    cwd: redigir(cwd),
    schema: !!p.schema,
    promptHash: hash(p.entrada),
    promptCaracteres: p.entrada.length,
    // O motor Claude Code do gateway roda sempre com --tools "" (ferramentas: 'nenhuma'): sem WebSearch/WebFetch
    buscaWeb: p.motor === 'claude-code' ? 'sem-ferramentas' : buscaDesabilitada ? 'desabilitada' : 'padrao-do-cli',
    camadasVisiveis: null
  }
  const metricas: RegistroExecucao['metricas'] = { duracaoMs: null, tokensEntrada: null, tokensEntradaCache: null, tokensSaida: null, tokensRaciocinio: null, custoInformadoUsd: null, observacao: '' }

  // Codex: entrada visível ao modelo reconstruída com a MESMA configuração (sem chamar o modelo)
  if (p.motor === 'codex') {
    const itens = await promptInputCodex(real, { modelo: p.modelo, effort: p.effort, configArgs: argsDeConfig(codexArgs), cwd, prompt: p.entrada })
    if (itens) {
      salvar('entrada-visivel-ao-modelo.json', itens)
      efetivo.camadasVisiveis = camadasCodex(itens)
    }
  }

  if (p.seco) {
    efetivo.argumentos = p.motor === 'codex' ? ['exec', '…(argumentos do motor)…', ...codexArgs, '-'] : ['…(argumentos do motor)…', ...claudeArgs]
    salvar('argumentos.json', efetivo.argumentos)
    return { status: 'seco', erro: null, bruta: '', efetivo, metricas: { ...metricas, observacao: 'execução seca: nada foi enviado ao modelo' }, arquivos }
  }

  const q = { ...(await import('../../configuracoes')), ...(await import('../../ia/chamadas')) }
  const { executarChamada } = await import('../../ia/gateway')
  const captura = fs.mkdtempSync(path.join(dataDir, 'captura-'))
  await q.setSetting('codex_command', WRAPPER)
  // execução local do laboratório (banco temporário): o wrapper de captura é confirmado aqui, como faria o usuário
  // ao salvar o comando neste computador (server/confirmacaoLocal.ts); o ambiente RICKOS_LAB_* chega ao wrapper
  await (await import('../../confirmacaoLocal')).confirmarLocal('comando-de-agente', WRAPPER)
  await q.setAiChamadaMotor('estudos.laboratorio', p.motor)
  process.env.RICKOS_LAB_CAPTURA = captura
  process.env.RICKOS_LAB_REAL = real

  let status: Bruto['status'] = 'ok'
  let erro: string | null = null
  let out = ''
  let tokensCodex: { input: number; output: number; cached: number; reasoning: number } | null = null
  const t0 = Date.now()
  try {
    out = await executarChamada('estudos.laboratorio', { prompt: p.entrada }, {
      ferramentas: 'nenhuma',
      cwd,
      timeoutMs: p.timeoutMs,
      schemaSaida: p.motor === 'codex' ? p.schema ?? undefined : undefined,
      modelo: p.modelo,
      effort: p.effort,
      codexArgs,
      claudeArgs,
      claudeCommand: WRAPPER,
      onTokens: (t) => (tokensCodex = t),
      onUsage: () => undefined
    })
  } catch (e) {
    status = 'erro'
    erro = e instanceof Error ? e.message : String(e)
  }
  metricas.duracaoMs = Date.now() - t0

  const ler = (n: string): string => (fs.existsSync(path.join(captura, n)) ? fs.readFileSync(path.join(captura, n), 'utf8') : '')
  const args = ler('args.bin').split('\0').slice(0, -1)
  efetivo.argumentos = args.map((a) => (a === p.entrada ? '<conteúdo de prompt.md>' : a.length > 4000 ? `<${a.length} caracteres omitidos>` : a))
  efetivo.cwd = redigir(ler('cwd.txt').trim() || cwd)
  salvar('argumentos.json', efetivo.argumentos)
  const stdout = ler('stdout.txt')
  const stderr = ler('stderr.txt')
  if (stderr.trim()) salvar('stderr.txt', stderr)
  if (p.motor === 'codex' && ler('stdin.txt') && ler('stdin.txt') !== p.entrada) metricas.observacao += 'ATENÇÃO: o stdin capturado difere de prompt.md. '

  let bruta = out
  if (p.motor === 'codex') {
    salvar('eventos-codex.jsonl', stdout)
    metricas.buscasWeb = contarBuscasWeb(stdout)
    if (metricas.buscasWeb) metricas.observacao += `Codex fez ${metricas.buscasWeb} busca(s) na web (itens web_search nos eventos). `
    const tc = tokensCodex as { input: number; output: number; cached: number; reasoning: number } | null
    if (tc) {
      metricas.tokensEntrada = tc.input
      metricas.tokensEntradaCache = tc.cached
      metricas.tokensSaida = tc.output
      metricas.tokensRaciocinio = tc.reasoning
      metricas.observacao += 'Codex: tokens de turn.completed; reasoning_output_tokens = 0 NÃO prova ausência de raciocínio (o CLI pode não reportar). '
    }
    const m = args.indexOf('-m')
    if (m >= 0) {
      efetivo.modelo = args[m + 1]
      efetivo.modeloFonte = 'argumento -m'
    } else {
      const { padroesCodex } = await import('../../ia/gateway')
      efetivo.modelo = padroesCodex().modelo
      efetivo.modeloFonte = '~/.codex/config.toml (sem -m)'
    }
    if (!efetivo.effort) efetivo.effort = (await import('../../ia/gateway')).padroesCodex().effort
  } else {
    salvar('saida-claude.json', stdout)
    try {
      const j = JSON.parse(stdout.trim()) as {
        result?: string
        structured_output?: unknown
        usage?: Record<string, number>
        modelUsage?: Record<string, unknown>
        total_cost_usd?: number
        is_error?: boolean
      }
      const u = j.usage ?? {}
      metricas.tokensEntrada = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0)
      metricas.tokensEntradaCache = u.cache_read_input_tokens ?? 0
      metricas.tokensSaida = u.output_tokens ?? null
      metricas.custoInformadoUsd = typeof j.total_cost_usd === 'number' ? j.total_cost_usd : null
      metricas.observacao += 'Claude Code: entrada = input + cache_creation + cache_read; custo é o informado pelo CLI (assinatura não cobra por chamada). '
      efetivo.modelo = Object.keys(j.modelUsage ?? {}).join(', ') || null
      efetivo.modeloFonte = 'modelUsage da saída --output-format json'
      if (j.structured_output !== undefined) bruta = JSON.stringify(j.structured_output, null, 2)
      else if (typeof j.result === 'string') bruta = j.result
      if (j.is_error && status === 'ok') {
        status = 'erro'
        erro = j.result ?? 'is_error'
      }
    } catch {
      metricas.observacao += 'Saída do Claude Code não era JSON. '
    }
  }
  fs.rmSync(captura, { recursive: true, force: true })
  return { status, erro, bruta, efetivo, metricas, arquivos }
}

/** Aplica uma variante a um cenário/operação e grava a execução completa. */
export interface AulaReferencia {
  /** Caminho de origem (redigido no registro). */
  arquivo: string
  texto: string
}

/** Uma execução já concluída (ok/importada) nunca é apagada sem pedido explícito (--sobrescrever). */
export function exigirNaoSobrescrever(pasta: string, sobrescrever?: boolean): void {
  const arq = path.join(pasta, 'execucao.json')
  if (!fs.existsSync(arq) || sobrescrever) return
  const st = (JSON.parse(fs.readFileSync(arq, 'utf8')) as { status?: string }).status
  if (st === 'ok' || st === 'importada') throw new Error(`Já existe uma execução concluída em ${path.basename(pasta)} (${st}). Use outra --rodada ou, para substituí-la de propósito, --sobrescrever.`)
}

export async function executarVariante(o: { rodada: string; cenario: CenarioCarregado; operacao: Operacao; variante: Variante; seco?: boolean; aulaReferencia?: AulaReferencia | null; sobrescrever?: boolean }): Promise<{ pasta: string; reg: RegistroExecucao }> {
  const v = o.variante
  conferirOperacao(v, o.operacao)
  if (v.exigeAulaReferencia && !o.aulaReferencia?.texto.trim()) throw new Error(`A variante ${v.id} exige --aula-referencia <arquivo.md> (a MESMA aula congelada para todos os motores).`)
  const pasta = pastaExecucao(o.rodada, o.cenario.id, o.operacao, v.id)
  exigirNaoSobrescrever(pasta, o.sobrescrever)
  fs.rmSync(pasta, { recursive: true, force: true })
  fs.mkdirSync(pasta, { recursive: true })

  let entrada: string
  let schema: Record<string, unknown> | null
  let modelo = v.modelo
  let effort = v.effort
  let timeoutMs = DEZ_MIN
  let promptDesc: string
  let experimental: RegistroExecucao['experimental']
  if (v.prompt === 'producao') {
    const cap = await capturarPromptDeProducao(o.cenario, o.operacao)
    entrada = cap.entrada
    schema = cap.schema
    // '' = o que a produção resolveria (só faz sentido no Codex; o Claude usa o padrão da conta)
    if (!modelo && v.motor === 'codex') modelo = cap.modelo
    if (!effort && v.motor === 'codex') effort = cap.effort
    timeoutMs = Math.max(cap.timeoutMs ?? DEZ_MIN, DEZ_MIN)
    promptDesc = `produção: ${cap.chamada}`
    gravar(pasta, 'producao-captura.json', { chamada: cap.chamada, motorDaProducao: cap.motor, modeloDaProducao: cap.modelo, effortDaProducao: cap.effort, timeoutMsDaProducao: cap.timeoutMs, sistemaCaracteres: cap.sistema?.length ?? 0, promptCaracteres: cap.prompt.length, montagem: 'stdin do Codex = sistema + "\\n\\n---\\n\\n" + prompt; no laboratório o mesmo texto vai a todos os motores' })
  } else {
    const ctx = v.contexto ? `${o.cenario.id}-${v.contexto}` : null
    const contexto = ctx ? { id: ctx, dados: carregarContexto(ctx).contexto } : null
    const m = montarPromptExperimental(o.cenario, o.operacao, v.prompt, v.contrato, { contexto, aulaReferencia: o.aulaReferencia?.texto ?? null })
    entrada = m.prompt
    schema = m.schema
    promptDesc = `experimental: ${v.prompt}/${path.basename(m.arquivo)}${ctx ? ` · contexto ${ctx}` : ''}`
    gravar(pasta, 'variaveis.json', { template: path.relative(DIR_LAB, m.arquivo), templateSha256: m.templateSha256, contexto: ctx, escapes: m.escapes, valores: m.variaveis })
    if (o.aulaReferencia && m.variaveis.aula_referencia) gravar(pasta, 'aula-referencia.md', o.aulaReferencia.texto)
    experimental = {
      formato: m.formato,
      template: path.relative(DIR_LAB, m.arquivo),
      templateSha256: m.templateSha256,
      contexto: ctx,
      escapes: m.escapes,
      contratoNoPrompt: m.contratoNoPrompt,
      aulaReferencia: o.aulaReferencia && m.variaveis.aula_referencia ? { arquivo: redigir(o.aulaReferencia.arquivo), sha256: sha256(o.aulaReferencia.texto), caracteres: o.aulaReferencia.texto.length } : null,
      observacoes: m.observacoes
    }
  }

  const b = await executarPrompt({ pasta, motor: v.motor, modelo, effort, ambiente: v.ambiente, instrucoesBase: v.instrucoesBase, entrada, schema, timeoutMs, seco: o.seco, buscaWeb: v.buscaWeb ?? 'desabilitada' })
  const arquivos = [...b.arquivos]
  if (experimental) arquivos.push('variaveis.json', ...(experimental.aulaReferencia ? ['aula-referencia.md'] : []))
  if (b.status !== 'seco') {
    const { markdown, json } = respostaLegivel(b.bruta)
    gravar(pasta, 'resposta-bruta.txt', b.bruta)
    gravar(pasta, 'resposta.md', `<!-- ${o.cenario.id} · ${o.operacao} · variante ${v.id}: versão legível da resposta (o bruto está em resposta-bruta.txt) -->\n\n${markdown}`)
    gravar(pasta, 'indicadores.json', calcularIndicadores(textoPrincipal(b.bruta, json), json, o.cenario, o.operacao))
    arquivos.push('resposta-bruta.txt', 'resposta.md', 'indicadores.json')
  }
  const reg: RegistroExecucao = {
    formato: 'rickos-estudos-lab/1',
    id: path.basename(pasta),
    rodada: o.rodada,
    criadaEm: new Date().toISOString(),
    cenario: o.cenario.id,
    operacao: o.operacao,
    origem: 'motor',
    variante: { id: v.id, rotulo: v.rotulo, motor: v.motor, modeloPedido: modelo || '(padrão)', effortPedido: effort || '(padrão)', ambiente: v.ambiente, instrucoesBase: v.instrucoesBase, prompt: promptDesc, contrato: v.contrato },
    efetivo: b.efetivo,
    metricas: b.metricas,
    status: b.status,
    erro: b.erro,
    ...(experimental ? { experimental } : {}),
    arquivos: [...new Set([...arquivos, 'execucao.json'])].sort()
  }
  gravar(pasta, 'execucao.json', reg)
  return { pasta, reg }
}
