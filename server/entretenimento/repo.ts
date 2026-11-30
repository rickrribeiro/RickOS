import crypto from 'crypto'
import type { Database } from 'sql.js'
import {
  NOTA_CADASTRO,
  NOTA_IMPORTACAO,
  NOTAS_DE_REGISTRO,
  PROGRESSO_VAZIO,
  SITUACOES_LANCAMENTO,
  STATUS_EXTERNO,
  STATUS_PESSOAL,
  TIPOS_CONSUMO,
  TIPOS_HISTORICO_CONSUMO,
  TIPOS_LANCAMENTO,
  TIPOS_OBRA,
  avancar,
  chaveLancamento,
  compararLancamentos,
  dataComPrecisao,
  diffProgresso,
  emDia,
  eventoDoPasso,
  numeroDoCapitulo,
  normalizarProgresso,
  passosDoTipo,
  progressoAoConcluir,
  progressoDoNovoCiclo,
  soAjuste,
  statusAoProgredir,
  transicaoDeStatus,
  type Ciclo,
  type DetalheObra,
  type EventoHistorico,
  type FiltroHistorico,
  type FranquiaInput,
  type LancamentoInput,
  type ObraInput,
  type DesfechoConsulta,
  type Evento,
  type Franquia,
  type IdsExternos,
  type Lancamento,
  type Obra,
  type ObraResumo,
  type PaginaHistorico,
  type Passo,
  type Progresso,
  type ResultadoCiclo,
  type ResultadoProgresso,
  type SituacaoLancamento,
  type StatusExterno,
  type StatusPessoal,
  type TipoEvento,
  type TipoLancamento,
  type TipoObra
} from '../../shared/entretenimento'
import { calcularEstatisticas, type Estatisticas } from '../../shared/entretenimentoHistorico'
import { getDb, saveDb } from '../database/db'
import { tt } from '../i18n'

export type { DetalheObra, EventoHistorico, FiltroHistorico, FranquiaInput, LancamentoInput, ObraInput, PaginaHistorico }

/**
 * Repositório do Entretenimento (tabelas `ent_*`). Toda escrita é uma transação síncrona + save.
 * NENHUMA função daqui chama IA: cadastro, edição e progresso são 100% locais.
 */

// ── SQL ──────────────────────────────────────────────────────────────────────

type P = (string | number | null)[]
type Row = Record<string, unknown>

export function all<T = Row>(db: Database, sql: string, params: P = []): T[] {
  const st = db.prepare(sql)
  try {
    st.bind(params as never)
    const out: T[] = []
    while (st.step()) out.push(st.getAsObject() as T)
    return out
  } finally {
    st.free()
  }
}
export const one = <T = Row>(db: Database, sql: string, params: P = []): T | null => all<T>(db, sql, params)[0] ?? null
export function exec(db: Database, sql: string, params: P = []): void {
  const st = db.prepare(sql)
  try {
    st.run(params as never)
  } finally {
    st.free()
  }
}
export const lastId = (db: Database): number => Number(one<{ id: number }>(db, 'SELECT last_insert_rowid() AS id')?.id ?? 0)

/** Transação + save (exportada para o Radar, que grava consulta, fatos e novidades juntos). */
export async function tx<T>(fn: (db: Database) => T): Promise<T> {
  const db = await getDb()
  db.run('BEGIN')
  try {
    const r = fn(db)
    db.run('COMMIT')
    saveDb()
    return r
  } catch (e) {
    try {
      db.run('ROLLBACK')
    } catch {
      /* nada a desfazer */
    }
    throw e
  }
}
const read = async <T>(fn: (db: Database) => T): Promise<T> => fn(await getDb())
/** Leitura sem transação (exportada para o Radar). */
export const ler = read

/** Relógio substituível nos testes. */
let relogio = (): Date => new Date()
export function definirRelogio(fn: (() => Date) | null): void {
  relogio = fn ?? ((): Date => new Date())
}
export const agora = (): string => relogio().toISOString()

const jparse = <T>(s: unknown, fb: T): T => {
  if (typeof s !== 'string' || !s) return fb
  try {
    return JSON.parse(s) as T
  } catch {
    return fb
  }
}

export class EntError extends Error {
  constructor(
    message: string,
    readonly code: 'not_found' | 'invalid' = 'invalid'
  ) {
    super(message)
  }
}

// ── Validação ────────────────────────────────────────────────────────────────

const oneOf = <T extends string>(list: readonly T[], v: unknown): T | null => (list.includes(v as T) ? (v as T) : null)

function texto(v: unknown, max: number): string | null {
  if (v == null) return null
  const s = String(v).trim()
  return s ? s.slice(0, max) : null
}
function titulo(v: unknown): string {
  const s = texto(v, 200)
  if (!s) throw new EntError(tt('ent.erro.tituloObrigatorio'))
  return s
}
function lista(v: unknown, max = 20, tam = 120): string[] {
  if (!Array.isArray(v)) return []
  const out: string[] = []
  const vistos = new Set<string>()
  for (const x of v) {
    const s = texto(x, tam)
    if (!s || vistos.has(s.toLowerCase())) continue
    vistos.add(s.toLowerCase())
    out.push(s)
    if (out.length >= max) break
  }
  return out
}
function nota(v: unknown): number | null {
  if (v == null || v === '' || v === 0) return null
  const n = Math.round(Number(v))
  if (!Number.isFinite(n) || n < 1 || n > 5) throw new EntError(tt('ent.erro.notaInvalida'))
  return n
}
function ano(v: unknown): number | null {
  if (v == null || v === '') return null
  const n = Math.round(Number(v))
  return Number.isFinite(n) && n >= 1850 && n <= 2100 ? n : null
}
/** Link: só http(s). */
export function url(v: unknown): string | null {
  const s = texto(v, 1000)
  if (!s) return null
  try {
    const u = new URL(s)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null
  } catch {
    return null
  }
}
function idsExternos(v: unknown): IdsExternos {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const out: IdsExternos = {}
  for (const k of ['anilist', 'mal', 'tmdb', 'tvmaze'] as const) {
    const n = Number(o[k])
    if (Number.isInteger(n) && n > 0) out[k] = n
  }
  for (const k of ['imdb', 'mangadex', 'openlibrary'] as const) {
    const s = texto(o[k], 80)
    if (s && /^[A-Za-z0-9_\-/]+$/.test(s)) out[k] = s
  }
  return out
}
const idValido = (v: unknown): number => {
  const n = Number(v)
  if (!Number.isInteger(n) || n <= 0) throw new EntError(tt('ent.erro.idInvalido'))
  return n
}

