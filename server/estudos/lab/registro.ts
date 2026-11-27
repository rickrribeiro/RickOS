import fs from 'fs'
import os from 'os'
import path from 'path'

/**
 * Onde as execuções ficam (docs/studies/benchmark, só local e fora do git; RICKOS_LAB_SAIDA
 * troca a pasta, ex.: nos testes) e como os textos são limpos antes de
 * gravar: caminhos pessoais viram `~`, `<lab>` (banco temporário) e `<tmp>`; padrões de credencial
 * viram [REDIGIDO].
 */
export const DIR_BENCHMARK = process.env.RICKOS_LAB_SAIDA || path.resolve(__dirname, '../../../docs/studies/benchmark')
export const DIR_RODADAS = path.join(DIR_BENCHMARK, 'rodadas')

const SEGREDOS: RegExp[] = [
  /sk-[A-Za-z0-9_-]{16,}/g,
  /sk-ant-[A-Za-z0-9_-]{16,}/g,
  /gh[pousr]_[A-Za-z0-9]{20,}/g,
  /AIza[0-9A-Za-z_-]{20,}/g,
  /xox[abpr]-[A-Za-z0-9-]{10,}/g,
  /(Bearer\s+)[A-Za-z0-9._~+/-]{16,}=*/g,
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g
]

/**
 * O Codex injeta em `<permissions instructions>` as regras de comando que o usuário aprovou em
 * QUALQUER projeto (~/.codex/rules): nomes de outros repositórios, caminhos, PRs. Nada disso pode
 * ir para o git. A seção é cortada inteira, no texto cru e no JSON-escapado (JSON.stringify).
 */
const REGRAS_APROVADAS = '## Approved command prefixes'
const OMITIDO = '[omitido: regras de aprovação de comandos do usuário]'
const RE_REGRAS_JSON = /## Approved command prefixes\\n(?:[^"\\]|\\.)*?(?=<\/permissions instructions>|")/g
const RE_REGRAS_TEXTO = /## Approved command prefixes\n[\s\S]*?(?=<\/permissions instructions>|$)/g

export function semRegrasAprovadas(s: string): string {
  if (!s.includes(REGRAS_APROVADAS)) return s
  return s
    .replace(RE_REGRAS_JSON, () => `${REGRAS_APROVADAS}\\n${OMITIDO}\\n`)
    .replace(RE_REGRAS_TEXTO, () => `${REGRAS_APROVADAS}\n${OMITIDO}\n`)
}

