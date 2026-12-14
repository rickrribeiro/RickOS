import fs from 'node:fs'
import path from 'node:path'
import { dataDir } from '../config'
import { infoBuild } from '../build'
import { fingerprint, identificadorValido, LIMITES, reduzirErro, VERSAO_DO_FORMATO, type OrigemDoErro, type RegistroDeErro } from '../../shared/erros/registro'
import { aplicarRetencao, ATIVO, LIMITES_DE_DISCO, pastaDeErros } from './armazenamento'

/**
 * Gravador dos erros em runtime (Fase 7.1). Garantias (server/erros/__tests__/registro.test.ts):
 *  - nunca lança, nunca espera (escrita síncrona curta) e nunca chama a si mesmo (erro do próprio gravador só vai
 *    para o console, no máximo uma vez por minuto);
 *  - uma linha = uma escrita com O_APPEND (vários processos podem gravar no mesmo arquivo sem misturar linhas);
 *  - linha incompleta deixada por um processo interrompido não estraga a próxima (a primeira escrita do processo
 *    começa com '\n' se o arquivo não termina em '\n');
 *  - no máximo 20 linhas por fingerprint a cada 10 min por processo; as excedentes viram `suprimidas` na próxima;
 *  - rotação/retenção no máximo a cada 10 min por processo (e no job diário `erros.retencao`).
 *
 * Quem chama decide SE registra (ver `classificar.ts`); aqui só se decide COMO.
 */

export interface ContextoDoErro {
  origem: OrigemDoErro
  modulo: string
  operacao: string
  categoria: string
}

const JANELA_MS = 10 * 60_000
const MAX_POR_JANELA = 20
const RETENCAO_A_CADA_MS = 10 * 60_000

let gravando = false
const jaRegistrados = new WeakSet<object>()
let ultimoAvisoDeFalha = 0
let ultimaRetencao = 0
let conferiuFimDoArquivo = false
const frequencia = new Map<string, { inicio: number; n: number; suprimidas: number }>()

/** Troca a pasta de dados (testes) e o relógio. */
let pastaDeDados: () => string = dataDir
let relogio: () => number = Date.now
export function configurarRegistroDeErros(o: { dataDir?: (() => string) | null; agora?: (() => number) | null }): void {
  if (o.dataDir !== undefined) pastaDeDados = o.dataDir ?? dataDir
  if (o.agora !== undefined) relogio = o.agora ?? Date.now
  frequencia.clear()
  ultimaRetencao = 0
  conferiuFimDoArquivo = false
}

function avisarFalhaDoGravador(e: unknown): void {
  const agora = Date.now()
  if (agora - ultimoAvisoDeFalha < 60_000) return
  ultimoAvisoDeFalha = agora
  try {
    console.error('[erros] registro de erro não gravado:', e instanceof Error ? `${e.name} ${(e as NodeJS.ErrnoException).code ?? ''}` : typeof e)
  } catch {
    // nem o console: desiste em silêncio
  }
}

function versao(): { versao: string; commit: string | null } {
  try {
    const b = infoBuild()
    return { versao: String(b.versao).slice(0, 40), commit: b.commit ? String(b.commit).slice(0, 40) : null }
  } catch {
    return { versao: 'desconhecida', commit: null }
  }
}

/** Monta a linha (sem gravar). Exportada para os testes e para a análise conferir o formato. */
export function montarRegistro(ctx: ContextoDoErro, erro: unknown, agora: number): RegistroDeErro {
  const r = reduzirErro(erro)
  const v = versao()
  const base = {
    origem: ctx.origem,
    modulo: identificadorValido.modulo(ctx.modulo) ? ctx.modulo : 'desconhecido',
    operacao: identificadorValido.operacao(ctx.operacao) ? ctx.operacao : 'desconhecida',
    classe: r.classe,
    codigo: r.codigo,
    mensagem: r.mensagem,
    pilha: r.pilha
  }
  return {
    v: VERSAO_DO_FORMATO,
    em: new Date(agora).toISOString(),
    versao: v.versao,
    commit: v.commit,
    ...base,
    categoria: identificadorValido.categoria(ctx.categoria) ? ctx.categoria : 'erro',
    causa: r.causa,
    fp: fingerprint(base)
  }
}

/** Linha JSONL dentro do limite (descarta a pilha e encurta a mensagem se precisar). */
export function serializar(r: RegistroDeErro): string {
  let linha = JSON.stringify(r)
  if (Buffer.byteLength(linha) > LIMITES.linha) linha = JSON.stringify({ ...r, pilha: r.pilha.slice(0, 3), causa: null })
  if (Buffer.byteLength(linha) > LIMITES.linha) linha = JSON.stringify({ ...r, pilha: [], causa: null, mensagem: r.mensagem.slice(0, 100) })
  return `${linha}\n`
}

