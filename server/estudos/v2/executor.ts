import type { MotorIa } from '../../../shared/prompts/definicao'
import crypto from 'crypto'
import type { Database } from 'sql.js'
import { broadcast } from '../../events'
import { executarChamada, montarChamada } from '../../ia/gateway'
import { canonico, contratoExterno, type DadosV2, type IdContratoV2 } from '../../../shared/prompts/estudos/v2/base'
import { exec, nowIso, one, read, StudyError, tx } from '../sql'
import { AMBIENTE_V2, argsAmbienteV2 } from './ambiente'
import { parseJson } from '../tutor'

/**
 * Executor do v2 (revisão técnica §2.4 de docs/studies/INTEGRACAO-LEARNING-ENGINE.md):
 *  - `requestKey` lógico (o que se quer) ≠ `inputHash` (hash canônico da entrada EFETIVAMENTE
 *    enviada: prompt montado, sistema, contrato, motor, modelo, effort, ambiente) ≠ id do run;
 *  - cache: alvo já materializado com o mesmo inputHash → reaproveita, sem chamada (a menos que o
 *    estudante peça uma versão nova);
 *  - dedupe: execução em andamento com a mesma chave e a mesma entrada → a mesma execução;
 *  - cerca: ao terminar, só materializa se ainda for a execução mais nova da chave e se a versão
 *    alvo continuar corrente; senão fica registrada como `descartada` (histórico, sem trocar nada);
 *  - validação + materialização + estado terminal numa transação; inválida = nada muda;
 *  - cancelada descarta a resposta tardia; `running` de um processo anterior vira erro no boot;
 *  - ambiente custom (instruções neutras, sem ferramentas, sem busca) e nenhuma Memória Pessoal.
 */
export const CHAMADAS_V2 = {
  arquiteto: 'estudos.v2.arquiteto',
  revisor: 'estudos.v2.revisor',
  correcao: 'estudos.v2.correcao',
  diagnostico: 'estudos.v2.diagnostico',
  aula: 'estudos.v2.aula',
  pratica: 'estudos.v2.pratica',
  avaliacao: 'estudos.v2.avaliacao',
  workshop: 'estudos.v2.workshop',
  revisaoTecnica: 'estudos.v2.revisaoTecnica',
  tutor: 'estudos.v2.tutor',
  calibracao: 'estudos.v2.calibracao',
  // planejamento detalhado por fases (só com RICKOS_PLANEJAMENTO_HIERARQUICO=1)
  planejador: 'estudos.v2.planner',
  fase: 'estudos.v2.phaseDesigner'
} as const
export type OperacaoV2 = keyof typeof CHAMADAS_V2

/**
 * Versões de prompt por operação (masterclass vNext). A primeira de cada lista é a de produção e o
 * padrão; as outras são CANDIDATAS e só rodam quando o estudante as escolhe ao gerar (nada troca
 * sozinho). A operação continua a mesma (`arquiteto`, `aula`); muda só a chamada do catálogo.
 */
export const VERSOES_PROMPT_V2 = {
  arquiteto: {
    '1.1': { chamada: 'estudos.v2.arquiteto', promptId: 'curriculum-architect.v1.1' },
    '1.2': { chamada: 'estudos.v2.arquitetoV12', promptId: 'curriculum-architect.v1.2' },
    '1.3': { chamada: 'estudos.v2.arquitetoV13', promptId: 'curriculum-architect.v1.3' }
  },
  revisor: {
    '1.0': { chamada: 'estudos.v2.revisor', promptId: 'curriculum-reviewer.v1' },
    '1.1': { chamada: 'estudos.v2.revisorV11', promptId: 'curriculum-reviewer.v1.1' }
  },
  aula: {
    '1.0': { chamada: 'estudos.v2.aula', promptId: 'aula-completa.v1-json' },
    '1.1': { chamada: 'estudos.v2.aulaV11', promptId: 'aula-completa.v1.1-json' }
  }
} as const
export type VersaoArquiteto = keyof typeof VERSOES_PROMPT_V2.arquiteto
export type VersaoAula = keyof typeof VERSOES_PROMPT_V2.aula
export type VersaoRevisor = keyof typeof VERSOES_PROMPT_V2.revisor
export type IdChamadaV2 = (typeof CHAMADAS_V2)[OperacaoV2] | 'estudos.v2.arquitetoV12' | 'estudos.v2.arquitetoV13' | 'estudos.v2.aulaV11' | 'estudos.v2.revisorV11'

