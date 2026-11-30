import { create } from 'zustand'
import type { CategoriaLinks, Colecao, ContagensLinks, EstudoResumo, FiltroSalvo, FiltrosLinks, GrupoRadar, ItemParaHoje, LimiaresRadar, LinkV2, OrdemLinks, TagLinks } from '../../../../shared/links/tipos'
import { hojeLocal } from '../../../../shared/links/recorrencia'
import { gravarPrefs, lerPrefs, VISOES_LISTA, type Agrupamento, type Densidade, type Modo, type Mostrar, type PrefsLinks, type Visao } from '../lib/prefs'

export { VISOES, type Visao } from '../lib/prefs'

export interface ProjetoOpcao {
  id: number
  name: string
  status?: string | null
}

/** Dados da Visão geral: só leituras reais, nada inventado. */
export interface DadosGeral {
  primarios: LinkV2[]
  totalPrimarios: number
  inbox: LinkV2[]
  recentes: LinkV2[]
  /** L4 */
  hoje: ItemParaHoje[]
  fila: LinkV2[]
  radar: GrupoRadar[]
}

const PAGINA = 100

/** Categoria aberta dentro da visão Categorias (null = grade de categorias). */
export type CategoriaAberta = number | 'nenhuma' | null

/** Filtros da visão + filtros temporários escolhidos pelo usuário. */
export function filtrosEfetivos(visao: Visao, f: FiltrosLinks, categoria: CategoriaAberta = null): FiltrosLinks {
  const base: FiltrosLinks = { ...f, arquivados: 'nao' }
  switch (visao) {
    case 'arquivados':
      return { ...base, arquivados: 'sim' }
    case 'marcados':
      return { ...base, marcados: true }
    case 'categorias':
      return categoria === null ? base : { ...base, categoriaId: categoria }
    case 'ativos':
    case 'geral':
    case 'triagem':
    case 'fila':
    case 'radar':
    case 'colecoes':
    case 'sessoes':
      return base
    default:
      return { ...base, finalidades: [visao] }
  }
}

export const ehVisaoDeLista = (v: Visao, categoria: CategoriaAberta): boolean => VISOES_LISTA.includes(v) && (v !== 'categorias' || categoria !== null)

interface Estado extends PrefsLinks {
  categoriaAberta: CategoriaAberta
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
  filtrosSalvos: FiltroSalvo[]
  colecoes: Colecao[]
  estudos: EstudoResumo[]
  /** Coleção aberta na visão Coleções (null = lista de coleções). */
  colecaoAberta: number | null
  abrirColecao: (id: number | null) => void
  geral: DadosGeral | null
  carregar: () => Promise<void>
  carregarMais: () => Promise<void>
  carregarApoio: () => Promise<void>
  carregarGeral: () => Promise<void>
  /** Recarrega o que a visão atual mostra (lista ou Visão geral) + apoio. */
  recarregarTudo: () => Promise<void>
  /** Troca de visão limpa os filtros temporários, salvo `manterFiltros` (ex.: busca iniciada na Visão geral). */
  setVisao: (v: Visao, opts?: { manterFiltros?: boolean }) => void
  abrirCategoria: (c: CategoriaAberta) => void
  setOrdem: (o: OrdemLinks) => void
  setDensidade: (d: Densidade) => void
  setMostrar: (patch: Partial<Mostrar>) => void
  setModo: (m: Modo) => void
  setAgrupar: (a: Agrupamento) => void
  setLimiares: (patch: Partial<LimiaresRadar>) => void
  /** Aplica um filtro salvo na visão "Todos os links". */
  aplicarFiltro: (f: FiltroSalvo) => void
  setFiltros: (patch: Partial<FiltrosLinks>) => void
  limparFiltros: () => void
  alternarSelecao: (id: number) => void
  selecionar: (ids: number[]) => void
  limparSelecao: () => void
  substituir: (l: LinkV2) => void
}

let seq = 0 // descarta respostas antigas (digitação rápida, troca de visão)
let seqGeral = 0

const prefsDe = (s: Estado): PrefsLinks => ({ visao: s.visao, ordem: s.ordem, densidade: s.densidade, mostrar: s.mostrar, modo: s.modo, agrupar: s.agrupar, limiares: s.limiares })

