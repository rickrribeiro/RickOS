import crypto from 'node:crypto'
import path from 'node:path'
import { ESTADO_INICIAL, ORIGENS_DE_SESSAO, aplicarEvento, type EnvelopeDeEvento, type EstadoDaSessao, type Motor, type OrigemDaSessao } from '../../shared/decisoes/modelo'
import type { SessaoObservada } from '../../shared/decisoes/contrato'
import { getSetting, setSetting } from '../configuracoes'
import { conexao, tx } from '../database/sql'
import { broadcast } from '../events'

/**
 * Observação de sessões de agentes (Fase 6B.3/6B.9): uma única entrada (`registrarEvento`) para todas as fontes —
 * hooks, `codex exec --json`, Prompt Runner, delegações —, um único redutor (shared/decisoes/modelo.ts). Sem event
 * sourcing: `dec_eventos` guarda só id, tipo, datas e metadado mínimo, para deduplicar e auditar, com retenção.
 */

const CHAVE_INSTANCIA = 'decisoes_instancia'
let instanciaCache: string | null = null

/** Identidade desta instância (por pasta de dados): gerada uma vez, aleatória, nunca derivada de dado pessoal. */
export async function instanciaLocal(): Promise<string> {
  if (instanciaCache) return instanciaCache
  let v = await getSetting(CHAVE_INSTANCIA)
  if (!v || !/^inst-[a-f0-9]{16}$/.test(v)) {
    v = `inst-${crypto.randomBytes(8).toString('hex')}`
    await setSetting(CHAVE_INSTANCIA, v)
  }
  instanciaCache = v
  return v
}

/** Para testes que trocam de pasta de dados no mesmo processo. */
export function esquecerInstancia(): void {
  instanciaCache = null
}

const ORDEM_DA_ORIGEM: Record<OrigemDaSessao, number> = { externa: 0, gerenciada: 1, controlavel: 2 }
const origemMaior = (a: OrigemDaSessao, b: OrigemDaSessao): OrigemDaSessao => (ORDEM_DA_ORIGEM[b] > ORDEM_DA_ORIGEM[a] ? b : a)

export interface Correlacao {
  origem: OrigemDaSessao
  conversaId?: string | null
  delegacaoId?: number | null
}

export interface ResultadoDoRegistro {
  aceito: boolean
  duplicado: boolean
  atrasado: boolean
  sessaoId: number
  estado: EstadoDaSessao
}

interface LinhaSessao {
  id: number
  motor: Motor
  sessao: string
  origem: OrigemDaSessao
  fonte: string
  estado: EstadoDaSessao
  estadoEm: string | null
  subagentesAtivos: number
  projetoId: number | null
  workspace: string | null
  tarefa: string | null
  conversaId: string | null
  delegacaoId: number | null
  ultimoEventoTipo: string | null
  ultimoEventoEm: string | null
  eventos: number
  criadaEm: string
  atualizadaEm: string
}

type Ouvinte = (e: EnvelopeDeEvento, r: ResultadoDoRegistro) => void
const ouvintes = new Set<Ouvinte>()
/** Outro arquivo do módulo (decisões) reage a eventos já aplicados (ex.: execução retomada). */
export function aoEventoRegistrado(f: Ouvinte): () => void {
  ouvintes.add(f)
  return () => ouvintes.delete(f)
}

/**
 * Registra um evento JÁ VALIDADO (validarEnvelope). Idempotente: o mesmo (sessão, id) não conta duas vezes. Evento
 * atrasado fica registrado e não muda o estado. Projeto: o informado ou o resolvido pelo workspace (antes, fora da
 * transação, por quem chama).
 */
