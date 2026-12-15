import crypto from 'crypto'
import type { BancoSql as Database, ValorSql as SqlValue } from '../bancoSql'

/**
 * Reparação de órfãos de integridade referencial (registros cujo pai já não existe porque as FKs ficaram
 * desligadas depois do primeiro export do sql.js até 2026-11-29). DETERMINÍSTICO e TRANSACIONAL, sem IA.
 *
 * Nada vem de IDs fixos: tudo é derivado do `PRAGMA foreign_key_check` do banco no momento da execução.
 * Para cada registro violador:
 *   - alguma FK violada é ON DELETE CASCADE → excluir (é o que a exclusão do pai deveria ter feito);
 *   - só FKs SET NULL violadas e o registro ainda pertence a um tópico/projeto existente → anular as colunas;
 *   - qualquer outro caso (NO ACTION, SET NULL sem dono válido, FK composta, pai que existe) → para e pede
 *     decisão humana; nada é alterado.
 * Antes de qualquer alteração, todas as linhas afetadas vão inteiras para o arquivo de recuperação.
 * Depois, dentro da transação: foreign_key_check precisa dar zero, e a comparação linha a linha do banco
 * inteiro precisa mostrar EXATAMENTE as exclusões e anulações planejadas (nenhuma cascata inesperada,
 * nenhum outro registro alterado). Senão, ROLLBACK.
 */

export const FORMATO_RECUPERACAO = 'rickos-recuperacao-orfaos'
export const VERSAO_RECUPERACAO = 1

type Linha = Record<string, SqlValue>
export interface FkInfo {
  id: number
  coluna: string
  pai: string
  colunaPai: string
  onDelete: string
}
export interface Violacao {
  tabela: string
  rowid: number
  pai: string
  fk: number
}
export type Acao = { tipo: 'excluir' } | { tipo: 'anular'; colunas: string[] }
export interface RegistroAfetado {
  tabela: string
  rowid: number
  acao: Acao
  /** violacao: listado pelo foreign_key_check; cascata: filho de um registro que será excluído (ON DELETE). */
  origem: 'violacao' | 'cascata'
  /** para cascata: o registro que o arrasta (tabela#rowid). */
  via?: string
  /** FKs violadas por este registro: coluna → pai (ação declarada). */
  violadas: { coluna: string; pai: string; onDelete: string; valor: SqlValue }[]
}
export interface Plano {
  violacoes: number
  registros: RegistroAfetado[]
  /** pais ausentes distintos por tabela-pai (contagem, sem conteúdo). */
  paisAusentes: Record<string, number>
  /** problemas que exigem decisão humana (plano não executável). */
  bloqueios: string[]
  /**
   * sha do plano: (tabela, rowid, ação, hash do CONTEÚDO da linha) de cada registro afetado — o que foi
   * aprovado na simulação. Muda se mudar o conjunto, a ação ou o conteúdo de um registro afetado. Mudanças em
   * registros NÃO afetados não mudam o sha (nem são tocadas pela reparação).
   */
  sha: string
  /** sha só da estrutura (tabela, rowid, ação), sem conteúdo: o formato da primeira simulação (d87af5c0…). */
  shaEstrutural: string
}
export interface Grupo {
  filho: string
  coluna: string
  pai: string
  onDelete: string
  violacoes: number
  registros: number
  paisAusentes: number
  acao: string
}

const q = (s: string): string => `"${s.replace(/"/g, '""')}"`
const sha = (s: string | Uint8Array): string => crypto.createHash('sha256').update(s).digest('hex')

function rows(db: Database, sql: string, params: SqlValue[] = []): Linha[] {
  const st = db.prepare(sql)
  try {
    st.bind(params)
    const out: Linha[] = []
    while (st.step()) out.push(st.getAsObject() as Linha)
    return out
  } finally {
    st.free()
  }
}

