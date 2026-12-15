import os from 'os'
import path from 'path'
import fs from 'fs'

import { ambienteDoProcesso, resolverAmbiente, validarPastaDeDados, type Ambiente } from './ambiente'

/**
 * Runtime configuration shared by the whole server. Ambiente, pasta de dados e porta vêm de server/ambiente.ts:
 * nunca há pasta padrão que aponte para os dados reais (Development cai numa pasta sintética; Stable exige
 * RICKOS_DATA_DIR explícito e uma pasta marcada como Stable).
 *
 * Env vars:
 *  RICKOS_ENV         stable | development (padrão) — os testes são `test` automaticamente
 *  RICKOS_DATA_DIR    where timetracker.db, snapshots/ and secret.key live (absoluto)
 *  RICKOS_PORT        HTTP port (Stable 4318; Development 4320)
 *  RICKOS_HOST        bind address (default 127.0.0.1; use 0.0.0.0 for the phone)
 *  RICKOS_TOKEN       Bearer token; mandatory when RICKOS_HOST is not local
 *  RICKOS_PUBLIC_URL  public base URL (e.g. https://rickos.example.com) — used for OAuth callbacks
 *  RICKOS_STATIC_DIR  folder with the built web front (default ./dist), served at /
 */
export interface ServerConfig {
  dataDir: string
  port: number
  host: string
  token: string
  publicUrl: string
  staticDir: string | null
}

/** Configuração inválida (ex.: Stable sem RICKOS_DATA_DIR) não derruba o import: falha no primeiro dataDir(). */
let erroDeAmbiente: Error | null = null
const resolvido = ((): { dataDir: string; port: number } => {
  try {
    return resolverAmbiente()
  } catch (e) {
    erroDeAmbiente = e as Error
    return { dataDir: '', port: 0 }
  }
})()

const config: ServerConfig = {
  dataDir: resolvido.dataDir,
  port: resolvido.port,
  host: process.env.RICKOS_HOST || '127.0.0.1',
  token: process.env.RICKOS_TOKEN || '',
  publicUrl: (process.env.RICKOS_PUBLIC_URL || '').replace(/\/+$/, ''),
  staticDir: process.env.RICKOS_STATIC_DIR || null
}

/** Ambiente deste processo (stable | development | test). */
export function ambiente(): Ambiente {
  return ambienteDoProcesso()
}

export function getConfig(): ServerConfig {
  return config
}

export function setConfig(patch: Partial<ServerConfig>): void {
  Object.assign(config, patch)
}

/**
 * Testes nunca tocam dados reais. Dentro do test runner do Node, que marca cada processo de teste com
 * NODE_TEST_CONTEXT (o próprio Node define; ninguém precisa lembrar de nada), uma pasta de dados fora do
 * diretório temporário do sistema é erro ANTES de qualquer leitura ou criação. Fora dos testes não faz nada.
 * O `npm test` ainda dá a cada processo uma pasta temporária nova (server/__tests__/isolamento.ts).
 */
export function exigirIsolamentoEmTeste(dir: string): void {
  if (!process.env.NODE_TEST_CONTEXT) return
  validarPastaDeDados(path.resolve(dir), 'test', { tmp: [os.tmpdir(), fs.realpathSync(os.tmpdir())] })
}

/** Pasta já validada para este ambiente (a validação roda uma vez por pasta configurada). */
let validada: string | null = null

/**
 * Pasta de dados deste processo, validada para o ambiente ANTES de qualquer leitura ou criação
 * (server/ambiente.ts): Development/teste recusam a pasta real e pastas Stable; Stable exige o marcador.
 */
export function dataDir(): string {
  if (erroDeAmbiente) throw erroDeAmbiente
  if (validada !== config.dataDir) {
    if (!config.dataDir) throw new Error('[rickOS] pasta de dados não configurada.')
    validarPastaDeDados(config.dataDir, ambiente())
    validada = config.dataDir
  }
  return config.dataDir
}

export function isLocalHost(host: string): boolean {
  return host === '127.0.0.1' || host === 'localhost' || host === '::1'
}