export const useLinksStore = create<Estado>((set, get) => ({
  ...lerPrefs(),
  categoriaAberta: null,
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
  filtrosSalvos: [],
  colecoes: [],
  estudos: [],
  colecaoAberta: null,
  geral: null,

  carregar: async () => {
    const { visao, filtros, ordem, categoriaAberta } = get()
    if (!ehVisaoDeLista(visao, categoriaAberta)) return
    const meu = ++seq
    set({ carregando: true, erro: null })
    try {
      const p = await window.api.links.list(filtrosEfetivos(visao, filtros, categoriaAberta), ordem, PAGINA, 0)
      if (meu !== seq) return
      // a seleção sobrevive ao recarregamento (ids que sumiram aparecem como "ausentes" na prévia do lote)
      set({ itens: p.itens, total: p.total, carregando: false })
    } catch (e) {
      if (meu === seq) set({ carregando: false, erro: e instanceof Error ? e.message : String(e) })
    }
  },

  carregarMais: async () => {
    const { itens, total, visao, filtros, ordem, carregando, categoriaAberta } = get()
    if (carregando || itens.length >= total || !ehVisaoDeLista(visao, categoriaAberta)) return
    const meu = ++seq
    set({ carregando: true })
    try {
      const p = await window.api.links.list(filtrosEfetivos(visao, filtros, categoriaAberta), ordem, PAGINA, itens.length)
      if (meu !== seq) return
      const vistos = new Set(itens.map((l) => l.id))
      set({ itens: [...itens, ...p.itens.filter((l) => !vistos.has(l.id))], total: p.total, carregando: false })
    } catch (e) {
      if (meu === seq) set({ carregando: false, erro: e instanceof Error ? e.message : String(e) })
    }
  },

  carregarApoio: async () => {
    const [contagens, tags, categorias, projetos, filtrosSalvos, colecoes, estudos] = await Promise.all([
      window.api.links.counts(),
      window.api.links.tags(),
      window.api.links.categories(),
      window.api.projects.getAll().catch(() => []),
      window.api.links.filtrosSalvos().catch(() => []),
      window.api.links.colecoes().catch(() => []),
      window.api.links.estudos().catch(() => [])
    ])
    set({
      estudos,
      filtrosSalvos,
      colecoes,
      contagens,
      tags,
      categorias,
      projetos: (projetos as Array<{ id: number; name: string; status?: string | null }>).map((p) => ({ id: p.id, name: p.name, status: p.status ?? null }))
    })
  },

  carregarGeral: async () => {
    const meu = ++seqGeral
    const hoje = hojeLocal()
    const [primarios, inbox, recentes, paraHoje, fila, radar] = await Promise.all([
      window.api.links.list({ finalidades: ['primary'] }, 'mais_abertos', 12, 0),
      window.api.links.list({ finalidades: ['inbox'] }, 'recentes', 5, 0),
      window.api.links.list({}, 'ultimo_acesso', 8, 0),
      window.api.links.paraHoje(hoje),
      window.api.links.fila(),
      window.api.links.radar(hoje, get().limiares)
    ])
    if (meu !== seqGeral) return
    set({
      geral: {
        primarios: primarios.itens,
        totalPrimarios: primarios.total,
        inbox: inbox.itens,
        // só o que o rickOS realmente registrou como aberto
        recentes: recentes.itens.filter((l) => !!l.lastOpenedAt).slice(0, 6),
        hoje: paraHoje,
        fila,
        radar
      }
    })
  },

  recarregarTudo: async () => {
    const { visao } = get()
    // fila e radar usam os dados da Visão geral (mesma leitura)
    await Promise.all([get().carregarApoio(), visao === 'geral' || visao === 'fila' || visao === 'radar' ? get().carregarGeral() : get().carregar()])
  },

  setVisao: (visao, opts) => {
    set({ visao, selecao: [], categoriaAberta: null, colecaoAberta: null, itens: [], total: 0, erro: null, ...(opts?.manterFiltros ? {} : { filtros: {} }) })
    gravarPrefs(prefsDe(get()))
    void (visao === 'geral' || visao === 'fila' || visao === 'radar' ? get().carregarGeral() : get().carregar())
  },
  abrirCategoria: (categoriaAberta) => {
    set({ categoriaAberta, selecao: [], itens: [], total: 0 })
    void get().carregar()
  },
  setOrdem: (ordem) => {
    set({ ordem })
    gravarPrefs(prefsDe(get()))
    void get().carregar()
  },
  setDensidade: (densidade) => {
    set({ densidade })
    gravarPrefs(prefsDe(get()))
  },
  setMostrar: (patch) => {
    set({ mostrar: { ...get().mostrar, ...patch } })
    gravarPrefs(prefsDe(get()))
  },
  abrirColecao: (id) => {
    if (get().visao !== 'colecoes') get().setVisao('colecoes')
    set({ colecaoAberta: id })
  },
  setModo: (modo) => {
    set({ modo })
    gravarPrefs(prefsDe(get()))
  },
  setAgrupar: (agrupar) => {
    set({ agrupar })
    gravarPrefs(prefsDe(get()))
  },
  setLimiares: (patch) => {
    set({ limiares: { ...get().limiares, ...patch } })
    gravarPrefs(prefsDe(get()))
    void get().carregarGeral()
  },
  aplicarFiltro: (f) => {
    set({ filtros: { ...f.query } })
    get().setVisao('ativos', { manterFiltros: true })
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
