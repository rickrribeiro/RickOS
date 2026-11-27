import type { ExecucaoIa } from '../../ia/motores'
import { moduloDeReferencia, type CenarioCarregado, type Operacao } from './cenarios'

/**
 * Prompt de PRODUÇÃO de uma operação, montado pelo próprio fluxo do app (tutor.ts / material.ts /
 * contexto.ts) num banco temporário, e interceptado na fronteira do motor (`definirMotorDeTeste`).
 * Assim o laboratório usa exatamente o prompt, o contexto, o schema, o modelo e o effort que o app
 * enviaria, sem reimplementar nada. Exige RICKOS_DATA_DIR temporário (o cli.ts garante).
 *
 * Mapeamento: curriculo → estudos.masterclass; aula → estudos.aula ("Começar a aula deste módulo.");
 * tutor → estudos.aula com o histórico do cenário; pratica → estudos.pacoteNo (material do nó).
 */
export interface CapturaProducao {
  chamada: 'estudos.masterclass' | 'estudos.aula' | 'estudos.pacoteNo'
  motor: string
  sistema: string | null
  prompt: string
  /** O que o motor Codex escreve no stdin: sistema + "\n\n---\n\n" + prompt. */
  entrada: string
  modelo: string
  effort: string
  schema: Record<string, unknown> | null
  timeoutMs: number | null
}

const CHAMADA: Record<Operacao, CapturaProducao['chamada']> = {
  curriculo: 'estudos.masterclass',
  aula: 'estudos.aula',
  tutor: 'estudos.aula',
  pratica: 'estudos.pacoteNo'
}

export async function capturarPromptDeProducao(c: CenarioCarregado, op: Operacao): Promise<CapturaProducao> {
  if (!process.env.RICKOS_DATA_DIR) throw new Error('O laboratório só roda com RICKOS_DATA_DIR temporário.')
  const repo = await import('../repo')
  const tutor = await import('../tutor')
  const material = await import('../material')
  const { tx, exec, read, all, one, nowIso } = await import('../sql')
  const { definirMotorDeTeste } = await import('../../ia/motores')

  let capturado: { motor: string; req: ExecucaoIa } | null = null
  definirMotorDeTeste((motor) => ({
    id: motor,
    async executar(req) {
      capturado = { motor, req: { ...req } }
      throw new Error('captura do laboratório (sem chamada real)')
    }
  }))
  try {
    // banco temporário zerado a cada captura: os IDs (que aparecem no mapa do contexto) ficam determinísticos
    await tx((db) => {
      const tabelas = all<{ name: string }>(db, "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'study_%'")
      for (const { name } of tabelas) exec(db, `DELETE FROM ${name}`)
      if (one(db, "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sqlite_sequence'")) exec(db, "DELETE FROM sqlite_sequence WHERE name LIKE 'study_%'")
    })
    const t = await repo.createTopic(c.topico)
    if (op === 'curriculo') {
      await tutor.startMasterclass(t.id, c.pedido)
    } else {
      // currículo de referência FIXO, aprovado como o usuário aprovaria (sem IA)
      const planId = await tx((db) =>
        exec(db, "INSERT INTO study_plans (topicId, request, status, content, edited, createdAt) VALUES (?, ?, 'proposed', ?, 0, ?)", [t.id, c.pedido, JSON.stringify(c.curriculo), nowIso()])
      )
      await tutor.approvePlan(planId)
      const ref = moduloDeReferencia(c)
      const nodes = await read((db) => repo.treeOrder(all<import('../repo').NodeRow>(db, 'SELECT * FROM study_nodes WHERE topicId = ?', [t.id])))
      const partes = nodes.filter((n) => n.parentId == null)
      const parte = partes.find((p) => p.title === ref.parte.trim().slice(0, 300))
      const node = nodes.find((n) => n.parentId === parte?.id && n.title === ref.modulo.titulo.trim().slice(0, 300))
      if (!node) throw new Error(`Módulo de referência não encontrado na árvore aprovada: ${ref.modulo.titulo}`)
      if (op === 'pratica') {
        await material.prepareNode(t.id, node.id)
      } else {
        const l = await tutor.openLesson(t.id, node.id)
        if (op === 'tutor') {
          await tx((db) => {
            for (const h of c.turnoTutor.historico) {
              exec(db, 'INSERT INTO study_lesson_turns (lessonId, role, content, createdAt) VALUES (?, ?, ?, ?)', [l.lesson.id, h.papel === 'tutor' ? 'tutor' : 'me', h.texto, nowIso()])
            }
          })
        }
        const msg = op === 'tutor' ? c.turnoTutor.mensagem : 'Começar a aula deste módulo.'
        await tutor.sendTurn(l.lesson.id, msg, `lab-${op}-${Date.now()}`)
      }
    }
    for (let i = 0; i < 200 && !capturado; i++) await new Promise((r) => setTimeout(r, 25))
  } finally {
    definirMotorDeTeste(null)
  }
  const cap = capturado as { motor: string; req: ExecucaoIa } | null
  if (!cap) throw new Error(`O fluxo de produção de "${op}" não chegou ao motor.`)
  const { req } = cap
  return {
    chamada: CHAMADA[op],
    motor: cap.motor,
    sistema: req.sistema ?? null,
    prompt: req.prompt,
    entrada: req.sistema ? `${req.sistema}\n\n---\n\n${req.prompt}` : req.prompt,
    modelo: req.modelo ?? '',
    effort: req.effort ?? '',
    schema: req.schemaSaida ?? null,
    timeoutMs: req.timeoutMs ?? null
  }
}
