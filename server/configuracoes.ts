import { conexao, gravarAgora, tx, type Conexao } from './database/sql'
import { LEGACY_PREFIX, SENSITIVE_KEYS } from './services/secrets'

/**
 * Configurações chave-valor (tabela `settings`, dona: plataforma:servidor). API pública da plataforma: módulos
 * leem e gravam as próprias chaves por aqui, sem passar pelo hub `queries.ts` (que só reexporta).
 */
export async function getSetting(key: string): Promise<string | null> {
  const db = await conexao()
  const row = db.one<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key])
  return row ? row.value : null
}

export async function setSetting(key: string, value: string): Promise<void> {
  const db = await conexao()
  gravarAgora(
    db,
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, value]
  )
}

/** Várias chaves que formam um estado só (ex.: "última sincronização" + "último erro"): gravam juntas ou nada. */
export async function setSettings(entries: Record<string, string>): Promise<void> {
  await tx((db) => {
    for (const [key, value] of Object.entries(entries))
      db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, value])
  })
}

export async function getAllSettings(): Promise<Record<string, string>> {
  const db = await conexao()
  const rows = db.all<{ key: string; value: string }>('SELECT key, value FROM settings')
  const out: Record<string, string> = {}
  for (const r of rows) out[r.key] = r.value
  return out
}

/**
 * Apaga uma chave DENTRO da transação de quem chama: para o módulo dono da chave incluir a limpeza num tudo-ou-nada
 * dele (ex.: o reset do importado de Finanças apaga `finance_default_account` junto com as tabelas).
 */
export function apagarConfiguracaoNaTransacao(c: Conexao, key: string): void {
  c.run('DELETE FROM settings WHERE key = ?', [key])
}

/**
 * Values still encrypted by the old Electron build (`enc:` + OS keychain), as
 * `{ key: base64 }`. Only the desktop app can decrypt them (safeStorage); it then
 * saves the plaintext back through `settings:set`, which re-encrypts with AES.
 */
export async function legacySecrets(): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  for (const key of SENSITIVE_KEYS) {
    const v = await getSetting(key)
    if (v && v.startsWith(LEGACY_PREFIX)) out[key] = v.slice(LEGACY_PREFIX.length)
  }
  return out
}
