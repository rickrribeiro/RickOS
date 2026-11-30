import { create } from 'zustand'
import type {
  CategoriaLinks, ContagensLinks, FiltrosLinks, LinkV2, OrdemLinks, TagLinks
} from '../../../../shared/links/tipos'
import { ORDENS } from '../../../../shared/links/tipos'

/** Visões da tela mínima da L1 (a navegação interna completa chega na L2a). */
export const VISOES = ['ativos', 'inbox', 'primary', 'later', 'library', 'marcados', 'arquivados'] as const
export type Visao = (typeof VISOES)[number]

export interface ProjetoOpcao {
  id: number
  name: string
  status?: string | null
}

const PAGINA = 100
const CHAVE = 'rickos:links:prefs'

function lerPrefs(): { visao: Visao; ordem: OrdemLinks } {
  try {
    const p = JSON.parse(localStorage.getItem(CHAVE) ?? '{}') as { visao?: string; ordem?: string }
    return {
      visao: (VISOES as readonly string[]).includes(p.visao ?? '') ? (p.visao as Visao) : 'ativos',
      ordem: (ORDENS as readonly string[]).includes(p.ordem ?? '') ? (p.ordem as OrdemLinks) : 'recentes'
    }
  } catch {
    return { visao: 'ativos', ordem: 'recentes' }
  }
}
function gravarPrefs(visao: Visao, ordem: OrdemLinks): void {
  try {
    localStorage.setItem(CHAVE, JSON.stringify({ visao, ordem }))
  } catch {
    /* preferência é só conveniência */
  }
}

/** Filtros da visão + filtros escolhidos pelo usuário. */
export function filtrosEfetivos(visao: Visao, f: FiltrosLinks): FiltrosLinks {
  const base: FiltrosLinks = { ...f, arquivados: 'nao' }
  if (visao === 'arquivados') return { ...base, arquivados: 'sim' }
  if (visao === 'marcados') return { ...base, marcados: true }
  if (visao === 'ativos') return base
  return { ...base, finalidades: [visao] }
}

interface Estado {
  visao: Visao
  ordem: OrdemLinks
  filtros: FiltrosLinks
  itens: LinkV2[]
  total: number
  carregando: boolean
  erro: string | null
  /** Seleção TEMPORÁRIA para operações em massa (nunca altera "marcado"). */
  selecao: number[]
  contagens: ContagensLinks | null
  tags: TagLinks[]
  categorias: CategoriaLinks[]
  projetos: ProjetoOpcao[]
  carregar: () => Promise<void>
  carregarMais: () => Promise<void>
  carregarApoio: () => Promise<void>
  setVisao: (v: Visao) => void
  setOrdem: (o: OrdemLinks) => void
  setFiltros: (patch: Partial<FiltrosLinks>) => void
  limparFiltros: () => void
  alternarSelecao: (id: number) => void
  selecionar: (ids: number[]) => void
  limparSelecao: () => void
  /** Atualiza um item na lista sem recarregar tudo. */
  substituir: (l: LinkV2) => void
}

let seq = 0 // descarta respostas antigas (digitação rápida, troca de visão)

export const useLinksStore = create<Estado>((set, get) => ({
  ...lerPrefs(),
  filtros: {},
  itens: [],
  total: 0,
  carregando: false,
  erro: null,
  selecao: [],
  contagens: null,
  tags: [],
  categorias: [],
  projetos: [],

  carregar: async () => {
    const meu = ++seq
    set({ carregando: true, erro: null })
    try {
      const { visao, filtros, ordem } = get()
      const p = await window.api.links.list(filtrosEfetivos(visao, filtros), ordem, PAGINA, 0)
      if (meu !== seq) return
      // a seleção sobrevive ao recarregamento (ids que sumiram aparecem como "ausentes" na prévia do lote)
      set({ itens: p.itens, total: p.total, carregando: false })
    } catch (e) {
      if (meu === seq) set({ carregando: false, erro: e instanceof Error ? e.message : String(e) })
    }
  },

  carregarMais: async () => {
    const { itens, total, visao, filtros, ordem, carregando } = get()
    if (carregando || itens.length >= total) return
    const meu = ++seq
    set({ carregando: true })
    try {
      const p = await window.api.links.list(filtrosEfetivos(visao, filtros), ordem, PAGINA, itens.length)
      if (meu !== seq) return
      const vistos = new Set(itens.map((l) => l.id))
      set({ itens: [...itens, ...p.itens.filter((l) => !vistos.has(l.id))], total: p.total, carregando: false })
    } catch (e) {
      if (meu === seq) set({ carregando: false, erro: e instanceof Error ? e.message : String(e) })
    }
  },

  carregarApoio: async () => {
    const [contagens, tags, categorias, projetos] = await Promise.all([
      window.api.links.counts(),
      window.api.links.tags(),
      window.api.links.categories(),
      window.api.projects.getAll().catch(() => [])
    ])
    set({
      contagens,
      tags,
      categorias,
      projetos: (projetos as Array<{ id: number; name: string; status?: string | null }>).map((p) => ({ id: p.id, name: p.name, status: p.status ?? null }))
    })
  },

  setVisao: (visao) => {
    gravarPrefs(visao, get().ordem)
    set({ visao, selecao: [] })
    void get().carregar()
  },
  setOrdem: (ordem) => {
    gravarPrefs(get().visao, ordem)
    set({ ordem })
    void get().carregar()
  },
  setFiltros: (patch) => {
    set({ filtros: { ...get().filtros, ...patch } })
    void get().carregar()
  },
  limparFiltros: () => {
    set({ filtros: {} })
    void get().carregar()
  },
  alternarSelecao: (id) => {
    const s = get().selecao
    set({ selecao: s.includes(id) ? s.filter((x) => x !== id) : [...s, id] })
  },
  selecionar: (ids) => set({ selecao: [...new Set([...get().selecao, ...ids])] }),
  limparSelecao: () => set({ selecao: [] }),
  substituir: (l) => set({ itens: get().itens.map((x) => (x.id === l.id ? l : x)) })
}))
