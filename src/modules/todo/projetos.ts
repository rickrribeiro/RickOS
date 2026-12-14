import { useEffect, useState } from 'react'

/**
 * Projetos como o TODO e o Inbox os usam (escolher, mostrar e classificar), lidos pelo contrato
 * `window.api.projects` sem importar o módulo projetos: projetos depende de tarefas (agrega e fecha as tarefas da
 * próxima ação), não o contrário. Ordem e campos são os de `projects:getAll`.
 */
export interface ProjetoDaTarefa {
  id: number
  name: string
  description: string | null
  color: string
  status: string
}

/** Concluído ou encerrado: não recebe sugestão de classificação (mesma regra de `isClosed` em Projetos). */
export const projetoFechado = (p: Pick<ProjetoDaTarefa, 'status'>): boolean => p.status === 'concluido' || p.status === 'encerrado'

/** Lista de projetos, carregada ao montar. */
export function useProjetos(): ProjetoDaTarefa[] {
  const [projetos, setProjetos] = useState<ProjetoDaTarefa[]>([])
  useEffect(() => {
    let vivo = true
    void window.api.projects.getAll().then((lista) => vivo && setProjetos(lista))
    return () => {
      vivo = false
    }
  }, [])
  return projetos
}
