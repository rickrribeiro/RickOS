import { LIMIARES_PADRAO, LIMIARES_RADAR, ORDENS, type LimiaresRadar, type OrdemLinks } from '../../../../shared/links/tipos'

/**
 * Preferências do MÓDULO (por aparelho, em localStorage, como as abas do Entretenimento e da Memória).
 * Filtros e busca são estado TEMPORÁRIO da sessão e nunca entram aqui.
 */
export const VISOES = ['geral', 'inbox', 'primary', 'later', 'library', 'fila', 'radar', 'colecoes', 'sessoes', 'ativos', 'marcados', 'categorias', 'arquivados', 'triagem'] as const
export type Visao = (typeof VISOES)[number]
/** Visões que mostram a lista de links. */
export const VISOES_LISTA: readonly Visao[] = ['inbox', 'primary', 'later', 'library', 'ativos', 'marcados', 'categorias', 'arquivados']

export type Densidade = 'compacta' | 'confortavel'
/** Apresentação da lista (L2b). */
export const MODOS = ['lista', 'cards', 'agrupada'] as const
export type Modo = (typeof MODOS)[number]
export const AGRUPAMENTOS = ['categoria', 'dominio', 'finalidade', 'tag', 'origem'] as const
export type Agrupamento = (typeof AGRUPAMENTOS)[number]

export interface Mostrar {
  finalidade: boolean
  categoria: boolean
  tags: boolean
  acesso: boolean
}

export interface PrefsLinks {
  visao: Visao
  ordem: OrdemLinks
  densidade: Densidade
  mostrar: Mostrar
  modo: Modo
  agrupar: Agrupamento
  limiares: LimiaresRadar
}

export const PREFS_PADRAO: PrefsLinks = {
  visao: 'geral',
  ordem: 'recentes',
  densidade: 'compacta',
  mostrar: { finalidade: true, categoria: true, tags: true, acesso: true },
  modo: 'lista',
  agrupar: 'categoria',
  limiares: LIMIARES_PADRAO
}

const CHAVE = 'rickos:links:prefs'

/** Lê e valida campo a campo (valor inválido ou antigo → padrão daquele campo). Nunca lança. */
export function lerPrefs(): PrefsLinks {
  let bruto: Partial<Record<keyof PrefsLinks, unknown>> = {}
  try {
    bruto = JSON.parse(localStorage.getItem(CHAVE) ?? '{}') ?? {}
  } catch {
    /* armazenamento indisponível ou corrompido: padrões */
  }
  const m = (bruto.mostrar ?? {}) as Partial<Mostrar>
  const bool = (v: unknown, padrao: boolean): boolean => (typeof v === 'boolean' ? v : padrao)
  return {
    visao: (VISOES as readonly string[]).includes(String(bruto.visao)) ? (bruto.visao as Visao) : PREFS_PADRAO.visao,
    ordem: (ORDENS as readonly string[]).includes(String(bruto.ordem)) ? (bruto.ordem as OrdemLinks) : PREFS_PADRAO.ordem,
    densidade: bruto.densidade === 'confortavel' ? 'confortavel' : 'compacta',
    mostrar: {
      finalidade: bool(m.finalidade, true),
      categoria: bool(m.categoria, true),
      tags: bool(m.tags, true),
      acesso: bool(m.acesso, true)
    },
    modo: (MODOS as readonly string[]).includes(String(bruto.modo)) ? (bruto.modo as Modo) : 'lista',
    agrupar: (AGRUPAMENTOS as readonly string[]).includes(String(bruto.agrupar)) ? (bruto.agrupar as Agrupamento) : 'categoria',
    limiares: Object.fromEntries(
      Object.entries(LIMIARES_PADRAO).map(([k, padrao]) => {
        const v = (bruto.limiares as Record<string, unknown> | undefined)?.[k]
        return [k, (LIMIARES_RADAR as readonly unknown[]).includes(v) ? v : padrao]
      })
    ) as unknown as LimiaresRadar
  }
}

export function gravarPrefs(p: PrefsLinks): void {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(p))
  } catch {
    /* preferência é conveniência: sem armazenamento, só não persiste */
  }
}
