import { create } from 'zustand'
import type { EscopoRadar, EstadoRadar, NovidadeRadar } from '../../../../shared/entretenimentoRadar'
import { novoReqId } from '../lib/rotulos'

/**
 * Estado do Radar. Carregar só LÊ o que está salvo (nunca consulta o Gemini). A única ação que
 * chama a IA é `verificar`, disparada por um clique com confirmação.
 */
interface RadarState {
  estado: EstadoRadar | null
  novidades: NovidadeRadar[]
  dispensadas: boolean
  carregado: boolean
  carregar(): Promise<void>
  mostrarDispensadas(v: boolean): Promise<void>
  verificar(escopo: EscopoRadar): Promise<void>
  marcar(id: number, status: 'nova' | 'vista' | 'dispensada'): Promise<void>
}

const api = (): Window['api']['ent'] => window.api.ent

export const useRadarStore = create<RadarState>((set, get) => ({
  estado: null,
  novidades: [],
  dispensadas: false,
  carregado: false,
  async carregar() {
    const [estado, novidades] = await Promise.all([api().radarEstado(), api().novidades({ dispensadas: get().dispensadas })])
    set({ estado, novidades, carregado: true })
  },
  async mostrarDispensadas(v) {
    set({ dispensadas: v })
    await get().carregar()
  },
  async verificar(escopo) {
    await api().verificar(escopo, novoReqId())
    await get().carregar()
  },
  async marcar(id, status) {
    // otimista: some/volta na hora; o servidor confirma
    set((s) => ({ novidades: s.novidades.map((n) => (n.id === id ? { ...n, status } : n)).filter((n) => s.dispensadas || n.status !== 'dispensada') }))
    await api().marcarNovidade(id, status)
  }
}))
