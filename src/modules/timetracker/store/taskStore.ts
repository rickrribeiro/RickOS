import { create } from 'zustand'
import type { TaskWithTag } from '../../../../shared/timetracker'
import { localDayStartISO, localDayEndISO } from '@/utils/dates'

/** Sessão do timer que terminou ou foi trocada, para quem quer reagir (ex.: Projetos pede o contexto). */
export type SessaoAnterior = { projectId?: number | null; title: string; startTime: string } | null
export type AoTrocarSessao = (anterior: SessaoAnterior, proximoProjetoId: number | null) => void
const ouvintes = new Set<AoTrocarSessao>()
/** Registra quem reage ao fim/troca de sessão; devolve o cancelamento. */
export function aoTrocarSessao(f: AoTrocarSessao): () => void {
  ouvintes.add(f)
  return () => void ouvintes.delete(f)
}
const avisarTroca: AoTrocarSessao = (anterior, proximo) => {
  for (const f of ouvintes) f(anterior, proximo)
}

interface TaskState {
  activeTask: TaskWithTag | null
  todayTasks: TaskWithTag[]
  isLoading: boolean

  setActiveTask: (task: TaskWithTag | null) => void
  setTodayTasks: (tasks: TaskWithTag[]) => void
  setLoading: (v: boolean) => void

  startTask: (title: string, tagId: number | null, secondaryTagId?: number | null, studyNodeId?: number | null, projectId?: number | null) => Promise<void>
  stopActiveTask: () => Promise<void>
  /** Alternância em andamento: o botão fica desabilitado (evita clique duplo). */
  togglingMode: boolean
  /** Trabalho ativo ⇄ IA rodando na tarefa rodando: mesma atividade, novo intervalo, cronômetro do zero. */
  toggleAutonomousAI: () => Promise<void>
  refreshTasks: (date: string) => Promise<void>
  refreshActive: () => Promise<void>
  deleteTask: (id: number) => Promise<void>
  updateTask: (
    id: number,
    title: string,
    tagId: number | null,
    secondaryTagId: number | null,
    startTime: string,
    endTime: string | null,
    isAutonomousAI?: boolean
  ) => Promise<void>
}

export const useTaskStore = create<TaskState>((set, get) => ({
  activeTask: null,
  todayTasks: [],
  isLoading: false,

  setActiveTask: (task) => set({ activeTask: task }),
  setTodayTasks: (tasks) => set({ todayTasks: tasks }),
  setLoading: (v) => set({ isLoading: v }),

  refreshActive: async () => {
    const active = await window.api.tasks.getActive()
    set({ activeTask: active })
  },

  refreshTasks: async (date: string) => {
    set({ isLoading: true })
    const tasks = await window.api.tasks.getForRange(localDayStartISO(date), localDayEndISO(date))
    set({ todayTasks: tasks, isLoading: false })
  },

  startTask: async (title: string, tagId: number | null, secondaryTagId: number | null = null, studyNodeId: number | null = null, projectId: number | null = null) => {
    const prev = get().activeTask
    await window.api.tasks.start(title, tagId, secondaryTagId, undefined, studyNodeId, projectId)
    await get().refreshActive()
    avisarTroca(prev, get().activeTask?.projectId ?? null)
  },

  stopActiveTask: async () => {
    const { activeTask } = get()
    if (!activeTask) return
    await window.api.tasks.stop(activeTask.id)
    await get().refreshActive()
    // ao encerrar o timer de um projeto: sugere salvar "onde parei" + próximo passo
    avisarTroca(activeTask, null)
  },

  togglingMode: false,
  // Sem avisarTroca: a atividade continua a mesma (só o modo do intervalo muda), então não é fim de sessão para Projetos.
  // O servidor ignora um id que já não é o da tarefa rodando; a releitura mostra o estado real nos dois casos.
  toggleAutonomousAI: async () => {
    const { activeTask, togglingMode } = get()
    if (!activeTask || togglingMode) return
    set({ togglingMode: true })
    try {
      await window.api.tasks.toggleAutonomousAI(activeTask.id)
      await get().refreshActive()
    } finally {
      set({ togglingMode: false })
    }
  },

  deleteTask: async (id: number) => {
    await window.api.tasks.delete(id)
  },

  updateTask: async (
    id: number,
    title: string,
    tagId: number | null,
    secondaryTagId: number | null,
    startTime: string,
    endTime: string | null,
    isAutonomousAI?: boolean
  ) => {
    await window.api.tasks.update(id, title, tagId, secondaryTagId, startTime, endTime, isAutonomousAI)
  }
}))