export function tabelas(db: Database): string[] {
  return rows(db, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").map((r) => String(r.name))
}

export function fks(db: Database, tabela: string): FkInfo[] {
  const r = rows(db, `PRAGMA foreign_key_list(${q(tabela)})`)
  const porId = new Map<number, Linha[]>()
  for (const x of r) porId.set(Number(x.id), [...(porId.get(Number(x.id)) ?? []), x])
  return [...porId.entries()].map(([id, xs]) => ({ id, coluna: xs.length === 1 ? String(xs[0].from) : '', pai: String(xs[0].table), colunaPai: xs.length === 1 ? String(xs[0].to ?? 'rowid') : '', onDelete: String(xs[0].on_delete) }))
}

export function violacoes(db: Database): Violacao[] {
  return rows(db, 'PRAGMA foreign_key_check').map((r) => ({ tabela: String(r.table), rowid: Number(r.rowid), pai: String(r.parent), fk: Number(r.fkid) }))
}

const valorCanonico = (v: SqlValue): unknown => (v instanceof Uint8Array ? { b64: Buffer.from(v).toString('base64') } : v)
const shaLinha = (l: Linha | null): string => sha(JSON.stringify(Object.entries(l ?? {}).map(([k, v]) => [k, valorCanonico(v)])))
const existe = (db: Database, tabela: string, coluna: string, valor: SqlValue): boolean => rows(db, `SELECT 1 AS x FROM ${q(tabela)} WHERE ${q(coluna)} = ? LIMIT 1`, [valor]).length > 0
const linha = (db: Database, tabela: string, rowid: number): Linha | null => rows(db, `SELECT * FROM ${q(tabela)} WHERE rowid = ?`, [rowid])[0] ?? null

/** Donos que tornam um registro "ativo": tópico de estudo ou projeto que ainda existe. */
const DONOS: { coluna: string; tabela: string }[] = [
  { coluna: 'topicId', tabela: 'study_topics' },
  { coluna: 'projectId', tabela: 'projects' }
]

export function planejar(db: Database): Plano {
  const vs = violacoes(db)
  const bloqueios: string[] = []
  const fkCache = new Map<string, FkInfo[]>()
  const fkDe = (t: string): FkInfo[] => fkCache.get(t) ?? (fkCache.set(t, fks(db, t)), fkCache.get(t)!)
  const porRegistro = new Map<string, { tabela: string; rowid: number; vs: Violacao[] }>()
  for (const v of vs) {
    const k = `${v.tabela}#${v.rowid}`
    porRegistro.set(k, { tabela: v.tabela, rowid: v.rowid, vs: [...(porRegistro.get(k)?.vs ?? []), v] })
  }
  const ausentes = new Map<string, Set<string>>()
  const registros: RegistroAfetado[] = []
  for (const { tabela, rowid, vs: vr } of porRegistro.values()) {
    const l = linha(db, tabela, rowid)
    if (!l) {
      bloqueios.push(`${tabela}#${rowid}: listado pelo foreign_key_check mas não encontrado`)
      continue
    }
    const violadas: RegistroAfetado['violadas'] = []
    for (const v of vr) {
      const f = fkDe(tabela).find((x) => x.id === v.fk)
      if (!f || !f.coluna) {
        bloqueios.push(`${tabela}#${rowid}: FK ${v.fk} composta ou desconhecida`)
        continue
      }
      const valor = l[f.coluna]
      // conferência independente do check: o pai realmente não existe
      if (valor == null || existe(db, f.pai, f.colunaPai, valor)) {
        bloqueios.push(`${tabela}#${rowid}: ${f.coluna} aponta para ${f.pai} existente (ou nulo); não é órfão`)
        continue
      }
      violadas.push({ coluna: f.coluna, pai: f.pai, onDelete: f.onDelete, valor })
      ausentes.set(f.pai, (ausentes.get(f.pai) ?? new Set()).add(String(valor)))
    }
    if (violadas.length !== vr.length) continue
    const colunasViolaveis = new Set(violadas.map((x) => x.coluna))
    // dono válido = coluna de dono que NÃO está entre as violadas e aponta para um pai existente
    const donoValido = DONOS.some((d) => d.coluna in l && l[d.coluna] != null && !colunasViolaveis.has(d.coluna) && existe(db, d.tabela, 'id', l[d.coluna]))
    let acao: Acao | null = null
    if (violadas.some((x) => x.onDelete === 'CASCADE')) {
      if (donoValido) bloqueios.push(`${tabela}#${rowid}: seria excluído por CASCADE, mas pertence a um tópico/projeto existente — decisão humana`)
      else acao = { tipo: 'excluir' }
    } else if (violadas.every((x) => x.onDelete === 'SET NULL')) {
      if (donoValido) acao = { tipo: 'anular', colunas: violadas.map((x) => x.coluna) }
      else bloqueios.push(`${tabela}#${rowid}: SET NULL sem tópico/projeto válido — decisão humana`)
    } else bloqueios.push(`${tabela}#${rowid}: ação ${violadas.map((x) => x.onDelete).join('/')} exige decisão humana`)
    if (acao) registros.push({ tabela, rowid, acao, origem: 'violacao', violadas })
  }
  cascata(db, registros, bloqueios, fkDe)
  registros.sort((a, b) => a.tabela.localeCompare(b.tabela) || a.rowid - b.rowid)
  const canon = registros.map((r) => [r.tabela, r.rowid, r.acao.tipo, r.acao.tipo === 'anular' ? r.acao.colunas : []])
  const conteudo = registros.map((r, i) => [...canon[i], shaLinha(linha(db, r.tabela, r.rowid))])
  return { violacoes: vs.length, registros, paisAusentes: Object.fromEntries([...ausentes].map(([t, s]) => [t, s.size]).sort()), bloqueios, sha: sha(JSON.stringify(conteudo)), shaEstrutural: sha(JSON.stringify(canon)) }
}

/**
 * Fecho da cascata: excluir um registro órfão dispara as ações ON DELETE declaradas nos filhos dele (que não
 * são violadores: o pai deles existe). Eles entram no plano explicitamente — CASCADE → excluir, SET NULL →
 * anular — e passam pela mesma conferência de dono: filho de tópico/projeto existente exige decisão humana.
 */
function cascata(db: Database, registros: RegistroAfetado[], bloqueios: string[], fkDe: (t: string) => FkInfo[]): void {
  const chave = (t: string, id: number): string => `${t}#${id}`
  const noPlano = new Map(registros.map((r) => [chave(r.tabela, r.rowid), r]))
  const todas = tabelas(db)
  const fila = registros.filter((r) => r.acao.tipo === 'excluir')
  while (fila.length) {
    const pai = fila.shift()!
    const lp = linha(db, pai.tabela, pai.rowid)
    if (!lp) continue
    for (const t of todas)
      for (const f of fkDe(t).filter((x) => x.pai === pai.tabela && x.coluna)) {
        const valor = lp[f.colunaPai] ?? (f.colunaPai === 'rowid' ? pai.rowid : null)
        if (valor == null) continue
        for (const r of rows(db, `SELECT rowid AS __rowid, * FROM ${q(t)} WHERE ${q(f.coluna)} = ?`, [valor])) {
          const id = Number(r.__rowid)
          const k = chave(t, id)
          const ja = noPlano.get(k)
          if (ja?.acao.tipo === 'excluir') continue
          const dono = DONOS.find((d) => d.coluna in r && r[d.coluna] != null && existe(db, d.tabela, 'id', r[d.coluna]))
          if (f.onDelete === 'CASCADE') {
            if (dono) {
              bloqueios.push(`${k}: a cascata de ${chave(pai.tabela, pai.rowid)} o excluiria, mas pertence a ${dono.tabela} existente — decisão humana`)
              continue
            }
            const novo: RegistroAfetado = { tabela: t, rowid: id, acao: { tipo: 'excluir' }, origem: 'cascata', via: chave(pai.tabela, pai.rowid), violadas: [] }
            if (ja) registros.splice(registros.indexOf(ja), 1)
            registros.push(novo)
            noPlano.set(k, novo)
            fila.push(novo)
          } else if (f.onDelete === 'SET NULL') {
            if (ja?.acao.tipo === 'anular') {
              if (!ja.acao.colunas.includes(f.coluna)) ja.acao.colunas.push(f.coluna)
              continue
            }
            const novo: RegistroAfetado = { tabela: t, rowid: id, acao: { tipo: 'anular', colunas: [f.coluna] }, origem: 'cascata', via: chave(pai.tabela, pai.rowid), violadas: [] }
            registros.push(novo)
            noPlano.set(k, novo)
          } else bloqueios.push(`${k}: referencia ${chave(pai.tabela, pai.rowid)} com ON DELETE ${f.onDelete} — decisão humana`)
        }
      }
  }
}

/** Agrupamento para o relatório (sem conteúdo): por FK violada. */
export function grupos(db: Database, p: Plano): Grupo[] {
  const vs = violacoes(db)
  const g = new Map<string, Grupo & { regs: Set<number>; pais: Set<string> }>()
  const fkCache = new Map<string, FkInfo[]>()
  for (const v of vs) {
    const f = (fkCache.get(v.tabela) ?? (fkCache.set(v.tabela, fks(db, v.tabela)), fkCache.get(v.tabela)!)).find((x) => x.id === v.fk)!
    const k = `${v.tabela}.${f.coluna}`
    const reg = p.registros.find((r) => r.tabela === v.tabela && r.rowid === v.rowid)
    const acao = !reg ? 'bloqueado' : reg.acao.tipo === 'excluir' ? 'excluir' : 'anular'
    const x = g.get(k) ?? { filho: v.tabela, coluna: f.coluna, pai: f.pai, onDelete: f.onDelete, violacoes: 0, registros: 0, paisAusentes: 0, acao, regs: new Set(), pais: new Set() }
    x.violacoes++
    x.regs.add(v.rowid)
    x.pais.add(String(linha(db, v.tabela, v.rowid)?.[f.coluna]))
    if (x.acao !== acao) x.acao = 'misto'
    g.set(k, x)
  }
  return [...g.values()].map(({ regs, pais, ...x }) => ({ ...x, registros: regs.size, paisAusentes: pais.size })).sort((a, b) => b.violacoes - a.violacoes || a.filho.localeCompare(b.filho))
}

// ── fotografia linha a linha (para provar que nada além do planejado mudou) ──

export function fotografia(db: Database): Map<string, Map<number, string>> {
  const out = new Map<string, Map<number, string>>()
  for (const t of tabelas(db)) {
    const m = new Map<number, string>()
    const st = db.prepare(`SELECT rowid AS __rowid, * FROM ${q(t)}`)
    try {
      while (st.step()) {
        const r = st.getAsObject() as Linha
        const id = Number(r.__rowid)
        delete r.__rowid
        m.set(id, shaLinha(r))
      }
    } finally {
      st.free()
    }
    out.set(t, m)
  }
  return out
}

export function diferencas(antes: Map<string, Map<number, string>>, depois: Map<string, Map<number, string>>): { excluidos: string[]; alterados: string[]; inseridos: string[] } {
  const excluidos: string[] = []
  const alterados: string[] = []
  const inseridos: string[] = []
  for (const [t, a] of antes) {
    const d = depois.get(t) ?? new Map()
    for (const [id, h] of a) {
      if (!d.has(id)) excluidos.push(`${t}#${id}`)
      else if (d.get(id) !== h) alterados.push(`${t}#${id}`)
    }
    for (const id of d.keys()) if (!a.has(id)) inseridos.push(`${t}#${id}`)
  }
  for (const t of depois.keys()) if (!antes.has(t)) inseridos.push(`${t}#*`)
  return { excluidos: excluidos.sort(), alterados: alterados.sort(), inseridos: inseridos.sort() }
}

// ── arquivo de recuperação ──

export interface Recuperacao {
  formato: typeof FORMATO_RECUPERACAO
  versao: number
  criadoEm: string
  origem: { arquivo: string; sha256: string }
  planoSha: string
  registros: { tabela: string; rowid: number; acao: Acao; linha: Record<string, unknown> }[]
  /** sha256 do JSON canônico de `registros` (verificável sem confiar no resto do arquivo). */
  registrosSha256: string
}

export function montarRecuperacao(db: Database, p: Plano, origem: { arquivo: string; sha256: string }, agora: string): Recuperacao {
  const registros = p.registros.map((r) => ({ tabela: r.tabela, rowid: r.rowid, acao: r.acao, linha: Object.fromEntries(Object.entries(linha(db, r.tabela, r.rowid) ?? {}).map(([k, v]) => [k, valorCanonico(v)])) }))
  return { formato: FORMATO_RECUPERACAO, versao: VERSAO_RECUPERACAO, criadoEm: agora, origem, planoSha: p.sha, registros, registrosSha256: sha(JSON.stringify(registros)) }
}

export function verificarRecuperacao(r: Recuperacao, p: Plano): string[] {
  const erros: string[] = []
  if (r.formato !== FORMATO_RECUPERACAO) erros.push('formato desconhecido')
  if (sha(JSON.stringify(r.registros)) !== r.registrosSha256) erros.push('hash dos registros não confere')
  if (r.planoSha !== p.sha) erros.push('o arquivo é de outro plano')
  for (const x of p.registros) if (!r.registros.some((y) => y.tabela === x.tabela && y.rowid === x.rowid && Object.keys(y.linha).length > 0)) erros.push(`${x.tabela}#${x.rowid} ausente do arquivo`)
  return erros
}

// ── execução (sempre transacional; grava só se aplicar) ──

/** Filhos antes dos pais entre as tabelas afetadas (evita cascatas sobre linhas que já seriam excluídas). */
function ordemDeExclusao(db: Database, ts: string[]): string[] {
  const set = new Set(ts)
  const dependeDe = new Map(ts.map((t) => [t, fks(db, t).map((f) => f.pai).filter((p) => set.has(p) && p !== t)]))
  const out: string[] = []
  const visit = (t: string, pilha = new Set<string>()): void => {
    if (out.includes(t) || pilha.has(t)) return
    pilha.add(t)
    // quem depende de t (filho) sai antes de t
    for (const [f, pais] of dependeDe) if (pais.includes(t)) visit(f, pilha)
    out.push(t)
  }
  for (const t of [...ts].sort()) visit(t)
  return out
}

export interface Resultado {
  aplicado: boolean
  violacoesAntes: number
  violacoesDepois: number
  excluidos: number
  anulados: number
  efeitosInesperados: string[]
  contagens: Record<string, { antes: number; depois: number }>
}

/**
 * Executa o plano numa transação. Confere fk_check = 0 e que a diferença do banco inteiro é exatamente o
 * planejado; `aplicar = false` termina em ROLLBACK (simulação: nada muda, nem em memória).
 */
export function executar(db: Database, p: Plano, aplicar: boolean): Resultado {
  if (p.bloqueios.length) throw new Error(`plano com ${p.bloqueios.length} bloqueio(s) que exigem decisão humana`)
  db.run('PRAGMA foreign_keys = ON')
  const antes = fotografia(db)
  const violacoesAntes = violacoes(db).length
  const contagem = (t: string): number => Number(rows(db, `SELECT COUNT(*) AS n FROM ${q(t)}`)[0].n)
  const afetadas = [...new Set(p.registros.map((r) => r.tabela))].sort()
  const contagensAntes = Object.fromEntries(afetadas.map((t) => [t, contagem(t)]))
  db.run('BEGIN')
  let ok = false
  try {
    for (const r of p.registros) if (r.acao.tipo === 'anular') db.run(`UPDATE ${q(r.tabela)} SET ${r.acao.colunas.map((c) => `${q(c)} = NULL`).join(', ')} WHERE rowid = ?`, [r.rowid])
    for (const t of ordemDeExclusao(db, afetadas)) for (const r of p.registros.filter((x) => x.tabela === t && x.acao.tipo === 'excluir')) db.run(`DELETE FROM ${q(t)} WHERE rowid = ?`, [r.rowid])
    const violacoesDepois = violacoes(db).length
    const dif = diferencas(antes, fotografia(db))
    const esperadosExcluidos = p.registros.filter((r) => r.acao.tipo === 'excluir').map((r) => `${r.tabela}#${r.rowid}`).sort()
    const esperadosAlterados = p.registros.filter((r) => r.acao.tipo === 'anular').map((r) => `${r.tabela}#${r.rowid}`).sort()
    const inesperados = [
      ...dif.excluidos.filter((x) => !esperadosExcluidos.includes(x)).map((x) => `excluído sem estar no plano: ${x}`),
      ...dif.alterados.filter((x) => !esperadosAlterados.includes(x)).map((x) => `alterado sem estar no plano: ${x}`),
      ...dif.inseridos.map((x) => `inserido: ${x}`),
      ...esperadosExcluidos.filter((x) => !dif.excluidos.includes(x)).map((x) => `planejado e não excluído: ${x}`),
      ...esperadosAlterados.filter((x) => !dif.alterados.includes(x)).map((x) => `planejado e não alterado: ${x}`)
    ]
    const contagens = Object.fromEntries(afetadas.map((t) => [t, { antes: contagensAntes[t], depois: contagem(t) }]))
    const res: Resultado = { aplicado: false, violacoesAntes, violacoesDepois, excluidos: dif.excluidos.length, anulados: dif.alterados.length, efeitosInesperados: inesperados, contagens }
    if (violacoesDepois !== 0 || inesperados.length) return res
    if (aplicar) {
      db.run('COMMIT')
      ok = true
      return { ...res, aplicado: true }
    }
    return res
  } finally {
    if (!ok) db.run('ROLLBACK')
  }
}
