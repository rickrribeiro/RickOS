/**
 * Identidade do ambiente e política de acesso à pasta de dados (Fase 1, separação Stable/Development).
 *
 *  RICKOS_ENV=stable       instalação de uso pessoal: exige RICKOS_DATA_DIR absoluto e uma pasta já marcada
 *                          como Stable (a adoção da pasta real é operação humana, `npm run ambiente`).
 *  RICKOS_ENV=development  padrão quando a variável falta: pasta sintética (`<cwd>/.rickos-dev/dados`) e porta
 *                          própria; recusa a pasta real legada e qualquer pasta marcada como Stable.
 *  (test)                  definido pelo test runner do Node (NODE_TEST_CONTEXT): só pastas temporárias.
 *
 * O marcador (`.rickos-ambiente.json` na pasta) é proteção operacional contra acidentes, não uma barreira contra
 * quem tem acesso irrestrito ao sistema de arquivos com o mesmo usuário do macOS.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export type Ambiente = 'stable' | 'development' | 'test'
const AMBIENTES: readonly Ambiente[] = ['stable', 'development', 'test']

/** Porta do Stable (a mesma de sempre: celular e Electron já apontam para ela). */
export const PORTA_STABLE = 4318
/** Porta padrão do Development: nunca a do Stable. */
export const PORTA_DEV_PADRAO = 4320
export const ARQUIVO_MARCADOR = '.rickos-ambiente.json'
export const FORMATO_MARCADOR = 1

export interface Marcador {
  formato: number
  ambiente: Ambiente
  id: string
  criadoEm: string
}

/** A pasta que versões antigas usavam por padrão (dados reais de quem já usava o rickOS). */
export function pastaLegadaPadrao(home = os.homedir(), plataforma: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): string {
  if (plataforma === 'darwin') return path.join(home, 'Library', 'Application Support', 'time-tracker')
  if (plataforma === 'win32') return path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'time-tracker')
  return path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'time-tracker')
}

export class ErroDeAmbiente extends Error {
  constructor(mensagem: string) {
    super(`[rickOS] ${mensagem}`)
    this.name = 'ErroDeAmbiente'
  }
}

/** Ambiente deste processo. Valor desconhecido em RICKOS_ENV é erro (nada de adivinhar). */
export function ambienteDoProcesso(env: NodeJS.ProcessEnv = process.env): Ambiente {
  const pedido = (env.RICKOS_ENV ?? '').trim()
  if (pedido && !AMBIENTES.includes(pedido as Ambiente)) throw new ErroDeAmbiente(`RICKOS_ENV="${pedido}" inválido: use stable, development ou test.`)
  if (env.NODE_TEST_CONTEXT) {
    if (pedido === 'stable') throw new ErroDeAmbiente('RICKOS_ENV=stable dentro do test runner: testes nunca usam o ambiente Stable.')
    return 'test'
  }
  return (pedido as Ambiente) || 'development'
}

export interface ResolucaoDeAmbiente {
  ambiente: Ambiente
  dataDir: string
  port: number
  /** `explicita` = veio de RICKOS_DATA_DIR; `padrao` = pasta sintética padrão do Development/teste. */
  origemDataDir: 'explicita' | 'padrao'
}

