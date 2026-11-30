import { create } from 'zustand'
import type { Franquia, FranquiaInput, ObraInput, ObraResumo, Passo, Progresso } from '../../../../shared/entretenimento'
import { DIAS_ESQUECIDA, PRAZOS_ESQUECIDA } from '../../../../shared/entretenimento'
import { novoReqId } from '../lib/rotulos'

const PREF_DIAS = 'ent_dias_esquecida'
const diasValidos = (v: string | null | undefined): number => {
  const n = Number(v)
  return (PRAZOS_ESQUECIDA as readonly number[]).includes(n) ? n : DIAS_ESQUECIDA
}

/**
 * Estado do Entretenimento. Escritas aplicam a resposta do servidor na hora (sem recarregar a
 * lista); o evento `ent:updated` (outro cliente, ou outra aba) dispara um recarregamento leve.
 * `pendentes` bloqueia cliques repetidos na mesma obra enquanto a gravação não volta.
 */
interface EntState {
  obras: ObraResumo[]
  franquias: Franquia[]
  carregado: boolean
  carregando: boolean
  erro: string | null
  pendentes: Record<number, boolean>
  /** Prazo do "ficou para trás" (preferência `ent_dias_esquecida`). */
  diasEsquecida: number
  /** Último "desfazer" disponível (toast). */
  desfazer: { token: string; texto: string } | null
  carregar(): Promise<void>
  definirDiasEsquecida(dias: number): Promise<void>
  aplicar(o: ObraResumo): void
  criar(input: ObraInput): Promise<ObraResumo>
  atualizar(id: number, patch: Partial<Omit<ObraInput, 'tipo' | 'progresso'>>): Promise<ObraResumo>
  excluir(id: number): Promise<void>
  avancar(id: number, passo: Passo, texto: (o: ObraResumo) => string): Promise<ObraResumo | null>
  definirProgresso(id: number, p: Partial<Progresso>, correcao: boolean, texto: (o: ObraResumo) => string): Promise<ObraResumo | null>
  desfazerUltimo(): Promise<void>
  limparDesfazer(): void
  novoCiclo(id: number): Promise<void>
  editarCiclo(obraId: number, cicloId: number, datas: { iniciadoEm?: string; terminadoEm?: string }): Promise<void>
  criarFranquia(input: FranquiaInput): Promise<Franquia>
  atualizarFranquia(id: number, patch: Partial<FranquiaInput>): Promise<Franquia>
  excluirFranquia(id: number): Promise<void>
  definirCapa(alvo: 'obra' | 'franquia', id: number, base64: string): Promise<void>
  removerCapa(alvo: 'obra' | 'franquia', id: number): Promise<void>
}

const api = (): Window['api']['ent'] => window.api.ent

export const useEntStore = create<EntState>((set, get) => {
  const marcar = (id: number, v: boolean): void => set((s) => ({ pendentes: { ...s.pendentes, [id]: v } }))
  /** Uma ação por obra de cada vez: o segundo clique enquanto a primeira grava é ignorado. */
  async function exclusivo<T>(id: number, fn: () => Promise<T>): Promise<T | null> {
    if (get().pendentes[id]) return null
    marcar(id, true)
    try {
      return await fn()
    } finally {
      marcar(id, false)
    }
  }
  const recarregarFranquias = async (): Promise<void> => set({ franquias: await api().franquias() })

  return {
    obras: [],
    franquias: [],
    carregado: false,
    carregando: false,
    erro: null,
    pendentes: {},
    desfazer: null,
    diasEsquecida: DIAS_ESQUECIDA,

    async carregar() {
      set({ carregando: true })
      try {
        const [obras, franquias, dias] = await Promise.all([api().listar(), api().franquias(), window.api.settings.get(PREF_DIAS).catch(() => null)])
        set({ obras, franquias, carregado: true, erro: null, diasEsquecida: diasValidos(dias) })
      } catch (e) {
        set({ erro: e instanceof Error ? e.message : String(e) })
      } finally {
        set({ carregando: false })
      }
    },

    async definirDiasEsquecida(dias) {
      const d = diasValidos(String(dias))
      set({ diasEsquecida: d })
      await window.api.settings.set(PREF_DIAS, String(d))
    },

    aplicar(o) {
      set((s) => {
        const i = s.obras.findIndex((x) => x.id === o.id)
        if (i < 0) return { obras: [...s.obras, o] }
        const obras = s.obras.slice()
        obras[i] = o
        return { obras }
      })
    },

    async criar(input) {
      const o = await api().criar(input, novoReqId())
      get().aplicar(o)
      return o
    },
    async atualizar(id, patch) {
      const o = await api().atualizar(id, patch)
      get().aplicar(o)
      return o
    },
    async excluir(id) {
      await api().excluir(id)
      set((s) => ({ obras: s.obras.filter((o) => o.id !== id) }))
    },

    avancar(id, passo, texto) {
      const reqId = novoReqId()
      return exclusivo(id, async () => {
        const r = await api().avancar(id, passo, reqId)
        get().aplicar(r.obra)
        set({ desfazer: r.desfazer ? { token: r.desfazer, texto: texto(r.obra) } : null })
        return r.obra
      })
    },
    definirProgresso(id, p, correcao, texto) {
      const reqId = novoReqId()
      return exclusivo(id, async () => {
        const r = await api().progresso(id, p, { correcao }, reqId)
        get().aplicar(r.obra)
        set({ desfazer: r.desfazer ? { token: r.desfazer, texto: texto(r.obra) } : null })
        return r.obra
      })
    },
    async desfazerUltimo() {
      const d = get().desfazer
      if (!d) return
      set({ desfazer: null })
      get().aplicar(await api().desfazer(d.token))
    },
    limparDesfazer: () => set({ desfazer: null }),
    async novoCiclo(id) {
      const reqId = novoReqId()
      await exclusivo(id, async () => get().aplicar(await api().novoCiclo(id, reqId)))
    },

    async editarCiclo(obraId, cicloId, datas) {
      await exclusivo(obraId, async () => get().aplicar(await api().editarCiclo(cicloId, datas)))
    },

    async criarFranquia(input) {
      const f = await api().criarFranquia(input, novoReqId())
      await recarregarFranquias()
      return f
    },
    async atualizarFranquia(id, patch) {
      const f = await api().atualizarFranquia(id, patch)
      set((s) => ({ franquias: s.franquias.map((x) => (x.id === id ? f : x)) }))
      return f
    },
    async excluirFranquia(id) {
      await api().excluirFranquia(id)
      await get().carregar()
    },
    async definirCapa(alvo, id, base64) {
      await api().definirCapa(alvo, id, base64)
      if (alvo === 'obra') get().aplicar((await api().obter(id)).obra)
      else await recarregarFranquias()
    },
    async removerCapa(alvo, id) {
      await api().removerCapa(alvo, id)
      if (alvo === 'obra') get().aplicar((await api().obter(id)).obra)
      else await recarregarFranquias()
    }
  }
})