// ── Mapeamento ───────────────────────────────────────────────────────────────

function aFranquia(r: Row): Franquia {
  return {
    id: Number(r.id),
    titulo: String(r.title),
    titulosAlternativos: jparse(r.altTitles, []),
    notas: (r.notes as string) ?? null,
    favorito: !!r.favorite,
    capa: (r.cover as string) ?? null,
    criadoEm: String(r.createdAt),
    atualizadoEm: String(r.updatedAt)
  }
}

function aObra(r: Row): Obra {
  return {
    id: Number(r.id),
    franquiaId: r.franchiseId == null ? null : Number(r.franchiseId),
    tipo: r.kind as TipoObra,
    titulo: String(r.title),
    titulosAlternativos: jparse(r.altTitles, []),
    ano: r.year == null ? null : Number(r.year),
    generos: jparse(r.genres, []),
    autor: (r.author as string) ?? null,
    status: r.status as StatusPessoal,
    statusExterno: r.externalStatus as StatusExterno,
    nota: r.rating == null ? null : Number(r.rating),
    favorito: !!r.favorite,
    prioridade: Number(r.priority ?? 0),
    monitorar: !!r.monitor,
    interesseContinuacao: !!r.wantsSequels,
    linkContinuar: (r.continueUrl as string) ?? null,
    notas: (r.notes as string) ?? null,
    capa: (r.cover as string) ?? null,
    idsExternos: jparse(r.externalIds, {}),
    radarVerificadoEm: (r.radarCheckedAt as string) ?? null,
    radarDesfecho: (r.radarOutcome as DesfechoConsulta) ?? null,
    criadoEm: String(r.createdAt),
    atualizadoEm: String(r.updatedAt)
  }
}

function aCiclo(r: Row, tipo: TipoObra): Ciclo {
  return {
    id: Number(r.id),
    obraId: Number(r.workId),
    numero: Number(r.number),
    iniciadoEm: String(r.startedAt),
    terminadoEm: (r.endedAt as string) ?? null,
    resultado: (r.outcome as ResultadoCiclo) ?? null,
    progresso: normalizarProgresso(tipo, jparse<Partial<Progresso>>(r.progress, {}))
  }
}

function aLancamento(r: Row): Lancamento {
  return {
    id: Number(r.id),
    obraId: Number(r.workId),
    tipo: r.kind as TipoLancamento,
    situacao: r.state as SituacaoLancamento,
    titulo: (r.title as string) ?? null,
    temporada: r.season == null ? null : Number(r.season),
    episodio: r.episode == null ? null : Number(r.episode),
    episodioAbsoluto: r.episodeAbs == null ? null : Number(r.episodeAbs),
    capituloNum: r.chapterNum == null ? null : Number(r.chapterNum),
    data: (r.date as string) ?? null,
    precisao: (r.datePrecision as Lancamento['precisao']) ?? 'desconhecida',
    fontes: jparse(r.sources, []),
    origem: r.origin === 'ia' ? 'ia' : 'manual',
    chave: String(r.dedupKey),
    criadoEm: String(r.createdAt),
    atualizadoEm: String(r.updatedAt)
  }
}

function aEvento(r: Row): Evento {
  return {
    id: Number(r.id),
    obraId: Number(r.workId),
    cicloId: r.cycleId == null ? null : Number(r.cycleId),
    em: String(r.at),
    tipo: r.kind as TipoEvento,
    antes: jparse(r.before, null),
    depois: jparse(r.after, null),
    nota: (r.note as string) ?? null
  }
}

// ── Leituras internas (dentro de transação) ──────────────────────────────────

function obraRow(db: Database, id: number): Obra {
  const r = one(db, 'SELECT * FROM ent_works WHERE id = ?', [id])
  if (!r) throw new EntError(tt('ent.erro.obraNaoEncontrada'), 'not_found')
  return aObra(r)
}
function cicloAtivo(db: Database, o: Obra): Ciclo | null {
  const r = one(db, 'SELECT * FROM ent_cycles WHERE workId = ? AND endedAt IS NULL ORDER BY number DESC LIMIT 1', [o.id])
  return r ? aCiclo(r, o.tipo) : null
}
function ultimoCiclo(db: Database, o: Obra): Ciclo | null {
  const r = one(db, 'SELECT * FROM ent_cycles WHERE workId = ? ORDER BY number DESC LIMIT 1', [o.id])
  return r ? aCiclo(r, o.tipo) : null
}

/** Nota aplicada a todo evento gravado enquanto vale (o cadastro marca os seus com NOTA_CADASTRO). */
let notaDosEventos: string | null = null

function evento(db: Database, obraId: number, cicloId: number | null, tipo: TipoEvento, antes: unknown, depois: unknown, quando = agora(), nota: string | null = notaDosEventos): void {
  exec(db, 'INSERT INTO ent_events (workId, cycleId, at, kind, before, after, note) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    obraId,
    cicloId,
    quando,
    tipo,
    antes == null ? null : JSON.stringify(antes),
    depois == null ? null : JSON.stringify(depois),
    nota
  ])
}
const tocar = (db: Database, id: number): void => exec(db, 'UPDATE ent_works SET updatedAt = ? WHERE id = ?', [agora(), id])

function abrirCiclo(db: Database, o: Obra, progresso: Progresso = PROGRESSO_VAZIO): Ciclo {
  const n = Number(one<{ n: number }>(db, 'SELECT COALESCE(MAX(number), 0) AS n FROM ent_cycles WHERE workId = ?', [o.id])?.n ?? 0) + 1
  exec(db, 'INSERT INTO ent_cycles (workId, number, startedAt, progress) VALUES (?, ?, ?, ?)', [o.id, n, agora(), JSON.stringify(progresso)])
  const id = lastId(db)
  evento(db, o.id, id, 'ciclo_iniciado', null, { numero: n })
  return { id, obraId: o.id, numero: n, iniciadoEm: agora(), terminadoEm: null, resultado: null, progresso }
}

