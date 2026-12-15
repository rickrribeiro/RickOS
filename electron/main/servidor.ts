/**
 * Decisões do processo principal do Electron sobre servidor, perfil e chave — sem importar o Electron, para
 * poder testar com node:test (nada aqui abre janela nem banco).
 *
 *  - App instalado (empacotado) = cliente do Stable. NUNCA sobe servidor embutido nem abre banco: se o Stable
 *    não responde, ou responde como outro ambiente, é erro explícito.
 *  - `npm run dev` (não empacotado) = Development: conecta a um servidor Development (o `npm run dev` sobe
 *    servidor, Vite e app juntos). O Electron NUNCA embute servidor nem carrega código de banco: o driver
 *    SQLite roda só no Node do servidor.
 *  - O perfil do Chromium (cookies, cache, localStorage…) nunca fica na pasta de dados.
 */
import os from 'node:os'
import path from 'node:path'
import { canonico, PORTA_DEV_PADRAO, PORTA_STABLE, pastaLegadaPadrao, resolverAmbiente } from '../../server/ambiente'

export type ModoDesktop = 'stable' | 'development'

export function modoDesktop(env: NodeJS.ProcessEnv, empacotado: boolean): ModoDesktop {
  const pedido = (env.RICKOS_ENV ?? '').trim()
  if (pedido === 'stable' || pedido === 'development') return pedido
  if (pedido) throw new Error(`RICKOS_ENV="${pedido}" não vale para o app desktop (use stable ou development).`)
  return empacotado ? 'stable' : 'development'
}

/** Pasta do perfil do Chromium: separada da pasta de dados e por ambiente. */
export function pastaDoPerfil(modo: ModoDesktop, env: NodeJS.ProcessEnv, cwd = process.cwd(), home = os.homedir()): string {
  const explicito = (env.RICKOS_ELECTRON_PROFILE ?? '').trim()
  const perfil = explicito
    ? explicito
    : modo === 'stable'
      ? process.platform === 'darwin'
        ? path.join(home, 'Library', 'Application Support', 'rickOS Desktop')
        : path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'rickos-desktop')
      : path.join(cwd, '.rickos-dev', 'electron-perfil')
  if (!path.isAbsolute(perfil)) throw new Error(`RICKOS_ELECTRON_PROFILE precisa ser absoluto: ${perfil}`)
  const p = canonico(perfil)
  const proibidas = [pastaLegadaPadrao(home), env.RICKOS_DATA_DIR].filter((x): x is string => !!x).map(canonico)
  for (const d of proibidas)
    if (p === d || p.startsWith(d + path.sep) || d.startsWith(p + path.sep)) throw new Error(`O perfil do Electron (${perfil}) não pode ficar na pasta de dados (${d}) nem contê-la.`)
  return perfil
}

/** URL do servidor que este modo usa. */
export function urlDoServidor(modo: ModoDesktop, env: NodeJS.ProcessEnv): string {
  const explicita = env.RICKOS_SERVER_URL?.replace(/\/+$/, '')
  if (explicita) return explicita
  const porta = env.RICKOS_PORT ? Number(env.RICKOS_PORT) : modo === 'stable' ? PORTA_STABLE : PORTA_DEV_PADRAO
  return `http://127.0.0.1:${porta}`
}

/** Pasta onde está o access.key do servidor LOCAL deste modo (só a chave é lida, nunca dados). */
export function pastaDaChave(modo: ModoDesktop, env: NodeJS.ProcessEnv, cwd = process.cwd()): string {
  if (modo === 'stable') return env.RICKOS_DATA_DIR || pastaLegadaPadrao()
  return resolverAmbiente({ ...env, RICKOS_ENV: 'development' }, cwd).dataDir
}

export interface Saude {
  ok?: boolean
  channels?: number
  ambiente?: string
  schema?: number
  persistencia?: string
}

/** `ausente`: nada respondeu na URL (em Development o app espera o servidor subir; nos outros casos é erro final). */
export type Decisao = { tipo: 'conectar'; url: string } | { tipo: 'erro'; motivo: string; ausente?: boolean }

/**
 * O que fazer com o servidor. `sondar` devolve o JSON do /api/health ou null (nada respondendo).
 * Um servidor só é aceito se se identifica como do MESMO ambiente e com a persistência íntegra.
 */
export async function decidirServidor(modo: ModoDesktop, env: NodeJS.ProcessEnv, sondar: (url: string) => Promise<Saude | null>): Promise<Decisao> {
  const url = urlDoServidor(modo, env)
  const s = await sondar(url)
  if (s && s.ok && typeof s.channels === 'number') {
    if (s.ambiente !== modo)
      return { tipo: 'erro', motivo: `O servidor em ${url} se identifica como "${s.ambiente ?? 'versão antiga, sem ambiente'}", não como ${modo}. Por segurança o app não o usa.` }
    if (s.persistencia && s.persistencia !== 'ok') return { tipo: 'erro', motivo: `O servidor ${modo} em ${url} está com a persistência interrompida; veja os logs dele antes de continuar.` }
    return { tipo: 'conectar', url }
  }
  if (s) return { tipo: 'erro', motivo: `Algo em ${url} respondeu, mas não é um servidor do rickOS.` }
  const comoIniciar = modo === 'stable' ? 'Inicie-o (ver docs/operacao/stable.md)' : 'Use `npm run dev` (sobe servidor, Vite e app) ou `npm run dev:web` antes'
  return { tipo: 'erro', ausente: true, motivo: `O servidor ${modo} não está rodando em ${url}. ${comoIniciar}; o app nunca abre o banco por conta própria.` }
}

// ── Políticas da janela (puras, testáveis) ────────────────────────────────────

/** Permissões do Chromium que a interface usa. Todo o resto (câmera, microfone, geolocalização, MIDI…) é negado. */
const PERMISSOES_DA_INTERFACE = new Set(['clipboard-sanitized-write', 'fullscreen'])

/** `url` é da mesma origem que a interface? (URL inválida = não) */
export function mesmaOrigem(url: string | undefined, uiUrl: string): boolean {
  try {
    return !!url && new URL(url).origin === new URL(uiUrl).origin
  } catch {
    return false
  }
}

/** Uma permissão pedida por `origem` pode ser concedida? Só as da lista e só para a própria interface. */
export function permissaoPermitida(permissao: string, origem: string | undefined, uiUrl: string): boolean {
  return PERMISSOES_DA_INTERFACE.has(permissao) && mesmaOrigem(origem, uiUrl)
}

/** Links que podem ir para o navegador/app do sistema: só http(s) e mailto (nada de file:, smb:, javascript:, esquemas de apps). */
export function urlExternaPermitida(url: unknown): url is string {
  if (typeof url !== 'string' || url.length > 8192) return false
  try {
    const u = new URL(url)
    return u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'mailto:'
  } catch {
    return false
  }
}