/**
 * Reviewer de uma proposta quando o estudante não escolhe: o V1.1 acompanha as propostas do Architect V1.3
 * (par aprovado) e as compostas pelo planejamento por fases; as demais seguem com o V1 de produção. Escolha explícita sempre prevalece.
 */
export function versaoRevisorPara(promptIdDaProposta: string | null, escolhida?: VersaoRevisor): VersaoRevisor {
  if (escolhida) return escolhida
  return promptIdDaProposta === 'curriculum-architect.v1.3' || promptIdDaProposta === 'curriculum-planner.v1' ? '1.1' : '1.0'
}

export interface RunV2 {
  id: number
  topicId: number
  operation: OperacaoV2
  chamada: string
  requestKey: string
  inputHash: string
  targetRef: string | null
  status: 'running' | 'ok' | 'invalid' | 'error' | 'timeout' | 'canceled' | 'descartada'
  motor: string | null
  model: string | null
  effort: string | null
  promptId: string | null
  promptSha256: string | null
  schemaSha256: string | null
  contextChars: number | null
  resultUid: string | null
  validation: string | null
  error: string | null
  startedAt: string
  finishedAt: string | null
  durationMs: number | null
  inputTokens: number | null
  outputTokens: number | null
}

export type Materializacao = { resultUid: string | null; avisos?: string[]; extra?: unknown } | { invalida: { erros: string[]; avisos: string[] } }

export interface PedidoV2 {
  operacao: OperacaoV2
  /** Chamada candidata do catálogo (padrão: a de produção da operação). */
  chamada?: IdChamadaV2
  topicId: number
  requestKey: string
  /** Referência da versão alvo (ex.: currículo ativo) que precisa continuar corrente. */
  alvo: string | null
  dados: DadosV2
  /** Contrato JSON da saída; null = saída Markdown livre (ex.: Practice Designer V1). */
  contrato: IdContratoV2 | null
  promptId: string
  timeoutMs: number
  /** Ignora o cache (estudante pediu uma versão nova). */
  forcarNova?: boolean
  modelo?: string
  effort?: string
  /** Resultado já materializado para esta entrada (cache). */
  cache?: (db: Database, inputHash: string) => string | null
  /** A versão alvo ainda é a corrente? (checado na transação de materialização). */
  alvoValido: (db: Database) => boolean
  /** Valida e grava (síncrono, dentro da transação). */
  materializar: (db: Database, parsed: unknown, bruta: string, run: RunV2) => Materializacao
  /** Depois do commit (ex.: disparar a revisão automática de uma proposta nova). */
  depois?: (resultado: { run: RunV2; resultUid: string | null }) => Promise<void> | void
}

export type InicioV2 = { tipo: 'cache'; resultUid: string } | { tipo: 'execucao'; run: RunV2; reaproveitada: boolean }

const kills = new Map<number, () => void>()
const sha = (s: string): string => crypto.createHash('sha256').update(s).digest('hex')

function emit(run: RunV2, extra: Record<string, unknown> = {}): void {
  broadcast('estudos:v2ia', { runId: run.id, status: run.status, operation: run.operation, topicId: run.topicId, ...extra })
}

/** Hash canônico da entrada efetiva (sem timestamps). */
export function hashDeEntrada(p: { chamada: string; sistema: string | null; prompt: string; motor: string; modelo: string; effort: string; schema: unknown; ambiente: string }): string {
  return sha(JSON.stringify(canonico({ ...p, schema: sha(JSON.stringify(canonico(p.schema))) })))
}

