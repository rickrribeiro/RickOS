/**
 * Diferencial de Projetos (Fase 5, complemento B): roteiro representativo do domínio (projetos, repositórios de
 * workspace, marcos, situação e próxima ação com tarefa vinculada, histórico, ciclos, notas, vínculos de TODOs,
 * delegações, fusão e exclusão) e das leituras, sobre banco sintético novo com relógio, fuso e IDs fixos. Nada de
 * git, rede nem arquivo: caminhos são sintéticos. Referência gerada ANTES de mover o código; regerar só com
 * mudança intencional: RICKOS_GRAVAR_REFERENCIA=1.
 *
 * O detector de autocommit fica como em produção (desligado): patchProject grava mais de uma vez fora de tx
 * (registrado em atomicidade-escritas.test.ts) e o diferencial compara comportamento, não atomicidade.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { it } from 'node:test'
import { compararComReferencia, dumpDoArquivo, fixarRelogioEIds, leiturasNoDump } from '../../__tests__/fixtures/diferencial'

process.env.TZ = 'UTC'
const REFERENCIA = path.join(__dirname, 'fixtures', 'diferencial.json')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-proj-diferencial-'))
process.env.RICKOS_DATA_DIR = dir
fixarRelogioEIds('2026-05-04T09:30:00.000Z')

/** Funções do domínio, de onde estiverem (o roteiro não muda quando o código muda de arquivo). */
async function proj() {
  return { ...(await import('../../database/queries')), ...(await import('../repo')) }
}