function fecharCiclo(db: Database, o: Obra, c: Ciclo, resultado: ResultadoCiclo): void {
  exec(db, 'UPDATE ent_cycles SET endedAt = ?, outcome = ? WHERE id = ?', [agora(), resultado, c.id])
  const tipo: TipoEvento = resultado === 'concluido' ? 'ciclo_concluido' : resultado === 'abandonado' ? 'ciclo_abandonado' : 'ciclo_interrompido'
  evento(db, o.id, c.id, tipo, null, { numero: c.numero })
}

function gravarProgresso(db: Database, c: Ciclo, p: Progresso): void {
  exec(db, 'UPDATE ent_cycles SET progress = ? WHERE id = ?', [JSON.stringify(p), c.id])
}

/** Aplica a mudança de status com as transições de ciclo (e o "assistido" do filme ao concluir). */
function aplicarStatus(db: Database, o: Obra, novo: StatusPessoal): void {
  if (novo === o.status) return
  exec(db, 'UPDATE ent_works SET status = ?, updatedAt = ? WHERE id = ?', [novo, agora(), o.id])
  evento(db, o.id, cicloAtivo(db, o)?.id ?? null, 'status', { status: o.status }, { status: novo })
  const ativo = cicloAtivo(db, o)
  const tr = transicaoDeStatus(novo, !!ativo)
  let c = ativo
  if (tr.abrir) c = abrirCiclo(db, o, progressoDoNovoCiclo(o.tipo, ultimoCiclo(db, o)?.progresso))
  if (tr.fechar && c) {
    // concluir completa o que dá para saber (filme assistido; livro na última página / 100%)
    const fim = novo === 'concluido' ? progressoAoConcluir(o.tipo, c.progresso) : null
    const d = fim && diffProgresso(c.progresso, fim)
    if (fim && d) {
      gravarProgresso(db, c, fim)
      evento(db, o.id, c.id, o.tipo === 'filme' ? 'filme_assistido' : 'progresso', d.antes, d.depois)
    }
    fecharCiclo(db, o, c, tr.fechar)
  }
}

// ── Franquias ────────────────────────────────────────────────────────────────


export const listarFranquias = (): Promise<Franquia[]> => read((db) => all(db, 'SELECT * FROM ent_franchises ORDER BY title COLLATE NOCASE').map(aFranquia))

export function criarFranquia(input: FranquiaInput): Promise<Franquia> {
  return tx((db) => criarFranquiaSync(db, input))
}

/** Criação dentro de uma transação já aberta (usada também pela importação). */
export function criarFranquiaSync(db: Database, input: FranquiaInput): Franquia {
  {
    const t = agora()
    exec(db, 'INSERT INTO ent_franchises (title, altTitles, notes, favorite, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)', [
      titulo(input.titulo),
      JSON.stringify(lista(input.titulosAlternativos)),
      texto(input.notas, 5000),
      input.favorito ? 1 : 0,
      t,
      t
    ])
    return aFranquia(one(db, 'SELECT * FROM ent_franchises WHERE id = ?', [lastId(db)])!)
  }
}

export function atualizarFranquia(id: number, patch: Partial<FranquiaInput>): Promise<Franquia> {
  return tx((db) => {
    const r = one(db, 'SELECT * FROM ent_franchises WHERE id = ?', [idValido(id)])
    if (!r) throw new EntError(tt('ent.erro.franquiaNaoEncontrada'), 'not_found')
    const f = aFranquia(r)
    exec(db, 'UPDATE ent_franchises SET title = ?, altTitles = ?, notes = ?, favorite = ?, updatedAt = ? WHERE id = ?', [
      patch.titulo !== undefined ? titulo(patch.titulo) : f.titulo,
      JSON.stringify(patch.titulosAlternativos !== undefined ? lista(patch.titulosAlternativos) : f.titulosAlternativos),
      patch.notas !== undefined ? texto(patch.notas, 5000) : f.notas,
      patch.favorito !== undefined ? (patch.favorito ? 1 : 0) : f.favorito ? 1 : 0,
      agora(),
      f.id
    ])
    return aFranquia(one(db, 'SELECT * FROM ent_franchises WHERE id = ?', [f.id])!)
  })
}

/** Exclui a franquia; as obras ficam, soltas (explícito, não depende de FK ligada). Devolve a capa que ficou sem dono. */
export function excluirFranquia(id: number): Promise<string | null> {
  return tx((db) => {
    const capa = (one<{ cover: string | null }>(db, 'SELECT cover FROM ent_franchises WHERE id = ?', [idValido(id)])?.cover as string | null) ?? null
    exec(db, 'UPDATE ent_works SET franchiseId = NULL WHERE franchiseId = ?', [id])
    exec(db, 'DELETE FROM ent_franchises WHERE id = ?', [id])
    return capa
  })
}

// ── Obras ────────────────────────────────────────────────────────────────────


function franquiaExistente(db: Database, v: unknown): number | null {
  if (v == null || v === '') return null
  const id = idValido(v)
  if (!one(db, 'SELECT id FROM ent_franchises WHERE id = ?', [id])) throw new EntError(tt('ent.erro.franquiaNaoEncontrada'), 'not_found')
  return id
}

export function criarObra(input: ObraInput): Promise<ObraResumo> {
  return tx((db) => criarObraSync(db, input, NOTA_CADASTRO)).then(obterResumo)
}

/**
 * Criação dentro de uma transação já aberta. `notaEventos` marca os eventos gerados (cadastro ou
 * importação): o progresso informado é registro, nunca consumo. Devolve o id.
 */