/**
 * A chamada exatamente como `iniciarV2` a montaria (prompt sobrescrito, motor e modelo de Configurações → IA),
 * SEM executar: para medir a entrada integral antes de chamar (capacidade de contexto).
 */
export async function montarSemExecutar(chamada: IdChamadaV2, dados: PedidoV2['dados']): Promise<{ motor: MotorIa; modelo: string; entrada: string }> {
  const m = await montarChamada(chamada, dados)
  return { motor: m.motor, modelo: m.modelo, entrada: `${m.sistema ?? ''}\n\n${m.prompt}` }
}

export async function iniciarV2(p: PedidoV2): Promise<InicioV2> {
  const chamada: IdChamadaV2 = p.chamada ?? CHAMADAS_V2[p.operacao]
  const montada = await montarChamada(chamada, p.dados)
  const modelo = p.modelo || montada.modelo
  const effort = p.effort || montada.effort
  const schema = p.contrato ? contratoExterno(p.contrato) : null
  const inputHash = hashDeEntrada({ chamada, sistema: montada.sistema, prompt: montada.prompt, motor: montada.motor, modelo, effort, schema, ambiente: AMBIENTE_V2 })
  const r = await tx((db) => {
    if (!p.forcarNova && p.cache) {
      const uid = p.cache(db, inputHash)
      if (uid) return { tipo: 'cache' as const, resultUid: uid }
    }
    const rodando = one<RunV2>(db, "SELECT * FROM study_v2_runs WHERE requestKey = ? AND inputHash = ? AND status = 'running' ORDER BY id DESC LIMIT 1", [p.requestKey, inputHash])
    if (rodando) return { tipo: 'execucao' as const, run: rodando, reaproveitada: true }
    const id = exec(
      db,
      `INSERT INTO study_v2_runs (topicId, operation, chamada, requestKey, inputHash, targetRef, status, motor, model, effort, promptId, promptSha256, schemaSha256, contextChars, startedAt)
       VALUES (?, ?, ?, ?, ?, ?, 'running', ?, ?, ?, ?, ?, ?, ?, ?)`,
      [p.topicId, p.operacao, chamada, p.requestKey, inputHash, p.alvo, montada.motor, modelo || null, effort || null, p.promptId, sha(montada.prompt), sha(JSON.stringify(canonico(schema))), montada.prompt.length, nowIso()]
    )
    return { tipo: 'execucao' as const, run: one<RunV2>(db, 'SELECT * FROM study_v2_runs WHERE id = ?', [id])!, reaproveitada: false }
  })
  if (r.tipo === 'cache' || r.reaproveitada) return r
  emit(r.run)
  void executar(p, r.run, schema, { modelo, effort })
  return r
}