export function redigir(s: string): string {
  let out = semRegrasAprovadas(s)
  const lab = process.env.RICKOS_DATA_DIR
  const trocas: [string, string][] = []
  if (lab) {
    trocas.push([lab, '<lab>'])
    try {
      trocas.push([fs.realpathSync(lab), '<lab>'])
    } catch { /* já removido */ }
  }
  for (const t of [os.tmpdir(), safeReal(os.tmpdir())]) if (t) trocas.push([t, '<tmp>'])
  trocas.push([os.homedir(), '~'])
  for (const [de, para] of trocas.sort((a, b) => b[0].length - a[0].length)) out = out.split(de).join(para)
  out = out.replace(/\/private\/var\/folders\/[^\s"'`]+?\/T\//g, '<tmp>/').replace(/\/var\/folders\/[^\s"'`]+?\/T\//g, '<tmp>/')
  for (const r of SEGREDOS) out = out.replace(r, (m, p1) => (typeof p1 === 'string' && /^Bearer/.test(p1) ? `${p1}[REDIGIDO]` : '[REDIGIDO]'))
  return out
}

function safeReal(p: string): string | null {
  try {
    return fs.realpathSync(p)
  } catch {
    return null
  }
}

export function gravar(dir: string, nome: string, conteudo: string | object): void {
  fs.mkdirSync(dir, { recursive: true })
  const txt = typeof conteudo === 'string' ? conteudo : JSON.stringify(conteudo, null, 2) + '\n'
  fs.writeFileSync(path.join(dir, nome), redigir(txt))
}

export function slug(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60)
}

export function pastaRodada(rodada: string): string {
  if (!/^[A-Za-z0-9._-]+$/.test(rodada)) throw new Error(`Nome de rodada inválido: ${rodada}`)
  return path.join(DIR_RODADAS, rodada)
}

export const pastaExecucao = (rodada: string, cenario: string, operacao: string, variante: string): string =>
  path.join(pastaRodada(rodada), 'execucoes', `${cenario}__${operacao}__${slug(variante)}`)

/** Registro de uma execução (execucao.json). */
export interface RegistroExecucao {
  formato: 'rickos-estudos-lab/1'
  id: string
  rodada: string
  criadaEm: string
  cenario: string
  operacao: string
  origem: 'motor' | 'externa'
  variante: {
    id: string
    rotulo: string
    motor: string
    modeloPedido: string
    effortPedido: string
    ambiente: string
    instrucoesBase: string | null
    prompt: string
    contrato: string
  }
  efetivo: {
    cli: string | null
    modelo: string | null
    modeloFonte: string | null
    effort: string | null
    argumentos: string[] | null
    cwd: string | null
    schema: boolean
    promptHash: string | null
    promptCaracteres: number | null
    /**
     * Busca na web: 'desabilitada' (Codex com -c web_search="disabled"), 'padrao-do-cli' (Codex sem
     * controle: a busca hospedada fica disponível) ou 'sem-ferramentas' (Claude Code com --tools "").
     * Ausente = execução anterior ao controle (Codex: padrão do CLI).
     */
    buscaWeb?: 'desabilitada' | 'padrao-do-cli' | 'sem-ferramentas'
    camadasVisiveis: { tipo: string; papel: string | null; caracteres: number; inicio: string }[] | null
  }
  metricas: {
    duracaoMs: number | null
    tokensEntrada: number | null
    tokensEntradaCache: number | null
    tokensSaida: number | null
    tokensRaciocinio: number | null
    custoInformadoUsd: number | null
    /** Buscas na web feitas pelo motor (itens web_search nos eventos do Codex). */
    buscasWeb?: number | null
    observacao: string
  }
  status: 'ok' | 'erro' | 'seco' | 'importada'
  erro: string | null
  externa?: { fonte: string; modeloInformado: string; data: string | null; observacao: string | null; diferencasConhecidas?: string[] }
  /** Prompts experimentais: de onde veio o texto enviado (template preservado, contexto, escapes, aula de referência). */
  experimental?: {
    formato: 'v0' | 'v1'
    template: string
    templateSha256: string
    contexto: string | null
    escapes: number
    contratoNoPrompt: boolean
    aulaReferencia: { arquivo: string; sha256: string; caracteres: number } | null
    observacoes: string[]
  }
  /** R3 (Curriculum Engine): fixture, contrato e resultado das validações determinísticas. */
  r3?: {
    fixture: { arquivo: string; sha256: string }
    schema: { arquivo: string; sha256: string }
    /** Revisor: amostra opaca revisada e hash do texto enviado (nunca o rótulo da condição). */
    amostra?: { id: string; sha256: string } | null
    contrato: {
      json: { valido: boolean; erro: string | null }
      estrutura: { ok: boolean; erros: number }
      semantica: { ok: boolean; erros: number; avisos: number } | null
      fimDoTurno: boolean | null
    }
  }
  arquivos: string[]
}

export function lerRegistros(rodada: string): { pasta: string; reg: RegistroExecucao }[] {
  const base = path.join(pastaRodada(rodada), 'execucoes')
  if (!fs.existsSync(base)) return []
  return fs
    .readdirSync(base)
    .filter((d) => fs.existsSync(path.join(base, d, 'execucao.json')))
    .sort()
    .map((d) => ({ pasta: path.join(base, d), reg: JSON.parse(fs.readFileSync(path.join(base, d, 'execucao.json'), 'utf8')) as RegistroExecucao }))
}

export function lerResposta(pasta: string): string {
  const p = path.join(pasta, 'resposta.md')
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : ''
}
