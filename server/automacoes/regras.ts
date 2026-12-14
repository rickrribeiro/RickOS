import { getSetting, setSetting } from '../configuracoes'
import { escritasIndependentes } from '../database/autocommit'
import { notify } from '../services/notifications'
import type { Rule } from '../../shared/automacoes'
import { contarRevisoesVencidas } from '../estudos/publico'
import { getTasksForRange } from '../timetracker/publico'
import { nomeDaCategoria, orcamentosDoMes, transacoesDoMes } from '../financas/publico'
import { criarNoInbox } from './inbox'
import { getRules, setRuleFired } from './repo'
import type { PortasDasAutomacoes } from './portas'

/**
 * Motor de regras (job `automacoes.regras`): a cada minuto avalia as regras ligadas e, quando uma dispara,
 * notifica e/ou cria um item no Inbox e grava `lastFiredAt`. Movido de server/rpc.ts sem mudança de decisão; os
 * dados de outros domínios chegam pelas portas. Erro numa regra não impede as outras.
 */

type Params = { minutes?: number; startHour?: number; endHour?: number; count?: number; percent?: number; days?: number }

/** A notificação, o item no Inbox e o `lastFiredAt` de uma regra são avisos independentes (sem tudo-ou-nada). */
const MOTIVO = 'regra: notificação, item no Inbox e lastFiredAt são avisos independentes'

const notificar = (title: string, body: string, page: string): void => void notify({ title, body, source: 'automacao', page })

/**
 * Identidade do aviso de orçamento (6E.2): regra + mês + categoria. Antes, enquanto o mês seguia estourado, a regra
 * criava um item novo no Inbox a cada 24 h para as mesmas categorias. Agora só avisa a categoria que passou do limite
 * pela primeira vez no mês. Persistido (sobrevive ao reinício): `{ <regra>: { mes, categorias } }`.
 */
const CHAVE_ORCAMENTO = 'automacoes_orcamento_avisado'
type AvisosDeOrcamento = Record<string, { mes: string; categorias: number[] }>
async function avisosDeOrcamento(): Promise<AvisosDeOrcamento> {
  try {
    return JSON.parse((await getSetting('automacoes_orcamento_avisado')) || '{}') as AvisosDeOrcamento
  } catch {
    return {}
  }
}
const mesDe = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`

export async function avaliarRegras(p: PortasDasAutomacoes, agora: Date = new Date()): Promise<void> {
  const rules = (await getRules()).filter((r) => r.enabled)
  for (const r of rules) {
    let params: Params = {}
    try {
      params = JSON.parse(r.params)
    } catch {
      // ignore
    }
    const last = r.lastFiredAt ? new Date(r.lastFiredAt).getTime() : 0
    try {
      await escritasIndependentes(MOTIVO, () => avaliar(p, r, params, last, agora))
    } catch {
      // ignore this rule's error, keep evaluating others
    }
  }
}

async function avaliar(p: PortasDasAutomacoes, r: Rule, params: Params, last: number, agora: Date): Promise<void> {
  const now = agora.getTime()
  const disparou = (): Promise<void> => setRuleFired(r.id, new Date(now).toISOString())
  if (r.type === 'idle_productive') {
    const minutes = params.minutes ?? 45
    const startHour = params.startHour ?? 9
    const endHour = params.endHour ?? 18
    const h = agora.getHours()
    if (h < startHour || h >= endHour) return
    if (now - last < minutes * 60000) return
    const start = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate()).toISOString()
    const end = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + 1).toISOString()
    const productive = (await getTasksForRange(start, end)).filter((t) => (t.tagIsProductive ?? 0) !== 0)
    if (productive.some((t) => !t.endTime)) return // productive task running now
    let lastEnd = 0
    for (const t of productive) {
      const e = t.endTime ? new Date(t.endTime).getTime() : 0
      if (e > lastEnd) lastEnd = e
    }
    const workStart = new Date(agora)
    workStart.setHours(startHour, 0, 0, 0)
    const ref = lastEnd || workStart.getTime()
    if (now - ref >= minutes * 60000) {
      notificar('⏳ Hora de focar?', `Você está há ~${Math.round((now - ref) / 60000)}min sem tarefa produtiva.`, 'timeline')
      await disparou()
    }
  } else if (r.type === 'due_flashcards') {
    const count = params.count ?? 30
    if (now - last < 6 * 3600 * 1000) return
    const due = await contarRevisoesVencidas(agora)
    if (due > count) {
      notificar('🔁 Revisões acumulando', `${due} flashcards vencidos — hora de revisar.`, 'estudos-review')
      await disparou()
    }
  } else if (r.type === 'stale_branches') {
    const days = params.days ?? 3
    if (now - last < 24 * 3600 * 1000) return
    const lost = (await p.branches()).filter((b) => (b.status === 'risk' || b.status === 'forgotten') && (b.idleDays ?? 0) >= days)
    if (lost.length) {
      const repos = [...new Set(lost.map((b) => b.repoName))]
      notificar(
        '🌿 Trabalho esquecido em branches',
        `${lost.length} branch(es) parada(s) há ${days}+ dias com código não entregue: ${repos.slice(0, 4).join(', ')}${repos.length > 4 ? '…' : ''}`,
        'worktrees'
      )
      await disparou()
    }
  } else if (r.type === 'budget_threshold') {
    const percent = params.percent ?? 80
    if (now - last < 24 * 3600 * 1000) return
    const month = mesDe(agora)
    const budgets = await orcamentosDoMes(month)
    if (!budgets.length) return
    const spent: Record<number, number> = {}
    for (const t of await transacoesDoMes(month)) if (t.type === 'expense' && t.categoryId != null && t.contaNosTotais) spent[t.categoryId] = (spent[t.categoryId] ?? 0) + t.amount
    const avisos = await avisosDeOrcamento()
    const jaAvisadas = new Set(avisos[r.id]?.mes === month ? avisos[r.id].categorias : [])
    const crossed = budgets.filter((b) => b.categoryId != null && b.amount > 0 && ((spent[b.categoryId] ?? 0) / b.amount) * 100 > percent && !jaAvisadas.has(b.categoryId))
    if (crossed.length) {
      const names = await Promise.all(crossed.map(async (b) => (await nomeDaCategoria(b.categoryId!)) ?? `#${b.categoryId}`))
      await criarNoInbox(`Revisar orçamento: ${names.join(', ')} passou de ${percent}%`, 'Gerado por regra automática', 'rule', 2)
      notificar('💸 Orçamento estourando', `${names.join(', ')} passou de ${percent}%.`, 'budget')
      // marca depois do efeito (pelo menos uma vez): numa queda entre os dois, o pior caso é um item repetido
      avisos[r.id] = { mes: month, categorias: [...jaAvisadas, ...crossed.map((b) => b.categoryId!)] }
      await setSetting(CHAVE_ORCAMENTO, JSON.stringify(avisos))
      await disparou()
    }
  }
}