async function executar(p: PedidoV2, run: RunV2, schema: Record<string, unknown> | null, me: { modelo: string; effort: string }): Promise<void> {
  const t0 = Date.now()
  let tokens: { input: number; output: number } | null = null
  let resultUid: string | null = null
  let final: RunV2 | null = null
  try {
    const amb = await argsAmbienteV2()
    const bruta = await executarChamada(p.chamada ?? CHAMADAS_V2[p.operacao], p.dados as never, {
      ferramentas: 'nenhuma',
      cwd: amb.cwd,
      codexArgs: amb.args,
      timeoutMs: p.timeoutMs,
      ...(schema ? { schemaSaida: schema } : {}),
      modelo: me.modelo,
      effort: me.effort,
      usage: { source: `estudos.v2.${p.operacao}` },
      onTokens: (u) => (tokens = { input: u.input, output: u.output + u.reasoning }),
      registerChild: (kill) => kills.set(run.id, kill)
    })
    let parsed: unknown = bruta
    if (schema) {
      try {
        parsed = parseJson(bruta)
      } catch {
        throw Object.assign(new Error('Resposta fora do contrato JSON (possível truncamento).'), { invalida: true })
      }
    } else if (!bruta.trim()) throw Object.assign(new Error('Resposta vazia.'), { invalida: true })
    final = await tx((db) => {
      const cur = one<RunV2>(db, 'SELECT * FROM study_v2_runs WHERE id = ?', [run.id])!
      if (cur.status !== 'running') return cur // cancelada: descarta a resposta tardia
      const fim = (status: RunV2['status'], extra: { validation?: unknown; error?: string | null; resultUid?: string | null } = {}): RunV2 => {
        exec(db, 'UPDATE study_v2_runs SET status = ?, finishedAt = ?, durationMs = ?, inputTokens = ?, outputTokens = ?, validation = ?, error = ?, resultUid = ? WHERE id = ?', [
          status,
          nowIso(),
          Date.now() - t0,
          tokens?.input ?? null,
          tokens?.output ?? null,
          extra.validation === undefined ? null : JSON.stringify(extra.validation),
          extra.error ?? null,
          extra.resultUid ?? null,
          run.id
        ])
        return one<RunV2>(db, 'SELECT * FROM study_v2_runs WHERE id = ?', [run.id])!
      }
      const maisNova = one(db, "SELECT 1 FROM study_v2_runs WHERE requestKey = ? AND id > ? AND status IN ('running', 'ok') LIMIT 1", [p.requestKey, run.id])
      if (maisNova) return fim('descartada', { error: 'Uma execução mais nova para o mesmo alvo foi iniciada; esta ficou só no histórico.' })
      if (!p.alvoValido(db)) return fim('descartada', { error: 'A versão alvo mudou durante a geração; o resultado ficou só no histórico.' })
      const m = p.materializar(db, parsed, bruta, cur)
      if ('invalida' in m) return fim('invalid', { validation: m.invalida, error: m.invalida.erros.slice(0, 5).join(' · ') })
      resultUid = m.resultUid
      return fim('ok', { validation: { erros: [], avisos: m.avisos ?? [], extra: m.extra ?? null }, resultUid: m.resultUid })
    })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    const status: RunV2['status'] = (e as { invalida?: boolean }).invalida ? 'invalid' : /não respondeu em|timeout/i.test(msg) ? 'timeout' : 'error'
    final = await tx((db) => {
      const cur = one<RunV2>(db, 'SELECT * FROM study_v2_runs WHERE id = ?', [run.id])!
      if (cur.status === 'running') exec(db, 'UPDATE study_v2_runs SET status = ?, finishedAt = ?, durationMs = ?, error = ? WHERE id = ?', [status, nowIso(), Date.now() - t0, msg.slice(0, 2000), run.id])
      return one<RunV2>(db, 'SELECT * FROM study_v2_runs WHERE id = ?', [run.id])!
    })
  } finally {
    kills.delete(run.id)
  }
  if (final) {
    emit(final, final.error ? { error: final.error } : {})
    if (final.status === 'ok' && p.depois) {
      try {
        await p.depois({ run: final, resultUid })
      } catch { /* o passo seguinte registra o próprio erro */ }
    }
  }
}

export async function cancelarV2(runId: number): Promise<void> {
  await tx((db) => exec(db, "UPDATE study_v2_runs SET status = 'canceled', finishedAt = ? WHERE id = ? AND status = 'running'", [nowIso(), runId]))
  kills.get(runId)?.()
  const r = await read((db) => one<RunV2>(db, 'SELECT * FROM study_v2_runs WHERE id = ?', [runId]))
  if (r) emit(r)
}

/** Execuções `running` de um processo anterior (servidor reiniciado) viram erro. */
export async function recuperarRunsV2(): Promise<void> {
  try {
    await tx((db) => exec(db, "UPDATE study_v2_runs SET status = 'error', error = 'servidor reiniciado', finishedAt = ? WHERE status = 'running'", [nowIso()]))
  } catch { /* banco sem as tabelas v2 ainda */ }
}

export async function runV2(id: number): Promise<RunV2> {
  const r = await read((db) => one<RunV2>(db, 'SELECT * FROM study_v2_runs WHERE id = ?', [id]))
  if (!r) throw new StudyError('Execução não encontrada.')
  return r
}
