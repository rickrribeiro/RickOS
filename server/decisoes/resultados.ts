import crypto from 'node:crypto'
import type { RelatoDeResultado } from '../../shared/decisoes/modelo'
import type { ResultadoParaInterface } from '../../shared/decisoes/contrato'
import { conexao, tx } from '../database/sql'
import { broadcast } from '../events'

/**
 * Resultados relatados (Fase 6B.9): a validação (snapshot) e a integração (`npm run integrar`) de uma tarefa, presas
 * ao COMMIT do resultado. Relato mais antigo que o último já registrado para o mesmo commit é guardado como atrasado
 * (não sobrescreve). A Central só registra: nada é aplicado, revalidado nem integrado por ela.
 */

interface Linha {
  id: string
  motor: string
  sessao: string
  tarefa: string | null
  resultado: string
  refResultado: string | null
  validacao: string | null
  validacaoEm: string | null
  integracao: string | null
  integracaoEm: string | null
  alvo: string | null
  integrado: string | null
  relatadoEm: string
  criadoEm: string
  atualizadoEm: string
}

export async function registrarResultado(r: RelatoDeResultado): Promise<{ id: string; atrasado: boolean }> {
  const agora = new Date().toISOString()
  const out = await tx((db) => {
    const atual = db.one<Linha>('SELECT * FROM dec_resultados WHERE motor = ? AND sessao = ? AND resultado = ?', [r.motor, r.sessao, r.resultado])
    if (!atual) {
      const id = crypto.randomUUID()
      db.run(
        `INSERT INTO dec_resultados (id, motor, sessao, tarefa, resultado, refResultado, validacao, validacaoEm, integracao, integracaoEm, alvo, integrado, relatadoEm, criadoEm, atualizadoEm)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, r.motor, r.sessao, r.tarefa, r.resultado, r.refResultado, r.validacao, r.validacao ? r.em : null, r.integracao, r.integracao ? r.em : null, r.alvo, r.integrado, r.em, agora, agora]
      )
      return { id, atrasado: false }
    }
    if (r.em < atual.relatadoEm) return { id: atual.id, atrasado: true }
    db.run(
      `UPDATE dec_resultados SET tarefa = COALESCE(?, tarefa), refResultado = COALESCE(?, refResultado),
         validacao = COALESCE(?, validacao), validacaoEm = CASE WHEN ? IS NULL THEN validacaoEm ELSE ? END,
         integracao = COALESCE(?, integracao), integracaoEm = CASE WHEN ? IS NULL THEN integracaoEm ELSE ? END,
         alvo = COALESCE(?, alvo), integrado = COALESCE(?, integrado), relatadoEm = ?, atualizadoEm = ?
       WHERE id = ?`,
      [r.tarefa, r.refResultado, r.validacao, r.validacao, r.em, r.integracao, r.integracao, r.em, r.alvo, r.integrado, r.em, agora, atual.id]
    )
    return { id: atual.id, atrasado: false }
  })
  if (!out.atrasado) broadcast('decisoes:update', { tipo: 'resultado', id: out.id })
  return out
}

const paraInterface = (l: Linha): ResultadoParaInterface => ({
  id: l.id,
  motor: l.motor as ResultadoParaInterface['motor'],
  sessao: l.sessao,
  tarefa: l.tarefa,
  resultado: l.resultado,
  refResultado: l.refResultado,
  validacao: l.validacao as ResultadoParaInterface['validacao'],
  validacaoEm: l.validacaoEm,
  integracao: l.integracao as ResultadoParaInterface['integracao'],
  integracaoEm: l.integracaoEm,
  alvo: l.alvo,
  integrado: l.integrado,
  relatadoEm: l.relatadoEm,
  criadoEm: l.criadoEm
})

export async function listarResultados(limite = 300): Promise<ResultadoParaInterface[]> {
  return (await conexao()).all<Linha>('SELECT * FROM dec_resultados ORDER BY atualizadoEm DESC LIMIT ?', [limite]).map(paraInterface)
}

/** Sessões cujo resultado MAIS RECENTE está em validação: derivação "validando" do estado exibido. */
export async function sessoesValidando(): Promise<Set<string>> {
  const ls = (await conexao()).all<{ motor: string; sessao: string; validacao: string | null }>(
    `SELECT r.motor, r.sessao, r.validacao FROM dec_resultados r
      WHERE r.criadoEm = (SELECT MAX(x.criadoEm) FROM dec_resultados x WHERE x.motor = r.motor AND x.sessao = r.sessao)`,
    []
  )
  return new Set(ls.filter((x) => x.validacao === 'validando').map((x) => `${x.motor}|${x.sessao}`))
}
