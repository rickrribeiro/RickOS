/**
 * Estados legados que os contratos (Fase 4: habitos, agentes, automacoes; Fase 5: tarefas, timetracker, financas; Fase 5b:
 * projetos; Fase 7: contatos, viagens; calendar não reenvia nada gravado) recusam quando a interface os reenvia.
 * Só lê; imprime CONTAGENS (nunca conteúdo). Uso no ensaio sobre a cópia restaurada
 * (docs/operacao/ativacao-motor-nativo.md):
 *
 *   npx tsx scripts/estados-legados.ts --dados <cópia>
 *
 * Contagem > 0 não corrompe nada: a linha continua lida e exibida (e o agendamento continua rodando se a hora for
 * válida), mas editar/ligar/desligar aquele item devolve erro 400 até o valor ser corrigido pela própria interface
 * (encurtar o texto, escolher a hora) ou, se não der, por SQL na cópia antes de promover.
 * Tamanhos via length() do SQLite (caracteres); o limite do contrato conta unidades UTF-16 (emoji = 2), então
 * texto com muitos emojis muito perto do limite pode escapar desta contagem. Os casos com `porLinha` (a partir da
 * Fase 5) não têm essa folga: passam cada linha, como a interface a reenvia, pelo PRÓPRIO validador do contrato.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { validarArgs, type DefinicaoDeCanal, type Validador } from '../shared/contratos/rpc'
import { contratoTodos } from '../shared/tarefasContrato'
import { contratoTags, contratoTasks } from '../shared/timetrackerContrato'
import { contratoCategories, contratoFinanceRules, contratoInvestmentGroups, contratoInvestments, contratoTransactions } from '../shared/financasContrato'
import { contratoCycles, contratoMilestones, contratoProjectNotes, contratoProjects } from '../shared/projetosContrato'
import { contratoContacts } from '../shared/contatosContrato'
import { contratoTripDocs, contratoTrips } from '../shared/viagensContrato'

export interface EstadoLegado {
  id: string
  /** Canal que passa a recusar ao reenviar a linha. */
  canal: string
  /** Efeito para o usuário. */
  efeito: string
  /** Contagem direta (SQL). */
  sql?: string
  /** Ou: cada linha do SELECT, montada como o cliente a reenvia, passa pelo validador real do canal. */
  porLinha?: { sql: string; canal: DefinicaoDeCanal<readonly Validador<unknown>[], unknown>; args: (linha: Record<string, unknown>) => unknown[] }
}

const naoInt01 = (c: string): string => `(typeof(${c}) <> 'integer' OR ${c} NOT IN (0, 1))`
const naoNumero = (c: string): string => `typeof(${c}) NOT IN ('integer', 'real')`
const longo = (c: string, max: number): string => `length(${c}) > ${max}`

