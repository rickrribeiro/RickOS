import crypto from 'node:crypto'
import { eventoDoHook, filtrarPayloadDeHook } from '../../shared/decisoes/adaptadores'
import { contratoDecisoes, type RespostaDoRegistro } from '../../shared/decisoes/contrato'
import { MOTORES, VERSAO_DO_ENVELOPE, estadoExibido, validarEnvelope, validarRelatoDeResultado, type EnvelopeDeEvento, type Motor } from '../../shared/decisoes/modelo'
import { registrarContrato, type Handle } from '../contratos'
import { aoTelemetria, type TelemetriaDeExecucao } from '../ia/telemetria'
import { projetoDaPasta } from '../projetos/publico'
import { chamadaRemota } from '../seguranca'
import { cancelar, consultar, encerrar, entregar, exigirPessoa, listar, responder, sessoesAguardandoDecisao, solicitar } from './decisoes'
import { listarResultados, registrarResultado, sessoesValidando } from './resultados'
import { configurarProjeto, hooksDoProjeto, removerDoProjeto } from './projeto'
import { ativarCredenciais, credenciaisAtivas, revogarCredenciais } from './credenciais'
import { instanciaLocal, paraInterface, registrarEvento, sessoes, type Correlacao } from './observacao'

/** Erro de entrada de agente: vira 500 com a mensagem (não é exceção do servidor). */
class EntradaRecusada extends Error {}

async function registrar(bruto: unknown, c: Correlacao): Promise<RespostaDoRegistro> {
  const r = validarEnvelope(bruto, { instancia: await instanciaLocal() })
  if (!r.ok) throw new EntradaRecusada(r.erro)
  const e: EnvelopeDeEvento = r.envelope
  if (e.projeto === null && e.workspace) e.projeto = await projetoDaPasta(e.workspace).catch(() => null)
  const x = await registrarEvento(e, c)
  return { aceito: x.aceito, duplicado: x.duplicado, atrasado: x.atrasado }
}

/**
 * O hook não traz id. Duplicata = mesmo conteúdo (motor, payload filtrado) recebido de novo em até 2 s (ex.: o hook
 * registrado no projeto e no local dispara duas vezes): janela DESLIZANTE em memória, sem fronteira fixa. O id do
 * evento é o hash + o instante; a duplicata devolve `duplicado` sem tocar no banco. Limite: dois eventos idênticos
 * de verdade em 2 s contam uma vez (o estado é o mesmo).
 */
const vistosRecentes = new Map<string, number>()
function duplicataRecente(motor: Motor, payload: Record<string, unknown>): { chave: string; repetido: boolean } {
  const chave = crypto.createHash('sha256').update(JSON.stringify([motor, payload])).digest('hex').slice(0, 24)
  const agora = Date.now()
  const antes = vistosRecentes.get(chave)
  vistosRecentes.set(chave, agora)
  if (vistosRecentes.size > 2000) for (const [k, t] of vistosRecentes) if (agora - t > 2000) vistosRecentes.delete(k)
  return { chave, repetido: antes !== undefined && agora - antes <= 2000 }
}

async function doHook(x: Record<string, unknown>): Promise<RespostaDoRegistro> {
  const motor = x.motor as Motor
  if (!(MOTORES as readonly unknown[]).includes(motor)) throw new EntradaRecusada('motor inválido')
  const payload = filtrarPayloadDeHook(x.payload)
  const m = eventoDoHook(motor, payload)
  const sessao = typeof payload.session_id === 'string' ? payload.session_id : ''
  if (!m || !sessao) return { aceito: false, ignorado: true, duplicado: false, atrasado: false }
  const em = typeof x.em === 'string' && Number.isFinite(Date.parse(x.em)) ? x.em : new Date().toISOString()
  const d = duplicataRecente(motor, payload)
  if (d.repetido) return { aceito: true, duplicado: true, atrasado: false }
  const meta: Record<string, string | boolean | null> = {}
  for (const k of ['source', 'reason', 'notification_type', 'agent_type'] as const) if (typeof payload[k] === 'string') meta[k] = payload[k] as string
  return registrar(
    {
      v: VERSAO_DO_ENVELOPE,
      instancia: x.instancia,
      fonte: 'hook',
      motor,
      sessao,
      turno: typeof payload.turn_id === 'string' ? payload.turn_id : null,
      id: `hook-${d.chave}-${Date.parse(em)}`,
      tipo: m.tipo,
      em,
      workspace: typeof payload.cwd === 'string' ? payload.cwd : null,
      meta: { ...meta, validado: m.validado }
    },
    { origem: 'externa' }
  )
}

/** Telemetria das fontes do próprio rickOS (Prompt Runner, codex exec, delegações, SessionEnd) → mesmo registro. */
async function daTelemetria(t: TelemetriaDeExecucao): Promise<void> {
  await registrar(
    { v: VERSAO_DO_ENVELOPE, instancia: await instanciaLocal(), fonte: t.fonte, motor: t.motor, sessao: t.sessao, turno: t.turno ?? null, tarefa: t.tarefa ?? null, id: t.id, tipo: t.tipo, em: t.em, projeto: t.projeto ?? null, workspace: t.workspace ?? null, meta: t.meta ?? {} },
    { origem: t.origem, conversaId: t.conversaId ?? null, delegacaoId: t.delegacaoId ?? null }
  )
}

let assinada = false

export function registerDecisoesRpc(handle: Handle): void {
  if (!assinada) {
    aoTelemetria(daTelemetria)
    assinada = true
  }
  registrarContrato(handle, contratoDecisoes, {
    evento: (e) => registrar(e, { origem: 'externa' }),
    hook: (x) => doHook(x),
    sessoes: async () => {
      const remoto = chamadaRemota()
      const aguardando = await sessoesAguardandoDecisao()
      const validando = await sessoesValidando()
      return (await sessoes()).map((s) => {
        const x = paraInterface(s, remoto)
        return { ...x, estado: estadoExibido(x.estadoObservado, { decisaoBloqueantePendente: aguardando.has(`${s.motor}|${s.sessao}`), validando: validando.has(`${s.motor}|${s.sessao}`) }) }
      })
    },
    resultado: async (x) => {
      const r = validarRelatoDeResultado(x, { instancia: await instanciaLocal() })
      if (!r.ok) throw new Error(r.erro)
      return registrarResultado(r.relato)
    },
    resultados: async () => {
      exigirPessoa()
      return listarResultados()
    },
    solicitar: (p) => solicitar(p),
    consultar: (id, ticket) => consultar(id, ticket),
    cancelar: (id, ticket) => cancelar(id, ticket),
    pendentes: () => listar('pendentes'),
    historico: () => listar('historico'),
    responder: (id, r) => responder(id, r),
    encerrar: (id) => encerrar(id),
    entregar: (id) => entregar(id),
    credenciais: () => ({ ativas: credenciaisAtivas() }),
    ativarCredenciais: () => ativarCredenciais(),
    revogarCredenciais: () => revogarCredenciais(),
    hooksDoProjeto: (id) => hooksDoProjeto(id),
    configurarProjeto: (id) => configurarProjeto(id),
    removerDoProjeto: (id) => removerDoProjeto(id)
  })
}