it('Projetos: mesmo roteiro → mesmo arquivo gravado e mesmas leituras', async () => {
  const q = await proj()
  const sql = await import('../../database/sql')
  ;(await import('../../database/autocommit')).definirModoDoDetector('desligado')
  const tarefas = await import('../../tarefas/repo')
  const tt = await import('../../timetracker/repo')
  const leituras: unknown[] = []
  const ler = async (nome: string, f: () => Promise<unknown>): Promise<void> => void leituras.push([nome, await f()])

  const app = await q.createProject('App Sintético', 'descrição', 'https://example.com/org/app', '#112233', 'claude-falso', '/caminho/sintetico/app', 'mvp', 'assinatura', 'R$ 9,90', 'devs')
  const lab = await q.createProject('Lab Sintético', null, null, '#445566')
  const velho = await q.createProject('Velho Sintético', 'texto do velho', 'https://example.com/org/velho', '#778899', null, '/caminho/sintetico/ws/velho')
  const apagar = await q.createProject('Efêmero', null, null, '#000000')
  await q.updateProject(lab.id, 'Lab Sintético 2', 'nova descrição', null, '#445567', 0, null, '/caminho/sintetico/lab', 'ideia', null, null, 'eu')
  await q.setProjectStage(lab.id, 'validacao')
  await q.setProjectRepos(lab.id, [
    { name: 'web', path: '/caminho/sintetico/ws/web', githubRepoUrl: 'https://example.com/org/web' },
    { name: 'velho', path: '/caminho/sintetico/ws/velho', githubRepoUrl: null }
  ])
  await q.setProjectRepos(lab.id, [
    { name: 'web', path: '/caminho/sintetico/ws/web', githubRepoUrl: 'https://example.com/org/web' },
    { name: 'velho', path: '/caminho/sintetico/ws/velho', githubRepoUrl: 'https://example.com/org/velho' },
    { name: 'api', path: '/caminho/sintetico/ws/api', githubRepoUrl: null }
  ])

  // marcos e ciclos
  const m1 = await q.createProjectMilestone(app.id, 'Beta', '2026-06-01')
  const m2 = await q.createProjectMilestone(app.id, 'Lançamento', null)
  await q.toggleProjectMilestone(m1.id, 1)
  const ciclo = await q.createProjectCycle(app.id, 'Ciclo 1', 'entregar beta', '2026-05-01', '2026-05-31')
  await q.updateProjectMilestone(m2.id, 'Lançamento público', '2026-07-01', ciclo.id, 'descrição do marco')
  await q.updateProjectCycle(ciclo.id, 'Ciclo 1 (beta)', 'entregar o beta', '2026-06-07')
  await q.extendProjectCycle(ciclo.id, '2026-06-14', 'atrasou')
  await q.setCycleChangelog(ciclo.id, '- item sintético')
  await q.closeProjectCycle(ciclo.id, 'concluido', 'foi bem')
  const ciclo2 = await q.createProjectCycle(lab.id, 'Ciclo descartado', null, '2026-05-01', null)
  await q.deleteProjectCycle(ciclo2.id)
  await q.deleteProjectMilestone((await q.createProjectMilestone(lab.id, 'apagar', null)).id)

  // situação, próxima ação (com tarefa), patch, histórico
  await q.setProjectStatus(app.id, 'foco', { nextAction: 'escrever testes' })
  await q.completeNextAction(app.id, 'publicar beta', 'P')
  await q.patchProject(app.id, { whereLeftOff: 'parei no deploy', blocker: 'falta chave', blockerNeed: 'pedir acesso', finishLine: '100 usuários', priority: 2, nome_invalido: 'x' } as never)
  await q.patchProject(app.id, { nextAction: 'revisar PR', nextActionTodoId: null }, { linkTodo: true })
  await q.patchProject(app.id, { blocker: '' })
  await q.setProjectStatus(lab.id, 'pausado', { reason: 'sem tempo', resumeAt: '2026-08-01', resumeCondition: 'férias' })
  await q.addProjectEvent(lab.id, 'nota', 'evento manual', null, null)

  // notas, TODOs, horas e delegações
  // BUG registrado (Fase 5, não corrigido): nota 'decisao' grava também o evento e devolve a linha de
  // project_notes com o id do EVENTO (lastInsertId depois do segundo INSERT): outra nota ou null. O retorno
  // atual fica fixado na referência ('retornoDaDecisao'); a nota em si é gravada certo.
  leituras.push(['retornoDaDecisao', await q.saveProjectNote({ projectId: app.id, kind: 'decisao', title: 'Decisão', body: 'corpo', url: null, pinned: 1 })])
  const nota = await q.saveProjectNote({ projectId: app.id, kind: 'nota', title: 'Nota', body: 'corpo', url: null, pinned: 1 })
  await q.saveProjectNote({ id: nota.id, projectId: app.id, kind: 'nota', title: 'Nota editada', body: 'corpo 2', url: 'https://example.com/doc' })
  await q.deleteProjectNote((await q.saveProjectNote({ projectId: lab.id, kind: 'nota', title: 'apagar', body: null, url: null })).id)
  const todoA = await tarefas.createTodo('tarefa A', null, 'todo', 'manual', 1, null, null)
  const todoB = await tarefas.createTodo('tarefa B', null, 'todo', 'manual', 0, null, null)
  await q.linkTodosToProject([todoA.id, todoB.id], app.id, m1.id)
  await q.setTodoMilestone(todoB.id, m2.id)
  await q.linkTodosToProject([todoB.id], null)
  const tag = await tt.createTag('tag sintética', '#123123', 1)
  await tt.createTask('trabalho', tag.id, null, '2026-05-02T10:00:00.000Z', '2026-05-02T11:30:00.000Z', null, app.id)
  await tt.createTask('sem projeto', tag.id, null, '2026-05-03T10:00:00.000Z', '2026-05-03T10:45:00.000Z')
  await tt.setTagProject(tag.id, lab.id)
  const dele = await q.createDelegation({ projectId: app.id, action: 'corrigir bug', instructions: 'ver issue', repoPath: '/caminho/sintetico/app', branch: 'rickos/fix', worktreePath: '/caminho/sintetico/wt', baseRef: 'main' })
  await q.updateDelegation(dele.id, { status: 'done', output: 'ok', prUrl: 'https://example.com/pr/1', finishedAt: '2026-05-04T09:31:00.000Z' })

  await ler('projetos', () => q.getProjects())
  await ler('projeto', () => q.getProject(app.id))
  await ler('repos', () => q.getProjectRepos())
  await ler('reposDoLab', () => q.getProjectRepos(lab.id))
  await ler('marcos', () => q.getProjectMilestones())
  await ler('ciclos', () => q.getProjectCycles())
  await ler('ciclosDoApp', () => q.getProjectCycles(app.id))
  await ler('ciclo', () => q.getProjectCycle(ciclo.id))
  await ler('eventos', () => q.getProjectEvents())
  await ler('eventosDoLab', () => q.getProjectEvents(lab.id, 5))
  await ler('notas', () => q.getProjectNotes(app.id))
  await ler('numeros', () => q.getProjectNumbers())
  await ler('tarefasDoApp', () => q.getProjectTasks(app.id))
  await ler('horas', () => q.getProjectHours('2026-05-01T00:00:00.000Z', '2026-05-05T00:00:00.000Z'))
  await ler('tagsSemProjeto', () => q.getUnlinkedTagHours())
  await ler('delegacao', () => q.getDelegation(dele.id))
  await ler('delegacoes', () => q.getDelegations())
  await ler('refsDoVelho', () => q.projectRefCounts(velho.id))
  leituras.push(['dumpAntesDaFusao', await dumpDoArquivo(path.join(dir, 'timetracker.db'))])

  // fusão e exclusão (destrutivas, por último)
  await sql.tx((c) => c.run("INSERT INTO todos (title, status, projectId, createdAt) VALUES ('do velho', 'todo', ?, '2026-05-01T00:00:00.000Z')", [velho.id]))
  await q.absorbProject(lab.id, velho.id)
  await q.deleteProject(apagar.id)
  await ler('projetosDepois', () => q.getProjects())
  await ler('notasDoLab', () => q.getProjectNotes(lab.id))

  const dump = await dumpDoArquivo(path.join(dir, 'timetracker.db'))
  leiturasNoDump(dump, '__leituras', leituras)
  compararComReferencia(dump, REFERENCIA)
})
