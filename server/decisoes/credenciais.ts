import fs from 'node:fs'
import path from 'node:path'
import { EVENTOS_DE_HOOK } from '../../shared/decisoes/adaptadores'
import type { ConfiguracaoDaCentral } from '../../shared/decisoes/contrato'
import { dataDir, getConfig } from '../config'
import { arquivoDoToken, emitirToken, exigirChamadaLocal, revogarToken, tokenDe } from '../seguranca'
import type { Motor } from '../../shared/decisoes/modelo'
import { instanciaLocal } from './observacao'

/**
 * Credenciais e arquivos que agentes EXTERNOS usam (Fase 6B.9), tudo dentro de `<dados>/hooks/` (0700/0600):
 *   observacao.key   token de observação (hooks)          agente.key   token de agente (CLI de decisões)
 *   central.json     URL, instância e caminhos dos tokens rickos-observacao.mjs / rickos-decisoes.mjs (cópias)
 *
 * Nada é instalado em configuração de agente: a resposta traz o trecho de hooks de PROJETO para você colar
 * (`.claude/settings.local.json`, `.codex/hooks.json`). Só deste computador.
 */

const SCRIPTS = ['rickos-observacao.mjs', 'rickos-decisoes.mjs'] as const
const pastaHooks = (): string => path.join(dataDir(), 'hooks')
export const arquivoDaCentral = (): string => path.join(pastaHooks(), 'central.json')

function urlDoServidor(): string {
  const cfg = getConfig()
  const host = cfg.host === '0.0.0.0' || cfg.host === '::' ? '127.0.0.1' : cfg.host
  return `http://${host}:${cfg.port}`
}

/** Fonte dos scripts: o repositório (dev) ou a cópia ao lado do servidor compilado; null se este build não tem. */
function fonteDoScript(nome: string): string | null {
  for (const base of [path.resolve(__dirname, '../../scripts/decisoes'), path.resolve(__dirname, '../scripts/decisoes'), path.resolve(process.cwd(), 'scripts/decisoes')]) {
    const f = path.join(base, nome)
    if (fs.existsSync(f)) return f
  }
  return null
}

/** Marca do comando dos hooks da Central (reconhece entradas nossas ao instalar/remover num projeto). */
export const MARCA_DO_HOOK = 'rickos-observacao.mjs'

export interface EntradaDeHook {
  matcher?: string
  hooks?: { type: string; command: string; timeout?: number }[]
}

/** Hooks de projeto da Central para um motor: um comando por evento observado. */
export function hooksDaCentral(motor: Motor): Record<string, EntradaDeHook[]> {
  const comando = `node ${JSON.stringify(path.join(pastaHooks(), MARCA_DO_HOOK))} --motor ${motor} --config ${JSON.stringify(arquivoDaCentral())}`
  return Object.fromEntries(EVENTOS_DE_HOOK[motor].map((e) => [e, [{ hooks: [{ type: 'command', command: comando, timeout: 5 }] }]]))
}

export async function ativarCredenciais(): Promise<ConfiguracaoDaCentral> {
  exigirChamadaLocal('credenciais da Central de Decisões')
  const dir = pastaHooks()
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  if (!tokenDe('observacao')) emitirToken('observacao')
  if (!tokenDe('agente')) emitirToken('agente')
  for (const s of SCRIPTS) {
    const fonte = fonteDoScript(s)
    if (!fonte) {
      if (s === 'rickos-observacao.mjs') throw new Error(`script ${s} não encontrado junto do servidor`)
      continue
    }
    fs.writeFileSync(path.join(dir, s), fs.readFileSync(fonte), { mode: 0o755 })
  }
  const config = arquivoDaCentral()
  const tmp = `${config}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify({ url: urlDoServidor(), instancia: await instanciaLocal(), token: arquivoDoToken('observacao'), tokenAgente: arquivoDoToken('agente') }, null, 2) + '\n', { mode: 0o600 })
  fs.renameSync(tmp, config)
  const trecho = (motor: Motor): string => JSON.stringify({ hooks: hooksDaCentral(motor) }, null, 2)
  return {
    config,
    cli: `node ${JSON.stringify(path.join(dir, 'rickos-decisoes.mjs'))} --config ${JSON.stringify(config)}`,
    trechoClaude: trecho('claude'),
    trechoCodex: trecho('codex')
  }
}

/** Revoga os dois tokens e apaga a configuração e as cópias dos scripts. Hooks já colados passam a não enviar nada. */
export function revogarCredenciais(): void {
  exigirChamadaLocal('credenciais da Central de Decisões')
  revogarToken('observacao')
  revogarToken('agente')
  for (const f of [arquivoDaCentral(), ...SCRIPTS.map((s) => path.join(pastaHooks(), s))]) fs.rmSync(f, { force: true })
}

export function credenciaisAtivas(): boolean {
  return !!tokenDe('observacao') && !!tokenDe('agente') && fs.existsSync(arquivoDaCentral())
}