export const ESTADOS_LEGADOS: readonly EstadoLegado[] = [
  {
    id: 'agendamento-hora-fora-0-23',
    canal: 'jobs:update',
    efeito: 'hora fora de 0–23 (ou não inteira): nunca roda (>23) e não dá para editar nem ligar/desligar',
    sql: `SELECT count(*) FROM scheduled_jobs WHERE typeof(hour) <> 'integer' OR hour < 0 OR hour > 23`
  },
  { id: 'agendamento-textos', canal: 'jobs:update', efeito: 'nome > 500 ou prompt > 100000: não dá para editar', sql: `SELECT count(*) FROM scheduled_jobs WHERE ${longo('name', 500)} OR ${longo('prompt', 100_000)}` },
  { id: 'agendamento-ligado', canal: 'jobs:update', efeito: 'enabled diferente de 0/1', sql: `SELECT count(*) FROM scheduled_jobs WHERE ${naoInt01('enabled')}` },
  { id: 'regra-campos', canal: 'rules:update', efeito: 'params > 4000 ou enabled diferente de 0/1: não dá para editar', sql: `SELECT count(*) FROM rules WHERE ${longo('params', 4_000)} OR ${naoInt01('enabled')}` },
  {
    id: 'habito-campos',
    canal: 'habits:update',
    efeito: 'nome > 500, frequência > 32, meta não numérica ou active diferente de 0/1: não dá para editar nem pausar',
    sql: `SELECT count(*) FROM habits WHERE ${longo('name', 500)} OR ${longo('frequency', 32)} OR ${naoNumero('target')} OR ${naoInt01('active')}`
  },
  {
    id: 'meta-campos',
    canal: 'goals:update',
    efeito: 'título > 500, unidade > 100, alvo/atual não numéricos ou done diferente de 0/1: não dá para editar',
    sql: `SELECT count(*) FROM goals WHERE ${longo('title', 500)} OR ${longo('unit', 100)} OR ${naoNumero('target')} OR ${naoNumero('current')} OR ${naoInt01('done')}`
  },
  {
    id: 'skill-campos',
    canal: 'skills:update',
    efeito: 'nome > 500, descrição/categoria > 2000, tags > 20000 ou conteúdo > 1000000: não dá para editar',
    sql: `SELECT count(*) FROM skills WHERE ${longo('name', 500)} OR ${longo('description', 2_000)} OR ${longo('category', 2_000)} OR ${longo('tags', 20_000)} OR ${longo('content', 1_000_000)}`
  },
  {
    id: 'agente-campos',
    canal: 'agents:update',
    efeito: 'nome > 500, descrição/papel > 2000, prompt > 1000000, listas > 20000 ou projeto não positivo: não dá para editar',
    sql: `SELECT count(*) FROM agents WHERE ${longo('name', 500)} OR ${longo('description', 2_000)} OR ${longo('role', 2_000)} OR ${longo('systemPrompt', 1_000_000)} OR ${longo('defaultSkillIds', 20_000)} OR ${longo('tags', 20_000)} OR (projectId IS NOT NULL AND (typeof(projectId) <> 'integer' OR projectId <= 0))`
  },
  {
    id: 'tarefa-campos',
    canal: 'todos:update',
    efeito: 'título > 2000, notas > 100000, status/tipo > 64, prioridade não inteira, vencimento > 32, projeto não positivo ou recorrência > 1000: não dá para editar nem mudar o status (o Inbox e a página TODO reenviam a linha)',
    porLinha: {
      sql: 'SELECT id, title, notes, status, priority, dueDate, projectId, recurrence, type FROM todos',
      canal: contratoTodos.canais.update,
      // como o todoStore (setStatus/update) e o editor reenviam a linha
      args: (r) => [r.id, r.title, r.notes, r.status, r.priority, r.dueDate, r.projectId, r.recurrence, r.type]
    }
  },
  {
    id: 'tag-campos',
    canal: 'tags:update',
    efeito: 'nome > 500, cor > 64 ou produtividade não inteira: não dá para editar a tag',
    porLinha: { sql: 'SELECT id, name, color, isProductive FROM tags', canal: contratoTags.canais.update, args: (r) => [r.id, r.name, r.color, r.isProductive] }
  },
  {
    id: 'tarefa-cronometrada-campos',
    canal: 'tasks:update',
    efeito: 'título > 2000, tag/tag secundária não positiva ou horários > 64: não dá para editar a tarefa na linha do tempo (parar e excluir continuam)',
    porLinha: {
      sql: 'SELECT id, title, tagId, secondaryTagId, startTime, endTime FROM tasks',
      canal: contratoTasks.canais.update,
      // como o editor da linha do tempo reenvia a linha
      args: (r) => [r.id, r.title, r.tagId, r.secondaryTagId, r.startTime, r.endTime]
    }
  },
  // Finanças (Fase 5): como a interface reenvia cada linha ao editar (accounts:update não tem chamador no front)
  {
    id: 'categoria-campos',
    canal: 'categories:update',
    efeito: 'nome > 500 ou cor > 64: não dá para editar a categoria (excluir continua)',
    porLinha: { sql: 'SELECT id, name, color FROM categories', canal: contratoCategories.canais.update, args: (r) => [r.id, r.name, r.color] }
  },
  {
    id: 'transacao-campos',
    canal: 'transactions:update',
    efeito: 'conta/categoria não positiva, valor não numérico, moeda/tipo > 64, descrição > 10000 ou data > 64: não dá para editar a transação (ignorar, natureza e excluir continuam)',
    porLinha: {
      sql: 'SELECT id, accountId, categoryId, amount, currency, type, description, date FROM transactions',
      canal: contratoTransactions.canais.update,
      // como o TransactionEditor reenvia a linha
      args: (r) => [r.id, r.accountId, r.categoryId, r.amount, r.currency, r.type, r.description, r.date]
    }
  },
  {
    id: 'regra-financeira-campos',
    canal: 'financeRules:update',
    efeito: 'categoria não positiva ou palavras-chave > 10000: não dá para editar nem ligar/desligar a regra (excluir continua)',
    porLinha: { sql: 'SELECT id, categoryId, keywords, active FROM finance_rules', canal: contratoFinanceRules.canais.update, args: (r) => [r.id, r.categoryId, r.keywords, !!r.active] }
  },
  {
    id: 'grupo-investimento-campos',
    canal: 'investmentGroups:update',
    efeito: 'chave > 200, nome > 500 ou ícone > 64: não dá para editar o grupo',
    porLinha: { sql: 'SELECT key, label, icon FROM investment_groups', canal: contratoInvestmentGroups.canais.update, args: (r) => [r.key, r.label, r.icon] }
  },
  {
    id: 'investimento-nome',
    canal: 'investments:rename',
    efeito: 'nome > 500: renomear para o mesmo nome é recusado (renomear para um nome válido corrige)',
    porLinha: { sql: 'SELECT id, name FROM investments', canal: contratoInvestments.canais.rename, args: (r) => [r.id, r.name] }
  },
  {
    id: 'projeto-campos',
    canal: 'projects:update',
    efeito: 'nome > 500, cor/estágio > 64, arquivado fora de 0/1 ou caminho > 4096: não dá para editar o projeto pelo formulário (patch campo a campo, situação e excluir continuam)',
    porLinha: {
      sql: 'SELECT id, name, description, githubRepoUrl, color, archived, claudeCommand, localPath, stage, businessModel, pricing, audience FROM projects',
      canal: contratoProjects.canais.update,
      // como o ProjectEditor reenvia a linha
      args: (r) => [r.id, r.name, r.description, r.githubRepoUrl, r.color, r.archived, r.claudeCommand, r.localPath, r.stage, r.businessModel, r.pricing, r.audience]
    }
  },
  {
    id: 'marco-campos',
    canal: 'milestones:update',
    efeito: 'título > 500, ciclo não positivo ou data > 64: não dá para editar o marco (marcar feito e excluir continuam)',
    porLinha: { sql: 'SELECT id, title, targetDate, cycleId, description FROM project_milestones', canal: contratoMilestones.canais.update, args: (r) => [r.id, r.title, r.targetDate, r.cycleId, r.description] }
  },
  {
    id: 'ciclo-campos',
    canal: 'cycles:update',
    efeito: 'nome > 500 ou prazo > 64: não dá para editar o ciclo (estender, encerrar e excluir continuam)',
    porLinha: { sql: 'SELECT id, name, goal, dueDate FROM project_cycles', canal: contratoCycles.canais.update, args: (r) => [r.id, r.name, r.goal, r.dueDate] }
  },
  {
    id: 'nota-de-projeto-campos',
    canal: 'projectNotes:save',
    efeito: 'tipo > 64, título > 500, fixada fora de 0/1 ou projeto não positivo: não dá para editar a nota (excluir continua)',
    porLinha: {
      sql: 'SELECT id, projectId, kind, title, body, url, pinned FROM project_notes',
      canal: contratoProjectNotes.canais.save,
      args: (r) => [{ id: r.id, projectId: r.projectId, kind: r.kind, title: r.title, body: r.body, url: r.url, pinned: r.pinned }]
    }
  },
  {
    id: 'contato-campos',
    canal: 'contacts:update',
    efeito: 'nome > 500, local > 480, país/estado > 120, datas > 40 ou interesses/contexto > 20000: não dá para editar o contato (registrar conversa e excluir continuam)',
    porLinha: {
      sql: 'SELECT id, name, location, country, state, birthday, interests, context, lastContactAt, nextFollowUp FROM contacts',
      canal: contratoContacts.canais.update,
      args: (r) => [r.id, r.name, r.location, r.country, r.state, r.birthday, r.interests, r.context, r.lastContactAt, r.nextFollowUp]
    }
  },
  {
    id: 'viagem-campos',
    canal: 'trips:update',
    efeito: 'origem/destino > 500, datas > 32, orçamento não numérico ou moeda/status > 64: não dá para editar a viagem (excluir continua)',
    porLinha: {
      sql: 'SELECT id, origin, destination, startDate, endDate, budget, currency, status FROM trips',
      canal: contratoTrips.canais.update,
      args: (r) => [r.id, r.origin, r.destination, r.startDate, r.endDate, r.budget, r.currency, r.status]
    }
  },
  {
    id: 'documento-de-viagem-item',
    canal: 'tripDocs:set',
    efeito: 'item > 500 ou viagem não positiva: não dá para marcar/desmarcar o item (ele continua listado)',
    porLinha: { sql: 'SELECT tripId, item FROM trip_documents', canal: contratoTripDocs.canais.set, args: (r) => [r.tripId, r.item, 1] }
  },
  { id: 'id-longo', canal: 'skills:*, agents:*', efeito: 'id > 200 caracteres: não dá para editar, favoritar, exportar nem excluir', sql: `SELECT (SELECT count(*) FROM skills WHERE ${longo('id', 200)}) + (SELECT count(*) FROM agents WHERE ${longo('id', 200)})` }
]