/** Resolve ambiente, pasta de dados e porta a partir das variáveis, sem tocar no disco. Configuração ambígua é erro. */
export function resolverAmbiente(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): ResolucaoDeAmbiente {
  const ambiente = ambienteDoProcesso(env)
  const bruto = (env.RICKOS_DATA_DIR ?? '').trim()
  if (bruto && !path.isAbsolute(bruto)) throw new ErroDeAmbiente(`RICKOS_DATA_DIR precisa ser um caminho absoluto (recebido: "${bruto}").`)
  const portaTxt = (env.RICKOS_PORT ?? '').trim()
  const porta = portaTxt ? Number(portaTxt) : ambiente === 'stable' ? PORTA_STABLE : PORTA_DEV_PADRAO
  if (!Number.isInteger(porta) || porta <= 0 || porta > 65535) throw new ErroDeAmbiente(`RICKOS_PORT="${portaTxt}" inválida.`)
  if (ambiente === 'development' && porta === PORTA_STABLE) throw new ErroDeAmbiente(`Development não usa a porta ${PORTA_STABLE}, reservada ao Stable: defina outra RICKOS_PORT (padrão ${PORTA_DEV_PADRAO}).`)

  if (ambiente === 'stable') {
    if (!bruto) throw new ErroDeAmbiente('RICKOS_ENV=stable exige RICKOS_DATA_DIR explícito (não há pasta padrão para o Stable).')
    return { ambiente, dataDir: path.normalize(bruto), port: porta, origemDataDir: 'explicita' }
  }
  if (bruto) return { ambiente, dataDir: path.normalize(bruto), port: porta, origemDataDir: 'explicita' }
  if (ambiente === 'test') return { ambiente, dataDir: path.join(os.tmpdir(), `rickos-teste-${process.pid}`), port: porta, origemDataDir: 'padrao' }
  return { ambiente, dataDir: path.join(cwd, '.rickos-dev', 'dados'), port: porta, origemDataDir: 'padrao' }
}

/** realpath do maior prefixo existente + o resto: canoniza também pastas que ainda não existem. */
export function canonico(p: string): string {
  const abs = path.resolve(p)
  const resto: string[] = []
  let atual = abs
  for (;;) {
    try {
      return path.join(fs.realpathSync(atual), ...resto.reverse())
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT' && (e as NodeJS.ErrnoException).code !== 'ENOTDIR') throw e
      const pai = path.dirname(atual)
      if (pai === atual) return abs
      resto.push(path.basename(atual))
      atual = pai
    }
  }
}

const dentroOuIgual = (p: string, base: string): boolean => p === base || p.startsWith(base.endsWith(path.sep) ? base : base + path.sep)