function gravarLinha(pasta: string, linha: string): void {
  const flags = fs.constants.O_RDWR | fs.constants.O_APPEND | fs.constants.O_CREAT | (fs.constants.O_NOFOLLOW ?? 0)
  const fd = fs.openSync(path.join(pasta, ATIVO), flags, 0o600)
  try {
    const st = fs.fstatSync(fd)
    if (!st.isFile() || st.nlink !== 1) throw new Error('arquivo ativo não é um arquivo comum')
    let dados = linha
    if (!conferiuFimDoArquivo) {
      conferiuFimDoArquivo = true
      if (st.size > 0) {
        const b = Buffer.alloc(1)
        fs.readSync(fd, b, 0, 1, st.size - 1)
        if (b[0] !== 0x0a) dados = `\n${linha}`
      }
    }
    fs.writeSync(fd, dados)
  } finally {
    fs.closeSync(fd)
  }
}

function deveGravar(fp: string, agora: number): { gravar: boolean; suprimidas: number } {
  let f = frequencia.get(fp)
  if (!f || agora - f.inicio > JANELA_MS) {
    const suprimidas = f?.suprimidas ?? 0
    f = { inicio: agora, n: 0, suprimidas: 0 }
    frequencia.set(fp, f)
    if (frequencia.size > 500) frequencia.delete(frequencia.keys().next().value as string)
    f.n++
    return { gravar: true, suprimidas }
  }
  if (f.n >= MAX_POR_JANELA) {
    f.suprimidas++
    return { gravar: false, suprimidas: 0 }
  }
  f.n++
  const suprimidas = f.suprimidas
  f.suprimidas = 0
  return { gravar: true, suprimidas }
}

function gravar(r: RegistroDeErro): void {
  const agora = relogio()
  const { gravar: ok, suprimidas } = deveGravar(r.fp, agora)
  if (!ok) return
  const pasta = pastaDeErros(pastaDeDados())
  if (agora - ultimaRetencao > RETENCAO_A_CADA_MS) {
    ultimaRetencao = agora
    aplicarRetencao(pasta, agora)
  }
  gravarLinha(pasta, serializar(suprimidas > 0 ? { ...r, suprimidas } : r))
}

/** Registra uma falha. Nunca lança, nunca reentra. */
export function registrarErro(ctx: ContextoDoErro, erro: unknown): void {
  if (gravando) return
  // o mesmo objeto de erro passando por várias camadas (integração → job → RPC) vira UMA linha: vale a primeira
  if (erro && typeof erro === 'object') {
    if (jaRegistrados.has(erro)) return
    jaRegistrados.add(erro)
  }
  gravando = true
  try {
    gravar(montarRegistro(ctx, erro, relogio()))
  } catch (e) {
    avisarFalhaDoGravador(e)
  } finally {
    gravando = false
  }
}

/** O que o front manda (já validado em tamanho pelo contrato `erros:registrar`). */
export interface FalhaDoFront {
  operacao: 'segundo-plano' | 'rejeicao-nao-tratada' | 'erro-global'
  pagina?: string
  classe: string
  codigo?: string
  mensagem: string
  pilha: string
}

const LIMITE_DO_FRONT = { janelaMs: 10 * 60_000, max: 60 }
let janelaDoFront = { inicio: 0, n: 0 }

/**
 * Falha vinda do front: dado NÃO confiável. Nada do que chega é gravado como veio: classe e página passam por
 * formato fechado, mensagem e pilha passam pela mesma redução do servidor, e o total por processo é limitado
 * (60 a cada 10 min) para um cliente com defeito não encher o disco.
 */
export function registrarFalhaDoFront(f: FalhaDoFront): void {
  if (gravando) return
  gravando = true
  try {
    const agora = relogio()
    if (agora - janelaDoFront.inicio > LIMITE_DO_FRONT.janelaMs) janelaDoFront = { inicio: agora, n: 0 }
    if (++janelaDoFront.n > LIMITE_DO_FRONT.max) return
    const classe = /^[A-Za-z_$][A-Za-z0-9_$]{0,59}$/.test(f.classe) ? f.classe : 'Error'
    const pagina = f.pagina && identificadorValido.modulo(f.pagina) ? f.pagina : 'desconhecida'
    const falso = { name: classe, message: f.mensagem.slice(0, 2_000), stack: f.pilha.slice(0, 16_000), code: f.codigo }
    const erro = Object.assign(Object.create(Error.prototype) as Error, falso)
    gravar(montarRegistro({ origem: 'frontend', modulo: pagina, operacao: f.operacao, categoria: f.operacao === 'segundo-plano' ? 'falha-em-segundo-plano' : 'excecao-nao-tratada' }, erro, agora))
  } catch (e) {
    avisarFalhaDoGravador(e)
  } finally {
    gravando = false
  }
}

/** Para o job diário: mantém os limites mesmo sem nenhum erro novo. */
export function manterLimitesDosErros(): void {
  aplicarRetencao(pastaDeErros(pastaDeDados()), relogio())
}

export { LIMITES_DE_DISCO }