/** Contagem por caso (tabela inexistente = 0: banco antigo sem o módulo). */
export function contarEstadosLegados(arquivo: string): Record<string, number> {
  const db = new DatabaseSync(arquivo, { readOnly: true })
  try {
    return Object.fromEntries(
      ESTADOS_LEGADOS.map((e) => {
        try {
          if (e.porLinha) {
            const { sql, canal, args } = e.porLinha
            let n = 0
            for (const linha of db.prepare(sql).iterate() as Iterable<Record<string, unknown>>) if (!validarArgs(canal, args(linha)).ok) n++
            return [e.id, n]
          }
          return [e.id, Number(Object.values(db.prepare(e.sql!).get() ?? {})[0] ?? 0)]
        } catch (err) {
          if (/no such (table|column)/.test(String(err))) return [e.id, 0]
          throw err
        }
      })
    )
  } finally {
    db.close()
  }
}

const arg = (n: string): string | undefined => {
  const i = process.argv.indexOf(n)
  return i >= 0 ? process.argv[i + 1] : undefined
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename ?? '')) {
  const dadosArg = arg('--dados')
  if (!dadosArg || !fs.existsSync(path.join(dadosArg, 'timetracker.db'))) {
    console.error('uso: estados-legados.ts --dados <cópia restaurada com timetracker.db>')
    process.exit(2)
  }
  const dados = fs.realpathSync(dadosArg)
  const padrao = process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support', 'time-tracker') : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'time-tracker')
  if (fs.existsSync(padrao) && fs.realpathSync(padrao) === dados) {
    console.error('pasta de dados real: rode na cópia restaurada do ensaio')
    process.exit(2)
  }
  const r = contarEstadosLegados(path.join(dados, 'timetracker.db'))
  for (const e of ESTADOS_LEGADOS) console.log(`${r[e.id] ? 'ATENÇÃO' : 'ok     '} ${String(r[e.id]).padStart(4)}  ${e.id} (${e.canal}): ${e.efeito}`)
  process.exit(0)
}
