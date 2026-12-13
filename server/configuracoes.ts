import { conexao, gravarAgora } from './database/sql'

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
