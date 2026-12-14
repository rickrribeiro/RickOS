import type { BancoSql } from '../database/bancoSql'
import { detectPaymentMethod, INVESTMENT_GROUPS } from '../../shared/finance'

/**
 * Passos das migrações centrais antigas que usam regras de Finanças (detecção da forma de pagamento, grupos padrão
 * de investimento). Movidos de server/database/db.ts sem mudança: db.ts os executa pelo número, e o manifesto do
 * módulo os entrega (a plataforma de banco não importa o domínio).
 */

/** v31 — Transações: forma de pagamento (preenche as existentes pela descrição). */
export function preencherFormaDePagamento(db: BancoSql): void {
  try { db.run('ALTER TABLE transactions ADD COLUMN paymentMethod TEXT;') } catch { /* exists */ }
  try {
    const sel = db.prepare('SELECT id, description FROM transactions WHERE paymentMethod IS NULL')
    const rows: { id: number; description: string | null }[] = []
    while (sel.step()) rows.push(sel.getAsObject() as unknown as { id: number; description: string | null })
    sel.free()
    const upd = db.prepare('UPDATE transactions SET paymentMethod = ? WHERE id = ?')
    for (const r of rows) {
      const pm = detectPaymentMethod(r.description)
      if (pm) upd.run([pm, r.id])
    }
    upd.free()
  } catch { /* tabela ausente */ }
}

/** v32 — Transações: desfaz "depósito" detectado em nome de loja (regra mais estrita). */
export function desfazerDepositoEmLoja(db: BancoSql): void {
  try {
    const sel = db.prepare("SELECT id, description FROM transactions WHERE paymentMethod = 'deposito' AND externalId IS NULL")
    const ids: number[] = []
    while (sel.step()) {
      const r = sel.getAsObject() as unknown as { id: number; description: string | null }
      if (detectPaymentMethod(r.description) !== 'deposito') ids.push(r.id)
    }
    sel.free()
    for (const id of ids) db.run('UPDATE transactions SET paymentMethod = NULL WHERE id = ?', [id])
  } catch { /* tabela ausente */ }
}

/** v41 — Investimentos: grupos dinâmicos (padrão + criados pelo usuário) e grupo escolhido por investimento. */
export function gruposDeInvestimento(db: BancoSql): void {
  try {
    db.run(`CREATE TABLE IF NOT EXISTS investment_groups (
      key TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      icon TEXT NOT NULL DEFAULT '📦',
      sortOrder INTEGER NOT NULL DEFAULT 0,
      builtin INTEGER NOT NULL DEFAULT 0
    );`)
  } catch { /* exists */ }
  INVESTMENT_GROUPS.forEach((g, i) => {
    const stmt = db.prepare('INSERT OR IGNORE INTO investment_groups (key, label, icon, sortOrder, builtin) VALUES (?, ?, ?, ?, 1)')
    stmt.run([g.id, g.label, g.icon, g.id === 'outros' ? 1000 : (i + 1) * 10])
    stmt.free()
  })
  try {
    db.run('ALTER TABLE investments ADD COLUMN groupKey TEXT')
  } catch { /* exists */ }
}
