import type { Rule, ScheduledJob } from '../../shared/automacoes'
import { conexao, gravarAgora, tx, type Conexao } from '../database/sql'

/**
 * Persistência das automações (tabelas `rules` e `scheduled_jobs`, donas do módulo `automacoes`).
 * Movido de server/database/queries.ts sem mudança de comportamento (Fase 4, Piloto B).
 */

function getOne<T>(db: Conexao, sql: string, params: (string | number | null)[] = []): T | null {
  return db.one<T>(sql, params)
}

function getAll<T>(db: Conexao, sql: string, params: (string | number | null)[] = []): T[] {
  return db.all<T>(sql, params)
}

function run(db: Conexao, sql: string, params: (string | number | null)[] = []): void {
  gravarAgora(db, sql, params)
}

/** rowid do último INSERT (a camada o guarda: o export do sql.js ao gravar o zeraria). */
function lastInsertId(db: Conexao): number {
  return db.ultimoId
}

export async function getRules(): Promise<Rule[]> {
  const db = await conexao()
  return getAll<Rule>(db, 'SELECT * FROM rules ORDER BY id ASC')
}
export async function createRule(type: string, params: string): Promise<Rule> {
  const db = await conexao()
  run(db, 'INSERT INTO rules (type, enabled, params, createdAt) VALUES (?, 1, ?, ?)', [type, params, new Date().toISOString()])
  return getOne<Rule>(db, 'SELECT * FROM rules WHERE id = ?', [lastInsertId(db)])!
}
export async function updateRule(id: number, enabled: number, params: string): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE rules SET enabled = ?, params = ? WHERE id = ?', [enabled, params, id])
}
export async function setRuleFired(id: number, at: string): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE rules SET lastFiredAt = ? WHERE id = ?', [at, id])
}
export async function deleteRule(id: number): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM rules WHERE id = ?', [id])
}

export async function getScheduledJobs(): Promise<ScheduledJob[]> {
  const db = await conexao()
  return getAll<ScheduledJob>(db, 'SELECT * FROM scheduled_jobs ORDER BY id ASC')
}
export async function createScheduledJob(name: string, prompt: string, hour: number): Promise<ScheduledJob> {
  const db = await conexao()
  run(db, 'INSERT INTO scheduled_jobs (name, prompt, hour, enabled, createdAt) VALUES (?, ?, ?, 1, ?)', [name, prompt, hour, new Date().toISOString()])
  return getOne<ScheduledJob>(db, 'SELECT * FROM scheduled_jobs WHERE id = ?', [lastInsertId(db)])!
}
export async function updateScheduledJob(id: number, name: string, prompt: string, hour: number, enabled: number): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE scheduled_jobs SET name = ?, prompt = ?, hour = ?, enabled = ? WHERE id = ?', [name, prompt, hour, enabled, id])
}
export async function setJobRan(id: number, at: string): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE scheduled_jobs SET lastRunAt = ? WHERE id = ?', [at, id])
}
/**
 * Reivindicação atômica e persistida de um agendamento (um UPDATE condicional): só uma chamada ganha, mesmo com dois
 * disparos ao mesmo tempo. Normal: ligado, sem execução em curso e com o último dia local ANTERIOR a `dia` (relógio ou
 * fuso para trás não abre um dia novo). `forcar` (pedido explícito do usuário): ignora o dia e o ligado, nunca a
 * execução em curso. Devolve se ganhou.
 */
export async function reivindicarAgendado(id: number, dia: string, agoraIso: string, forcar = false): Promise<boolean> {
  const db = await conexao()
  const r = gravarAgora(
    db,
    `UPDATE scheduled_jobs SET lastRunAt = ?, estado = 'reivindicado', estadoEm = ?
      WHERE id = ? AND (estado IS NULL OR estado NOT IN ('reivindicado', 'em-execucao'))
        AND (? = 1 OR (enabled = 1 AND (lastRunAt IS NULL OR substr(lastRunAt, 1, 10) < ?)))`,
    [dia, agoraIso, id, forcar ? 1 : 0, dia]
  )
  return r.changes === 1
}
/** Muda o estado da execução reivindicada (em-execucao → sucesso | falha). `sucesso` também grava o último sucesso. */
export async function marcarAgendado(id: number, estado: 'em-execucao' | 'sucesso' | 'falha', agoraIso: string, erro: string | null = null): Promise<void> {
  const db = await conexao()
  gravarAgora(
    db,
    `UPDATE scheduled_jobs SET estado = ?, estadoEm = ?, ultimoErro = ?, ultimoSucessoEm = CASE WHEN ? = 'sucesso' THEN ? ELSE ultimoSucessoEm END WHERE id = ?`,
    [estado, agoraIso, erro, estado, agoraIso, id]
  )
}
/**
 * Depois de uma queda: `reivindicado` (a chamada não começou) volta a poder rodar (`nao-executado`, sem o dia
 * marcado); `em-execucao` (a chamada pode ter acontecido) vira `desconhecido` e não é repetido sozinho. Numa
 * transação: cada agendamento muda de estado uma vez, então o aviso não se repete no boot seguinte.
 */
export async function recuperarInterrompidos(agoraIso: string): Promise<{ naoExecutados: string[]; desconhecidos: string[] }> {
  return tx((db) => {
    const nomes = (estado: string): string[] => db.all<{ name: string }>('SELECT name FROM scheduled_jobs WHERE estado = ? ORDER BY id', [estado]).map((j) => j.name)
    const naoExecutados = nomes('reivindicado')
    const desconhecidos = nomes('em-execucao')
    db.run("UPDATE scheduled_jobs SET estado = 'nao-executado', estadoEm = ?, lastRunAt = NULL WHERE estado = 'reivindicado'", [agoraIso])
    db.run("UPDATE scheduled_jobs SET estado = 'desconhecido', estadoEm = ?, ultimoErro = 'interrompido: o servidor parou durante a chamada' WHERE estado = 'em-execucao'", [agoraIso])
    return { naoExecutados, desconhecidos }
  })
}
export async function deleteScheduledJob(id: number): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM scheduled_jobs WHERE id = ?', [id])
}
