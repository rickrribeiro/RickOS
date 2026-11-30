/**
 * Biblioteca do Entretenimento: busca, filtros, ordenação e agrupamento por franquia. Puro (sem
 * React, sem i18n) para ser testado e usado igual no desktop e no celular.
 */
import { normalizarTitulo, type Franquia, type ObraResumo, type StatusPessoal, type TipoObra } from './entretenimento'

/** Tipos que a Biblioteca mostra (livros têm aba própria). */
export const TIPOS_BIBLIOTECA: TipoObra[] = ['anime', 'serie', 'filme', 'manga']

export interface FiltroBiblioteca {
  busca: string
  tipos: TipoObra[]
  status: StatusPessoal | ''
  favoritos: boolean
  /** '' = todas, 'sim' = monitoradas, 'nao' = sem monitoramento. */
  monitoramento: '' | 'sim' | 'nao'
  genero: string
  /** Só obras com novidades do Radar (aparece na UI só quando houver alguma). */
  novidades: boolean
}

export const FILTRO_VAZIO: FiltroBiblioteca = { busca: '', tipos: [], status: '', favoritos: false, monitoramento: '', genero: '', novidades: false }

export const ORDENS = ['titulo', 'atualizado', 'cadastro', 'avaliacao', 'prioridade'] as const
export type Ordem = (typeof ORDENS)[number]

export const filtroAtivo = (f: FiltroBiblioteca): boolean =>
  !!f.busca.trim() || f.tipos.length > 0 || !!f.status || f.favoritos || !!f.monitoramento || !!f.genero || f.novidades

/** Busca por título, títulos alternativos e franquia (sem acento nem caixa; todas as palavras). */
export function casaBusca(o: ObraResumo, fr: Franquia | undefined, busca: string): boolean {
  const termos = normalizarTitulo(busca).split(' ').filter(Boolean)
  if (!termos.length) return true
  const alvo = normalizarTitulo([o.titulo, ...o.titulosAlternativos, fr?.titulo ?? o.franquiaTitulo ?? '', ...(fr?.titulosAlternativos ?? [])].join(' '))
  return termos.every((t) => alvo.includes(t))
}

export function casaFiltro(o: ObraResumo, fr: Franquia | undefined, f: FiltroBiblioteca): boolean {
  if (!TIPOS_BIBLIOTECA.includes(o.tipo)) return false
  if (f.tipos.length && !f.tipos.includes(o.tipo)) return false
  if (f.status && o.status !== f.status) return false
  if (f.favoritos && !o.favorito && !fr?.favorito) return false
  if (f.monitoramento === 'sim' && !o.monitorar) return false
  if (f.monitoramento === 'nao' && o.monitorar) return false
  if (f.genero && !o.generos.some((g) => g.toLowerCase() === f.genero.toLowerCase())) return false
  if (f.novidades && o.novidades <= 0) return false
  return casaBusca(o, fr, f.busca)
}

/** Gêneros presentes na coleção (para o filtro só aparecer quando houver). */
export function generosDaColecao(obras: ObraResumo[]): string[] {
  const m = new Map<string, string>()
  for (const o of obras) if (TIPOS_BIBLIOTECA.includes(o.tipo)) for (const g of o.generos) if (!m.has(g.toLowerCase())) m.set(g.toLowerCase(), g)
  return [...m.values()].sort((a, b) => a.localeCompare(b))
}

const atividade = (o: ObraResumo): string => o.ultimaAtividadeEm ?? o.atualizadoEm

/** Comparador de obras. Mais recentes/mais bem avaliadas/mais prioritárias primeiro; empates por título. */
export function compararObras(ordem: Ordem, a: ObraResumo, b: ObraResumo): number {
  const porTitulo = a.titulo.localeCompare(b.titulo, undefined, { sensitivity: 'base', numeric: true })
  switch (ordem) {
    case 'atualizado':
      return atividade(b).localeCompare(atividade(a)) || porTitulo
    case 'cadastro':
      return b.criadoEm.localeCompare(a.criadoEm) || porTitulo
    case 'avaliacao':
      return (b.nota ?? 0) - (a.nota ?? 0) || porTitulo
    case 'prioridade':
      return b.prioridade - a.prioridade || porTitulo
    default:
      return porTitulo
  }
}

export type ItemBiblioteca =
  | { tipo: 'obra'; chave: string; obra: ObraResumo }
  | {
      tipo: 'franquia'
      chave: string
      franquia: Franquia
      /** Obras que passam no filtro (todas, se não houver filtro). */
      obras: ObraResumo[]
      /** Total de obras da franquia na Biblioteca. */
      total: number
      /** Quantas ficaram de fora pelo filtro (mostradas como "+N fora do filtro", nunca escondidas em silêncio). */
      fora: number
    }

/** Obras da Biblioteca, uma por linha, filtradas e ordenadas (visualização em lista). */
export function listaIndividual(obras: ObraResumo[], franquias: Franquia[], f: FiltroBiblioteca, ordem: Ordem): ObraResumo[] {
  const fr = new Map(franquias.map((x) => [x.id, x]))
  return obras.filter((o) => casaFiltro(o, o.franquiaId != null ? fr.get(o.franquiaId) : undefined, f)).sort((a, b) => compararObras(ordem, a, b))
}

/**
 * Cards agrupados: franquia com 2+ obras vira UM card; obra solta (ou única da franquia) vira card
 * próprio. Com filtro, a franquia aparece se ao menos uma obra passar e o card diz quantas ficaram
 * de fora. Franquia vazia só aparece sem filtro (para dar para adicionar obras nela).
 */