export async function registrarEvento(e: EnvelopeDeEvento, c: Correlacao): Promise<ResultadoDoRegistro> {
  if (!(ORIGENS_DE_SESSAO as readonly string[]).includes(c.origem)) throw new Error('origem inválida')
  const agora = new Date().toISOString()
  const r = await tx((db) => {
    let s = db.one<LinhaSessao>('SELECT * FROM dec_sessoes WHERE motor = ? AND sessao = ?', [e.motor, e.sessao])
    if (!s) {
      db.run('INSERT INTO dec_sessoes (motor, sessao, origem, fonte, criadaEm, atualizadaEm) VALUES (?, ?, ?, ?, ?, ?)', [e.motor, e.sessao, c.origem, e.fonte, agora, agora])
      s = db.one<LinhaSessao>('SELECT * FROM dec_sessoes WHERE id = ?', [db.ultimoId])!
    }
    const dup = db.one<{ n: number }>('SELECT COUNT(*) AS n FROM dec_eventos WHERE sessaoId = ? AND eventoId = ?', [s.id, e.id])!.n > 0
    if (dup) return { aceito: true, duplicado: true, atrasado: false, sessaoId: s.id, estado: s.estado }
    const passo = aplicarEvento({ estado: s.estado, estadoEm: s.estadoEm, subagentesAtivos: s.subagentesAtivos }, e)
    db.run('INSERT INTO dec_eventos (sessaoId, eventoId, tipo, em, recebidoEm, fonte, atrasado, meta) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [s.id, e.id, e.tipo, e.em, agora, e.fonte, passo.atrasado ? 1 : 0, JSON.stringify(e.meta)])
    const maisNovo = !s.ultimoEventoEm || e.em >= s.ultimoEventoEm
    db.run(
      `UPDATE dec_sessoes SET origem = ?, fonte = ?, estado = ?, estadoEm = ?, subagentesAtivos = ?, eventos = eventos + 1, atualizadaEm = ?,
         ultimoEventoTipo = CASE WHEN ? THEN ? ELSE ultimoEventoTipo END, ultimoEventoEm = CASE WHEN ? THEN ? ELSE ultimoEventoEm END,
         projetoId = COALESCE(projetoId, ?), workspace = COALESCE(?, workspace), tarefa = COALESCE(?, tarefa),
         conversaId = COALESCE(conversaId, ?), delegacaoId = COALESCE(delegacaoId, ?)
       WHERE id = ?`,
      [
        origemMaior(s.origem, c.origem),
        e.fonte,
        passo.estado.estado,
        passo.estado.estadoEm,
        passo.estado.subagentesAtivos,
        agora,
        maisNovo ? 1 : 0,
        e.tipo,
        maisNovo ? 1 : 0,
        e.em,
        e.projeto,
        e.workspace,
        e.tarefa,
        c.conversaId ?? null,
        c.delegacaoId ?? null,
        s.id
      ]
    )
    return { aceito: true, duplicado: false, atrasado: passo.atrasado, sessaoId: s.id, estado: passo.estado.estado }
  })
  if (!r.duplicado) {
    for (const f of ouvintes) {
      try {
        f(e, r)
      } catch {
        // reação de outro arquivo do módulo nunca desfaz o registro
      }
    }
    broadcast('decisoes:update', { tipo: 'sessao', id: r.sessaoId })
  }
  return r
}

/** Sessão para a interface. Cliente remoto não vê caminho: só o nome da pasta. */
export function paraInterface(s: LinhaSessao, remoto: boolean): Omit<SessaoObservada, 'estado'> {
  return {
    id: s.id,
    motor: s.motor,
    sessao: s.sessao,
    origem: s.origem,
    fonte: s.fonte,
    estadoObservado: s.estado,
    estadoEm: s.estadoEm,
    subagentesAtivos: s.subagentesAtivos,
    projetoId: s.projetoId,
    workspace: s.workspace ? (remoto ? path.basename(s.workspace) : s.workspace) : null,
    tarefa: s.tarefa,
    conversaId: s.conversaId,
    delegacaoId: s.delegacaoId,
    ultimoEventoTipo: s.ultimoEventoTipo,
    ultimoEventoEm: s.ultimoEventoEm,
    eventos: s.eventos,
    criadaEm: s.criadaEm,
    atualizadaEm: s.atualizadaEm
  }
}

export async function sessoes(limite = 200): Promise<LinhaSessao[]> {
  return (await conexao()).all<LinhaSessao>('SELECT * FROM dec_sessoes ORDER BY atualizadaEm DESC, id DESC LIMIT ?', [limite])
}

export async function sessaoPorChave(motor: Motor, sessao: string): Promise<LinhaSessao | null> {
  return (await conexao()).one<LinhaSessao>('SELECT * FROM dec_sessoes WHERE motor = ? AND sessao = ?', [motor, sessao])
}

// ── Retenção ───────────────────────────────────────────────────────────────────────────────────────────────────

export const RETENCAO = { eventosDias: 30, maxEventos: 20_000, sessoesEncerradasDias: 90 } as const
const TERMINAIS = ['concluida', 'falhou', 'interrompida']

/**
 * Poda: eventos com mais de 30 dias (e acima de 20 mil, os mais antigos); sessões encerradas sem atividade há 90 dias
 * que não são referência de nenhuma decisão. Decisões nunca são apagadas aqui.
 */
export async function podarObservacao(agora = Date.now()): Promise<{ eventos: number; sessoes: number }> {
  const limiteEventos = new Date(agora - RETENCAO.eventosDias * 86_400_000).toISOString()
  const limiteSessoes = new Date(agora - RETENCAO.sessoesEncerradasDias * 86_400_000).toISOString()
  const temDecisoes = (await conexao()).one<{ n: number }>("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'dec_decisoes'")!.n > 0
  return tx((db) => {
    let eventos = db.run('DELETE FROM dec_eventos WHERE recebidoEm < ?', [limiteEventos]).changes
    const excesso = db.one<{ n: number }>('SELECT COUNT(*) AS n FROM dec_eventos')!.n - RETENCAO.maxEventos
    if (excesso > 0) eventos += db.run('DELETE FROM dec_eventos WHERE rowid IN (SELECT rowid FROM dec_eventos ORDER BY recebidoEm ASC LIMIT ?)', [excesso]).changes
    const semDecisao = temDecisoes ? 'AND NOT EXISTS (SELECT 1 FROM dec_decisoes d WHERE d.motor = dec_sessoes.motor AND d.sessao = dec_sessoes.sessao)' : ''
    const alvo = `estado IN (${TERMINAIS.map(() => '?').join(', ')}) AND atualizadaEm < ? ${semDecisao}`
    eventos += db.run(`DELETE FROM dec_eventos WHERE sessaoId IN (SELECT id FROM dec_sessoes WHERE ${alvo})`, [...TERMINAIS, limiteSessoes]).changes
    const sessoes = db.run(`DELETE FROM dec_sessoes WHERE ${alvo}`, [...TERMINAIS, limiteSessoes]).changes
    return { eventos, sessoes }
  })
}

/** Estado inicial exportado para quem precisa comparar (testes). */
export const ESTADO_DE_SESSAO_NOVA = ESTADO_INICIAL.estado
