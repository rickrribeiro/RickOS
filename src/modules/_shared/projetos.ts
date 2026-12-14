import { useEffect, useState } from 'react'

/**
 * Lista de projetos para os módulos que só ESCOLHEM ou MOSTRAM um projeto (TODO/Inbox, Time Tracker, Prompt Runner),
 * lida por `window.api.projects` sem importar o módulo projetos: Projetos depende desses módulos (agrega tarefas,
 * horas e conversas), não o contrário. Ordem e campos são os de `projects:getAll`.
 */
export interface ProjetoResumo {
  id: number
  name: string
  description: string | null
  color: string
  status: string
  archived: number
}

/** Concluído ou encerrado: não recebe sugestão de classificação (mesma regra de `isClosed` em Projetos). */
export const projetoFechado = (p: Pick<ProjetoResumo, 'status'>): boolean => p.status === 'concluido' || p.status === 'encerrado'

/** Lista de projetos, carregada ao montar. */
export function useProjetos(): ProjetoResumo[] {
  const [projetos, setProjetos] = useState<ProjetoResumo[]>([])
  useEffect(() => {
    let vivo = true
    void window.api.projects.getAll().then((lista) => vivo && setProjetos(lista))
    return () => {
      vivo = false
    }
  }, [])
  return projetos
}