export function agrupar(obras: ObraResumo[], franquias: Franquia[], f: FiltroBiblioteca, ordem: Ordem): ItemBiblioteca[] {
  const ativo = filtroAtivo(f)
  const fr = new Map(franquias.map((x) => [x.id, x]))
  const porFranquia = new Map<number, ObraResumo[]>()
  const soltas: ObraResumo[] = []
  for (const o of obras) {
    if (!TIPOS_BIBLIOTECA.includes(o.tipo)) continue
    if (o.franquiaId != null && fr.has(o.franquiaId)) porFranquia.set(o.franquiaId, [...(porFranquia.get(o.franquiaId) ?? []), o])
    else soltas.push(o)
  }
  const itens: { item: ItemBiblioteca; chaveOrdem: ObraResumo }[] = []
  for (const franquia of franquias) {
    const todas = porFranquia.get(franquia.id) ?? []
    const casam = todas.filter((o) => casaFiltro(o, franquia, f)).sort((a, b) => compararObras(ordem, a, b))
    if (todas.length === 1) {
      if (casam.length) itens.push({ item: { tipo: 'obra', chave: `o${casam[0].id}`, obra: casam[0] }, chaveOrdem: casam[0] })
      continue
    }
    if (!todas.length) {
      if (!ativo) itens.push({ item: { tipo: 'franquia', chave: `f${franquia.id}`, franquia, obras: [], total: 0, fora: 0 }, chaveOrdem: representante(franquia, []) })
      continue
    }
    if (!casam.length) continue
    itens.push({ item: { tipo: 'franquia', chave: `f${franquia.id}`, franquia, obras: casam, total: todas.length, fora: todas.length - casam.length }, chaveOrdem: representante(franquia, casam) })
  }
  for (const o of soltas) if (casaFiltro(o, undefined, f)) itens.push({ item: { tipo: 'obra', chave: `o${o.id}`, obra: o }, chaveOrdem: o })
  return itens.sort((a, b) => compararObras(ordem, a.chaveOrdem, b.chaveOrdem)).map((x) => x.item)
}

/** Obra "virtual" que representa a franquia na ordenação: título da franquia + o melhor valor das obras. */
function representante(fr: Franquia, obras: ObraResumo[]): ObraResumo {
  const max = <T>(xs: T[], fb: T): T => (xs.length ? xs.reduce((a, b) => (b > a ? b : a)) : fb)
  return {
    titulo: fr.titulo,
    ultimaAtividadeEm: max(obras.map(atividade), fr.atualizadoEm),
    atualizadoEm: fr.atualizadoEm,
    criadoEm: max(obras.map((o) => o.criadoEm), fr.criadoEm),
    nota: max(obras.map((o) => o.nota ?? 0), 0),
    prioridade: max(obras.map((o) => o.prioridade), 0)
  } as ObraResumo
}

/** Capa de exibição da franquia: a própria; senão a da primeira obra (na ordem dada) que tiver capa. */
export function capaDaFranquia(fr: Franquia, obras: ObraResumo[]): string | null {
  return fr.capa ?? obras.find((o) => o.capa)?.capa ?? null
}

/** Obras de uma franquia agrupadas por tipo, na ordem anime, série, mangá, filme. */
export function porTipo(obras: ObraResumo[]): { tipo: TipoObra; obras: ObraResumo[] }[] {
  const ordem: TipoObra[] = ['anime', 'serie', 'manga', 'filme', 'livro']
  return ordem.map((tipo) => ({ tipo, obras: obras.filter((o) => o.tipo === tipo) })).filter((g) => g.obras.length)
}

/** Filme conta como assistido se concluído ou com o "assistido" no último ciclo. */
export const filmeAssistido = (o: ObraResumo): boolean => o.status === 'concluido' || !!o.ciclo?.progresso.assistido

// ── Livros (aba própria, lista simples) ──────────────────────────────────────

export interface FiltroLivros {
  busca: string
  status: StatusPessoal | ''
  favoritos: boolean
}
export const FILTRO_LIVROS_VAZIO: FiltroLivros = { busca: '', status: '', favoritos: false }
export const ORDENS_LIVROS = ['atualizado', 'titulo', 'autor', 'cadastro', 'avaliacao', 'prioridade'] as const
export type OrdemLivros = (typeof ORDENS_LIVROS)[number]

/** Busca por título, títulos alternativos e autor (sem acento nem caixa; todas as palavras). */
export function casaBuscaLivro(o: ObraResumo, busca: string): boolean {
  const termos = normalizarTitulo(busca).split(' ').filter(Boolean)
  if (!termos.length) return true
  const alvo = normalizarTitulo([o.titulo, ...o.titulosAlternativos, o.autor ?? ''].join(' '))
  return termos.every((t) => alvo.includes(t))
}

export function listaDeLivros(obras: ObraResumo[], f: FiltroLivros, ordem: OrdemLivros): ObraResumo[] {
  const porAutor = (a: ObraResumo, b: ObraResumo): number =>
    // sem autor vai para o fim
    (a.autor ? 0 : 1) - (b.autor ? 0 : 1) || (a.autor ?? '').localeCompare(b.autor ?? '', undefined, { sensitivity: 'base' }) || compararObras('titulo', a, b)
  return obras
    .filter((o) => o.tipo === 'livro' && (!f.status || o.status === f.status) && (!f.favoritos || o.favorito) && casaBuscaLivro(o, f.busca))
    .sort((a, b) => (ordem === 'autor' ? porAutor(a, b) : compararObras(ordem, a, b)))
}