/** Lê o marcador da pasta: null se não existe; erro se existe e é inválido (marcador corrompido = ambíguo). */
export function lerMarcador(dir: string): Marcador | null {
  const arq = path.join(dir, ARQUIVO_MARCADOR)
  let txt: string
  try {
    txt = fs.readFileSync(arq, 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT' || (e as NodeJS.ErrnoException).code === 'ENOTDIR') return null
    throw e
  }
  try {
    const m = JSON.parse(txt) as Partial<Marcador>
    if (m.formato === FORMATO_MARCADOR && AMBIENTES.includes(m.ambiente as Ambiente) && typeof m.id === 'string' && m.id) return m as Marcador
  } catch {
    /* cai no erro abaixo */
  }
  throw new ErroDeAmbiente(`Marcador de ambiente inválido em ${arq}: não sei a que ambiente a pasta pertence. Corrija-o à mão; nada foi aberto.`)
}

/** Grava o marcador sem sobrescrever um existente (O_EXCL), com permissão 600. */
export function gravarMarcador(dir: string, ambiente: Ambiente): Marcador {
  const m: Marcador = { formato: FORMATO_MARCADOR, ambiente, id: crypto.randomUUID(), criadoEm: new Date().toISOString() }
  fs.writeFileSync(path.join(dir, ARQUIVO_MARCADOR), JSON.stringify(m, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
  return m
}

/** Marcador Stable na pasta ou em qualquer pasta acima dela (nos caminhos informado e canônico). */
function stableAcima(...caminhos: string[]): string | null {
  for (const inicio of caminhos) {
    let atual = inicio
    for (;;) {
      try {
        if (lerMarcador(atual)?.ambiente === 'stable') return atual
      } catch {
        /* marcador inválido acima: a checagem da própria pasta trata */
      }
      const pai = path.dirname(atual)
      if (pai === atual) break
      atual = pai
    }
  }
  return null
}

function pastaVazia(dir: string): boolean {
  try {
    return fs.readdirSync(dir).filter((f) => f !== '.DS_Store').length === 0
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return true
    throw e
  }
}

export interface PastaValidada {
  ambiente: Ambiente
  dataDir: string
  canonico: string
  marcador: Marcador | null
}

/**
 * Confere se ESTE ambiente pode usar a pasta e a prepara (cria com 700 e, no Development, marca uma pasta nova
 * ou vazia). Roda antes de qualquer leitura ou gravação de dados. Recusas:
 *  - Development/teste: a pasta real legada (ou algo dentro/acima dela), pasta marcada Stable (ou dentro de uma),
 *    pasta com dados e sem marcador (Development não reclassifica pasta existente sozinho).
 *  - Stable: pasta sem marcador Stable (adoção é humana) ou marcada com outro ambiente.
 */
export function validarPastaDeDados(dir: string, ambiente: Ambiente, opts: { legado?: string; tmp?: string[] } = {}): PastaValidada {
  if (!path.isAbsolute(dir)) throw new ErroDeAmbiente(`Pasta de dados precisa ser absoluta: "${dir}".`)
  const real = canonico(dir)
  const legado = canonico(opts.legado ?? pastaLegadaPadrao())

  if (ambiente === 'test') {
    const tmps = (opts.tmp ?? [os.tmpdir()]).flatMap((t) => [path.resolve(t), canonico(t)])
    if (![path.resolve(dir), real].every((p) => tmps.some((t) => dentroOuIgual(p, t) && p !== t)))
      throw new ErroDeAmbiente(`teste tentou usar a pasta de dados ${path.resolve(dir)}, fora do diretório temporário: use uma pasta isolada (mkdtemp).`)
  }

  if (ambiente !== 'stable') {
    if (dentroOuIgual(real, legado) || dentroOuIgual(legado, real))
      throw new ErroDeAmbiente(`${ambiente === 'test' ? 'Teste' : 'Development'} recusou ${dir}: é (ou contém) a pasta de dados reais do rickOS. Use uma pasta sintética (RICKOS_DATA_DIR) ou o padrão .rickos-dev/dados.`)
    const st = stableAcima(path.resolve(dir), real)
    if (st) throw new ErroDeAmbiente(`${ambiente === 'test' ? 'Teste' : 'Development'} recusou ${dir}: ${st === real || st === path.resolve(dir) ? 'a pasta' : `a pasta ${st}`} está marcada como Stable.`)
  }

  const marcador = lerMarcador(real)
  if (ambiente === 'stable') {
    if (!marcador) throw new ErroDeAmbiente(`Stable recusou ${dir}: a pasta não está marcada como Stable. Adotar uma pasta existente é operação humana, depois de um backup validado (npm run ambiente -- adotar-stable).`)
    if (marcador.ambiente !== 'stable') throw new ErroDeAmbiente(`Stable recusou ${dir}: a pasta é de ${marcador.ambiente}.`)
    return { ambiente, dataDir: dir, canonico: real, marcador }
  }
  if (marcador?.ambiente === 'stable') throw new ErroDeAmbiente(`${ambiente} recusou ${dir}: a pasta está marcada como Stable.`)

  if (ambiente === 'development' && !marcador) {
    if (!pastaVazia(real))
      throw new ErroDeAmbiente(`Development recusou ${dir}: a pasta já tem arquivos e nenhum marcador de ambiente, então pode conter dados reais. Use uma pasta nova, ou, se ela é sintética, marque-a explicitamente: npm run ambiente -- marcar-development <pasta> --confirmo-dados-sinteticos`)
    fs.mkdirSync(real, { recursive: true, mode: 0o700 })
    try {
      return { ambiente, dataDir: dir, canonico: real, marcador: gravarMarcador(real, 'development') }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
      return validarPastaDeDados(dir, ambiente, opts) // outro processo marcou ao mesmo tempo: relê
    }
  }
  fs.mkdirSync(real, { recursive: true, mode: 0o700 })
  return { ambiente, dataDir: dir, canonico: real, marcador }
}