export function criarObraSync(db: Database, input: ObraInput, notaEventos: string): number {
  {
    const tipo = oneOf(TIPOS_OBRA, input.tipo)
    if (!tipo) throw new EntError(tt('ent.erro.tipoInvalido'))
    const status = input.status == null ? 'quero' : oneOf(STATUS_PESSOAL, input.status)
    if (!status) throw new EntError(tt('ent.erro.statusInvalido'))
    const t = agora()
    exec(
      db,
      `INSERT INTO ent_works (franchiseId, kind, title, altTitles, year, genres, author, status, externalStatus, rating, favorite, priority, monitor,
        wantsSequels, continueUrl, notes, externalIds, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, 'quero', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        // livros não têm franquia nesta versão
        tipo === 'livro' ? null : franquiaExistente(db, input.franquiaId),
        tipo,
        titulo(input.titulo),
        JSON.stringify(lista(input.titulosAlternativos)),
        ano(input.ano),
        JSON.stringify(lista(input.generos, 12, 40)),
        tipo === 'livro' ? texto(input.autor, 200) : null,
        oneOf(STATUS_EXTERNO, input.statusExterno) ?? 'desconhecido',
        nota(input.nota),
        input.favorito ? 1 : 0,
        Math.min(2, Math.max(0, Math.round(Number(input.prioridade) || 0))),
        // livros não têm monitoramento nesta versão
        tipo === 'livro' ? 0 : input.monitorar === false ? 0 : 1,
        input.interesseContinuacao ? 1 : 0,
        url(input.linkContinuar),
        texto(input.notas, 10_000),
        JSON.stringify(idsExternos(input.idsExternos)),
        t,
        t
      ]
    )
    const o = obraRow(db, lastId(db))
    const p = input.progresso ? normalizarProgresso(tipo, input.progresso) : null
    // o que se informa ao cadastrar/importar é registro, não consumo: os eventos levam a nota
    notaDosEventos = notaEventos
    try {
      // status inicial com as mesmas transições de uma mudança (abre/fecha ciclo)
      if (p && status !== 'quero') {
        const c = abrirCiclo(db, o, p)
        if (diffProgresso(PROGRESSO_VAZIO, p)) evento(db, o.id, c.id, 'progresso', null, p)
      }
      aplicarStatus(db, o, status)
    } finally {
      notaDosEventos = null
    }
    return o.id
  }
}

/** Progresso/status vindos de importação numa obra sem ciclo (mesmas transições do cadastro, nota de importação). */
export function registrarProgressoImportado(db: Database, id: number, p: Progresso, status: StatusPessoal): void {
  const o = obraRow(db, id)
  notaDosEventos = NOTA_IMPORTACAO
  try {
    const c = abrirCiclo(db, o, p)
    if (diffProgresso(PROGRESSO_VAZIO, p)) evento(db, o.id, c.id, 'progresso', null, p)
    aplicarStatus(db, obraRow(db, id), status)
  } finally {
    notaDosEventos = null
  }
}

const CAMPOS_OBRA: Record<string, (db: Database, v: unknown, o: Obra) => [string, string | number | null]> = {
  titulo: (_db, v) => ['title', titulo(v)],
  franquiaId: (db, v, o) => ['franchiseId', o.tipo === 'livro' ? null : franquiaExistente(db, v)],
  titulosAlternativos: (_db, v) => ['altTitles', JSON.stringify(lista(v))],
  ano: (_db, v) => ['year', ano(v)],
  generos: (_db, v) => ['genres', JSON.stringify(lista(v, 12, 40))],
  autor: (_db, v, o) => ['author', o.tipo === 'livro' ? texto(v, 200) : null],
  statusExterno: (_db, v) => {
    const s = oneOf(STATUS_EXTERNO, v)
    if (!s) throw new EntError(tt('ent.erro.statusInvalido'))
    return ['externalStatus', s]
  },
  nota: (_db, v) => ['rating', nota(v)],
  favorito: (_db, v) => ['favorite', v ? 1 : 0],
  prioridade: (_db, v) => ['priority', Math.min(2, Math.max(0, Math.round(Number(v) || 0)))],
  monitorar: (_db, v, o) => ['monitor', o.tipo !== 'livro' && v ? 1 : 0],
  interesseContinuacao: (_db, v) => ['wantsSequels', v ? 1 : 0],
  linkContinuar: (_db, v) => ['continueUrl', url(v)],
  notas: (_db, v) => ['notes', texto(v, 10_000)],
  idsExternos: (_db, v) => ['externalIds', JSON.stringify(idsExternos(v))]
}

/** Edita metadados e, se vier `status`, aplica a transição (ciclos + eventos). O tipo não muda (o progresso depende dele). */
export function atualizarObra(id: number, patch: Partial<Omit<ObraInput, 'tipo' | 'progresso'>>): Promise<ObraResumo> {
  return tx((db) => {
    const o = obraRow(db, idValido(id))
    const sets: string[] = []
    const vals: P = []
    for (const [k, fn] of Object.entries(CAMPOS_OBRA)) {
      if (!(k in patch)) continue
      const [col, v] = fn(db, (patch as Record<string, unknown>)[k], o)
      sets.push(`${col} = ?`)
      vals.push(v)
    }
    if (sets.length) exec(db, `UPDATE ent_works SET ${sets.join(', ')}, updatedAt = ? WHERE id = ?`, [...vals, agora(), o.id])
    if (patch.status !== undefined) {
      const s = oneOf(STATUS_PESSOAL, patch.status)
      if (!s) throw new EntError(tt('ent.erro.statusInvalido'))
      aplicarStatus(db, obraRow(db, o.id), s)
    }
    return o.id
  }).then(obterResumo)
}

/** Exclui a obra com ciclos, eventos, lançamentos e novidades. Devolve a capa que ficou sem dono. */
export function excluirObra(id: number): Promise<string | null> {
  return tx((db) => {
    const capa = (one<{ cover: string | null }>(db, 'SELECT cover FROM ent_works WHERE id = ?', [idValido(id)])?.cover as string | null) ?? null
    // explícito: não depende de as FKs estarem ligadas nesta conexão
    for (const t of ['ent_news', 'ent_releases', 'ent_events', 'ent_cycles']) exec(db, `DELETE FROM ${t} WHERE workId = ?`, [id])
    exec(db, 'DELETE FROM ent_works WHERE id = ?', [id])
    return capa
  })
}

// ── Progresso ────────────────────────────────────────────────────────────────

/** Ciclo onde o progresso vai: o ativo; senão (correção) o último; senão um novo. */
function cicloParaProgresso(db: Database, o: Obra, correcao: boolean): Ciclo {
  return cicloAtivo(db, o) ?? (correcao ? ultimoCiclo(db, o) : null) ?? abrirCiclo(db, o)
}

/** Progredir numa obra "quero"/"pausada" a coloca em andamento. */
function statusPorProgresso(db: Database, o: Obra): void {
  const novo = statusAoProgredir(o.status)
  if (novo !== o.status) aplicarStatus(db, o, novo)
}

/**
 * Define o progresso (edição direta). `correcao` = ajuste de um registro errado: vira evento
 * 'correcao' (não conta como consumo) e pode corrigir o último ciclo já fechado.
 */
export function definirProgresso(id: number, entrada: Partial<Progresso>, opts: { correcao?: boolean } = {}): Promise<ResultadoProgresso> {
  return comDesfazer(id, (db, o) => {
    const correcao = !!opts.correcao
    const c = cicloParaProgresso(db, o, correcao)
    const novo = normalizarProgresso(o.tipo, entrada)
    const d = diffProgresso(c.progresso, novo)
    // mudar só a unidade ou o total de páginas é ajuste, não leitura
    const ajuste = correcao || (!!d && soAjuste(d.depois))
    if (d) {
      gravarProgresso(db, c, novo)
      evento(db, o.id, c.id, ajuste ? 'correcao' : 'progresso', d.antes, d.depois)
      tocar(db, o.id)
    }
    if (!ajuste) statusPorProgresso(db, obraRow(db, o.id))
  })
}

/** Um clique: +1 episódio/capítulo/página, nova temporada, concluir temporada, filme assistido. */
export function avancarProgresso(id: number, passo: Passo): Promise<ResultadoProgresso> {
  return comDesfazer(id, (db, o) => {
    if (!passosDoTipo(o.tipo).includes(passo)) throw new EntError(tt('ent.erro.passoInvalido'))
    const c = cicloParaProgresso(db, o, false)
    if (passo === 'capitulo' && c.progresso.capitulo != null && numeroDoCapitulo(c.progresso.capitulo) == null) throw new EntError(tt('ent.erro.capituloEspecial'))
    const novo = avancar(o.tipo, c.progresso, passo)
    const d = diffProgresso(c.progresso, novo)
    if (d) {
      gravarProgresso(db, c, novo)
      evento(db, o.id, c.id, eventoDoPasso(passo), d.antes, d.depois)
      tocar(db, o.id)
    }
    const atual = obraRow(db, o.id)
    // assistir um filme é concluí-lo
    if (passo === 'assistido') aplicarStatus(db, atual, 'concluido')
    else statusPorProgresso(db, atual)
  })
}

// ── Desfazer (atualização acidental de progresso) ────────────────────────────
//
// Antes da mudança, fotografa os ciclos e o status da obra e o último evento. Desfazer apaga os
// eventos criados por ESSA ação (o clique acidental não foi consumo: o histórico continua fiel) e
// restaura ciclos e status. Só vale se nenhum evento veio depois (outra aba, outro dispositivo,
// outra requisição), se as datas dos ciclos não foram editadas (invalidarDesfazer) e por pouco
// tempo. Edição de metadados posterior (nota, título…) não é tocada.

interface Foto {
  obraId: number
  /** Último evento da obra antes da ação (0 = nenhum). */
  antes: number
  /** Último evento criado pela ação. */
  depois: number
  ciclos: { id: number; progress: string; endedAt: string | null; outcome: string | null }[]
  status: string
  atualizadoEm: string
  /** "Atualizado em" logo depois da ação: se mudou desde então, outra edição veio depois e fica. */
  atualizadoDepois: string
  expira: number
}
const DESFAZER_MS = 10 * 60_000
const desfazeres = new Map<string, Foto>()
/** Esquece os "desfazer" pendentes de uma obra (alguém mudou algo que o snapshot restauraria). */
function invalidarDesfazer(obraId: number): void {
  for (const [k, f] of desfazeres) if (f.obraId === obraId) desfazeres.delete(k)
}
const ultimoEvento = (db: Database, obraId: number): number => Number(one<{ n: number }>(db, 'SELECT COALESCE(MAX(id), 0) AS n FROM ent_events WHERE workId = ?', [obraId])?.n ?? 0)

async function comDesfazer(id: number, fn: (db: Database, o: Obra) => void): Promise<ResultadoProgresso> {
  const token = await tx((db) => {
    const o = obraRow(db, idValido(id))
    const antes = ultimoEvento(db, o.id)
    const ciclos = all<Foto['ciclos'][number]>(db, 'SELECT id, progress, endedAt, outcome FROM ent_cycles WHERE workId = ?', [o.id])
    fn(db, o)
    const depois = ultimoEvento(db, o.id)
    if (depois === antes) return null // nada mudou: nada a desfazer
    const agoraMs = relogio().getTime()
    for (const [k, f] of desfazeres) if (f.expira < agoraMs) desfazeres.delete(k)
    const t = crypto.randomUUID()
    const atualizadoDepois = String(one<{ u: string }>(db, 'SELECT updatedAt AS u FROM ent_works WHERE id = ?', [o.id])?.u ?? '')
    desfazeres.set(t, { obraId: o.id, antes, depois, ciclos, status: o.status, atualizadoEm: o.atualizadoEm, atualizadoDepois, expira: agoraMs + DESFAZER_MS })
    return t
  })
  return { obra: await obterResumo(id), desfazer: token }
}

export function desfazer(token: string): Promise<ObraResumo> {
  return tx((db) => {
    const f = desfazeres.get(String(token))
    if (!f || f.expira < relogio().getTime()) throw new EntError(tt('ent.erro.desfazerExpirado'))
    if (ultimoEvento(db, f.obraId) !== f.depois) throw new EntError(tt('ent.erro.desfazerTarde'))
    exec(db, 'DELETE FROM ent_events WHERE workId = ? AND id > ?', [f.obraId, f.antes])
    const ids = f.ciclos.map((c) => c.id)
    exec(db, `DELETE FROM ent_cycles WHERE workId = ?${ids.length ? ` AND id NOT IN (${ids.map(() => '?').join(',')})` : ''}`, [f.obraId, ...ids])
    for (const c of f.ciclos) exec(db, 'UPDATE ent_cycles SET progress = ?, endedAt = ?, outcome = ? WHERE id = ?', [c.progress, c.endedAt, c.outcome, c.id])
    // o status só muda por evento (e não houve evento depois); o "atualizado em" volta só se
    // ninguém editou a obra desde a ação (senão a edição posterior continua sendo a última)
    exec(db, 'UPDATE ent_works SET status = ?, updatedAt = CASE WHEN updatedAt = ? THEN ? ELSE updatedAt END WHERE id = ?', [f.status, f.atualizadoDepois, f.atualizadoEm, f.obraId])
    desfazeres.delete(String(token))
    return f.obraId
  }).then(obterResumo)
}

/**
 * Reassistir/reler: abre um ciclo novo (progresso zerado) e põe a obra em andamento.
 * Um ciclo ainda ativo é fechado como "interrompido"; nada do histórico é apagado.
 */
export function novoCiclo(id: number): Promise<ObraResumo> {
  return tx((db) => {
    const o = obraRow(db, idValido(id))
    const ativo = cicloAtivo(db, o)
    if (ativo) fecharCiclo(db, o, ativo, 'interrompido')
    abrirCiclo(db, o, progressoDoNovoCiclo(o.tipo, ultimoCiclo(db, o)?.progresso))
    if (o.status !== 'andamento') {
      exec(db, 'UPDATE ent_works SET status = ?, updatedAt = ? WHERE id = ?', ['andamento', agora(), o.id])
      evento(db, o.id, cicloAtivo(db, o)?.id ?? null, 'status', { status: o.status }, { status: 'andamento' })
    }
    tocar(db, o.id)
    return o.id
  }).then(obterResumo)
}

/** Data/hora ISO válida e não no futuro (1 dia de folga para fusos). */
function dataDoCiclo(v: unknown): string {
  const t = typeof v === 'string' ? Date.parse(v) : NaN
  if (!Number.isFinite(t) || t < Date.parse('1900-01-01') || t > relogio().getTime() + 86_400_000) throw new EntError(tt('ent.erro.dataInvalida'))
  return new Date(t).toISOString()
}

/**
 * Corrige as datas conhecidas de um ciclo (início; fim, só de ciclo já encerrado). Não é consumo:
 * grava um evento 'ciclo_datas' (só aparece em "todas as atividades"). Invalida o "desfazer" pendente da obra (ele restauraria as datas antigas).
 */
export function editarCiclo(cicloId: number, datas: { iniciadoEm?: string; terminadoEm?: string }): Promise<ObraResumo> {
  return tx((db) => {
    const r = one(db, 'SELECT * FROM ent_cycles WHERE id = ?', [idValido(cicloId)])
    if (!r) throw new EntError(tt('ent.erro.cicloNaoEncontrado'), 'not_found')
    const inicio = datas.iniciadoEm !== undefined ? dataDoCiclo(datas.iniciadoEm) : String(r.startedAt)
    let fim = (r.endedAt as string) ?? null
    if (datas.terminadoEm !== undefined) {
      if (!fim) throw new EntError(tt('ent.erro.cicloAtivoSemFim'))
      fim = dataDoCiclo(datas.terminadoEm)
    }
    if (fim && fim < inicio) throw new EntError(tt('ent.erro.datasForaDeOrdem'))
    exec(db, 'UPDATE ent_cycles SET startedAt = ?, endedAt = ? WHERE id = ?', [inicio, fim, Number(r.id)])
    // registro da correção (atividade, não consumo): também marca que as datas passaram a ser conhecidas
    evento(db, Number(r.workId), Number(r.id), 'ciclo_datas', { iniciadoEm: r.startedAt, terminadoEm: r.endedAt ?? null }, { iniciadoEm: inicio, terminadoEm: fim, numero: Number(r.number) })
    invalidarDesfazer(Number(r.workId))
    return Number(r.workId)
  }).then(obterResumo)
}

// ── Lançamentos conhecidos (informação externa) ──────────────────────────────


const intOuNull = (v: unknown): number | null => {
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isInteger(n) && n >= 0 && n <= 100_000 ? n : null
}
const numOuNull = (v: unknown): number | null => {
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 && n <= 100_000 ? n : null
}

/** Lançamento validado (o mesmo validador serve para o que vem da IA). Lança se tipo/situação forem inválidos. */
export function validarLancamento(input: LancamentoInput): Omit<Lancamento, 'id' | 'obraId' | 'origem' | 'criadoEm' | 'atualizadoEm'> {
  const tipo = oneOf(TIPOS_LANCAMENTO, input.tipo)
  const situacao = oneOf(SITUACOES_LANCAMENTO, input.situacao)
  if (!tipo || !situacao) throw new EntError(tt('ent.erro.lancamentoInvalido'))
  const { data, precisao } = dataComPrecisao(input.data, input.precisao)
  const base = {
    tipo,
    situacao,
    titulo: texto(input.titulo, 200),
    temporada: intOuNull(input.temporada),
    episodio: intOuNull(input.episodio),
    episodioAbsoluto: intOuNull(input.episodioAbsoluto),
    capituloNum: numOuNull(input.capituloNum),
    data,
    precisao,
    fontes: (input.fontes ?? []).map(url).filter((u): u is string => !!u).slice(0, 8)
  }
  if (!base.titulo && base.temporada == null && base.episodio == null && base.episodioAbsoluto == null && base.capituloNum == null) throw new EntError(tt('ent.erro.lancamentoInvalido'))
  return { ...base, chave: chaveLancamento(base) }
}

/**
 * Registra (ou atualiza, pela chave de deduplicação) um lançamento conhecido. Idempotente:
 * o mesmo fato duas vezes não duplica; "anunciado" vira "lançado", nunca o contrário.
 */
export function registrarLancamento(obraId: number, input: LancamentoInput, origem: 'manual' | 'ia' = 'manual'): Promise<Lancamento> {
  return tx((db) => registrarLancamentoSync(db, obraId, input, origem))
}

export function registrarLancamentoSync(db: Database, obraId: number, input: LancamentoInput, origem: 'manual' | 'ia'): Lancamento {
  const o = obraRow(db, idValido(obraId))
  const l = validarLancamento(input)
  const t = agora()
  const existente = one(db, 'SELECT * FROM ent_releases WHERE workId = ? AND dedupKey = ?', [o.id, l.chave])
  if (existente) {
    const e = aLancamento(existente)
    const situacao: SituacaoLancamento = e.situacao === 'lancado' ? 'lancado' : l.situacao
    const fontes = [...new Set([...e.fontes, ...l.fontes])].slice(0, 8)
    exec(db, 'UPDATE ent_releases SET state = ?, title = COALESCE(?, title), date = COALESCE(?, date), datePrecision = ?, sources = ?, updatedAt = ? WHERE id = ?', [
      situacao,
      l.titulo,
      l.data,
      l.data ? l.precisao : e.precisao,
      JSON.stringify(fontes),
      t,
      e.id
    ])
    return aLancamento(one(db, 'SELECT * FROM ent_releases WHERE id = ?', [e.id])!)
  }
  exec(
    db,
    `INSERT INTO ent_releases (workId, kind, state, title, season, episode, episodeAbs, chapterNum, date, datePrecision, sources, origin, dedupKey, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [o.id, l.tipo, l.situacao, l.titulo, l.temporada, l.episodio, l.episodioAbsoluto, l.capituloNum, l.data, l.precisao, JSON.stringify(l.fontes), origem, l.chave, t, t]
  )
  return aLancamento(one(db, 'SELECT * FROM ent_releases WHERE id = ?', [lastId(db)])!)
}

export function excluirLancamento(id: number): Promise<void> {
  return tx((db) => exec(db, 'DELETE FROM ent_releases WHERE id = ?', [idValido(id)]))
}

// ── Resumos e detalhes ───────────────────────────────────────────────────────

interface Indices {
  franquias: Map<number, string>
  ciclos: Map<number, { ultimo: Row; total: number }>
  lancamentos: Map<number, Lancamento[]>
  atividade: Map<number, string>
  consumo: Map<number, string>
  doRegistro: Set<number>
  novidades: Map<number, number>
}

function indices(db: Database, ids: number[] | null): Indices {
  const filtro = ids ? `WHERE workId IN (${ids.map(() => '?').join(',') || 'NULL'})` : ''
  const ps: P = ids ?? []
  const franquias = new Map(all<{ id: number; title: string }>(db, 'SELECT id, title FROM ent_franchises').map((r) => [Number(r.id), String(r.title)]))
  const ciclos = new Map<number, { ultimo: Row; total: number }>()
  // ativo primeiro; senão o de maior número
  for (const r of all(db, `SELECT * FROM ent_cycles ${filtro} ORDER BY workId, (endedAt IS NULL) DESC, number DESC`, ps)) {
    const w = Number(r.workId)
    const atual = ciclos.get(w)
    if (atual) atual.total++
    else ciclos.set(w, { ultimo: r, total: 1 })
  }
  const lancamentos = new Map<number, Lancamento[]>()
  for (const r of all(db, `SELECT * FROM ent_releases ${filtro}`, ps)) {
    const l = aLancamento(r)
    lancamentos.set(l.obraId, [...(lancamentos.get(l.obraId) ?? []), l])
  }
  const atividade = new Map(all<{ workId: number; at: string }>(db, `SELECT workId, MAX(at) AS at FROM ent_events ${filtro} GROUP BY workId`, ps).map((r) => [Number(r.workId), String(r.at)]))
  const tiposConsumo = TIPOS_CONSUMO.map((k) => `'${k}'`).join(', ')
  const consumo = new Map(
    all<{ workId: number; at: string }>(db, `SELECT workId, MAX(at) AS at FROM ent_events ${filtro ? filtro + ' AND' : 'WHERE'} kind IN (${tiposConsumo}) GROUP BY workId`, ps).map((r) => [Number(r.workId), String(r.at)])
  )
  const novidades = new Map(
    all<{ workId: number; n: number }>(db, `SELECT workId, COUNT(*) AS n FROM ent_news ${filtro ? filtro + ' AND' : 'WHERE'} status = 'nova' AND workId IS NOT NULL GROUP BY workId`, ps).map((r) => [Number(r.workId), Number(r.n)])
  )
  return { franquias, ciclos, lancamentos, atividade, consumo, doRegistro: ciclosDoRegistro(db, ids), novidades }
}

function resumo(o: Obra, ix: Indices): ObraResumo {
  const c = ix.ciclos.get(o.id)
  const ciclo = c ? aCiclo(c.ultimo, o.tipo) : null
  if (ciclo && ix.doRegistro.has(ciclo.id)) ciclo.datasDoRegistro = true
  const ls = ix.lancamentos.get(o.id) ?? []
  const lancados = ls.filter((l) => l.situacao === 'lancado' && l.tipo !== 'cancelamento' && l.tipo !== 'spinoff')
  const ultimoLancado = lancados.length ? lancados.reduce((a, b) => (compararLancamentos(a, b) >= 0 ? a : b)) : null
  const anunciados = ls.filter((l) => l.situacao === 'anunciado').sort((a, b) => String(a.data ?? '9999').localeCompare(String(b.data ?? '9999')))
  return {
    ...o,
    franquiaTitulo: o.franquiaId != null ? (ix.franquias.get(o.franquiaId) ?? null) : null,
    ciclo,
    ciclos: c?.total ?? 0,
    ultimoLancado,
    proximoAnunciado: anunciados[0] ?? null,
    ultimaAtividadeEm: ix.atividade.get(o.id) ?? null,
    ultimoConsumoEm: ix.consumo.get(o.id) ?? null,
    emDia: emDia(o.tipo, ciclo?.progresso ?? null, ultimoLancado),
    novidades: ix.novidades.get(o.id) ?? 0
  }
}

export const listarObras = (): Promise<ObraResumo[]> =>
  read((db) => {
    const ix = indices(db, null)
    return all(db, 'SELECT * FROM ent_works ORDER BY title COLLATE NOCASE').map((r) => resumo(aObra(r), ix))
  })

export const obterResumo = (id: number): Promise<ObraResumo> =>
  read((db) => {
    const o = obraRow(db, idValido(id))
    return resumo(o, indices(db, [o.id]))
  })


export const obterObra = (id: number): Promise<DetalheObra> =>
  read((db) => {
    const o = obraRow(db, idValido(id))
    return {
      obra: resumo(o, indices(db, [o.id])),
      ciclos: (() => {
        const reg = ciclosDoRegistro(db, [o.id])
        return all(db, 'SELECT * FROM ent_cycles WHERE workId = ? ORDER BY number DESC', [o.id]).map((r) => ({ ...aCiclo(r, o.tipo), ...(reg.has(Number(r.id)) ? { datasDoRegistro: true } : {}) }))
      })(),
      eventos: all(db, 'SELECT * FROM ent_events WHERE workId = ? ORDER BY at DESC, id DESC LIMIT 200', [o.id]).map(aEvento),
      lancamentos: all(db, 'SELECT * FROM ent_releases WHERE workId = ? ORDER BY COALESCE(date, createdAt) DESC', [o.id]).map(aLancamento)
    }
  })

// ── Histórico ────────────────────────────────────────────────────────────────



/**
 * Evento de REGISTRO (cadastro/importação), que nunca é consumo. Desde a E03 o cadastro grava a nota
 * NOTA_CADASTRO. Para registros anteriores (sem nota, nada é reescrito no banco):
 *  - progresso inicial: 'progresso' sem "antes" só nasce no cadastro;
 *  - status/ciclo/filme assistido gravados na MESMA transação do cadastro (até 2 s do createdAt)
 *    de uma obra que não tem nenhum evento com nota de registro (= cadastrada antes da E03).
 */
const NOTAS_SQL = NOTAS_DE_REGISTRO.map((n) => `'${n}'`).join(', ')
const SQL_DO_CADASTRO = `(COALESCE(e.note, '') IN (${NOTAS_SQL})
  OR (e.kind = 'progresso' AND e.before IS NULL)
  OR (e.note IS NULL AND e.kind <> 'correcao' AND ABS(julianday(e.at) - julianday(w.createdAt)) * 86400 < 2
      AND NOT EXISTS (SELECT 1 FROM ent_events x WHERE x.workId = e.workId AND x.note IN (${NOTAS_SQL}))))`

/** Ciclos cujas datas são as do registro (aberto no cadastro e nunca corrigido). */
function ciclosDoRegistro(db: Database, obraIds: number[] | null): Set<number> {
  const filtro = obraIds ? `AND e.workId IN (${obraIds.map(() => '?').join(',') || 'NULL'})` : ''
  return new Set(
    all<{ c: number }>(
      db,
      `SELECT e.cycleId AS c FROM ent_events e JOIN ent_works w ON w.id = e.workId
       WHERE e.kind = 'ciclo_iniciado' AND e.cycleId IS NOT NULL AND ${SQL_DO_CADASTRO} ${filtro}
         AND NOT EXISTS (SELECT 1 FROM ent_events y WHERE y.cycleId = e.cycleId AND y.kind = 'ciclo_datas')`,
      obraIds ?? []
    ).map((r) => Number(r.c))
  )
}

/** Limite do período: instante ISO como veio; só a data = meia-noite UTC (compatível com a E01). */
function limite(v: unknown, fimDoDia: boolean): string | null {
  if (typeof v !== 'string') return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return fimDoDia ? new Date(Date.parse(v + 'T00:00:00Z') + 86_400_000).toISOString() : new Date(v + 'T00:00:00Z').toISOString()
  const t = Date.parse(v)
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}

/** WHERE do histórico (sem cursor): período, tipo, obra, franquia e modo. Usado também pelas estatísticas. */
export function filtroDoHistorico(f: FiltroHistorico): { where: string[]; ps: P } {
  const where: string[] = []
  const ps: P = []
  const de = limite(f.de, false)
  const ate = limite(f.ate, true)
  if (de) where.push('e.at >= ?'), ps.push(de)
  if (ate) where.push('e.at < ?'), ps.push(ate)
  const tipo = oneOf(TIPOS_OBRA, f.tipoObra)
  if (tipo) where.push('w.kind = ?'), ps.push(tipo)
  if (f.obraId != null) where.push('e.workId = ?'), ps.push(idValido(f.obraId))
  if (f.franquiaId != null) where.push('w.franchiseId = ?'), ps.push(idValido(f.franquiaId))
  if (!f.incluirAjustes) where.push(`e.kind IN (${TIPOS_HISTORICO_CONSUMO.map((k) => `'${k}'`).join(', ')}) AND NOT ${SQL_DO_CADASTRO}`)
  return { where, ps }
}

const aEventoHistorico = (r: Row): EventoHistorico => ({
  ...aEvento(r),
  obraTitulo: String(r.workTitle),
  obraTipo: r.workKind as TipoObra,
  franquiaId: r.workFranchise == null ? null : Number(r.workFranchise),
  cicloNumero: r.cycleNumber == null ? null : Number(r.cycleNumber),
  cadastro: !!r.fromSignup
})

/** Uma página do histórico (mais recentes primeiro), com cursor estável mesmo com eventos no mesmo instante. */
export const paginaHistorico = (f: FiltroHistorico = {}): Promise<PaginaHistorico> =>
  read((db) => {
    const { where, ps } = filtroDoHistorico(f)
    const c = f.cursor
    if (c && typeof c.em === 'string' && Number.isInteger(Number(c.id))) where.push('(e.at < ? OR (e.at = ? AND e.id < ?))'), ps.push(c.em, c.em, Number(c.id))
    const n = Math.min(500, Math.max(1, Math.round(Number(f.limite) || 100)))
    const rows = all(
      db,
      `SELECT e.*, w.title AS workTitle, w.kind AS workKind, w.franchiseId AS workFranchise, c.number AS cycleNumber, ${SQL_DO_CADASTRO} AS fromSignup
       FROM ent_events e JOIN ent_works w ON w.id = e.workId LEFT JOIN ent_cycles c ON c.id = e.cycleId
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY e.at DESC, e.id DESC LIMIT ${n + 1}`,
      ps
    )
    const eventos = rows.slice(0, n).map(aEventoHistorico)
    const ultimo = eventos[eventos.length - 1]
    return { eventos, proximo: rows.length > n && ultimo ? { em: ultimo.em, id: ultimo.id } : null }
  })

/** Estatísticas do período/filtro: derivadas só dos eventos de consumo (mesmo filtro do histórico). */
export const estatisticas = (f: FiltroHistorico = {}): Promise<Estatisticas> =>
  read((db) => {
    const { where, ps } = filtroDoHistorico({ ...f, incluirAjustes: false })
    const rows = all(db, `SELECT e.kind, e.before, e.after, w.kind AS workKind FROM ent_events e JOIN ent_works w ON w.id = e.workId WHERE ${where.join(' AND ')}`, ps)
    return calcularEstatisticas(rows.map((r) => ({ tipo: r.kind as TipoEvento, obraTipo: r.workKind as TipoObra, antes: jparse(r.before, null), depois: jparse(r.after, null), cadastro: false })))
  })

/** Histórico como lista simples (primeira página). */
export const listarHistorico = (f: FiltroHistorico = {}): Promise<EventoHistorico[]> => paginaHistorico({ ...f, limite: f.limite ?? 300 }).then((p) => p.eventos)
