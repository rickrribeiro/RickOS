/**
 * Visão geral do Entretenimento: o que mostrar em cada seção, derivado só dos dados reais.
 * Puro (sem React, sem i18n), igual no desktop e no celular. Nada aqui recomenda por IA: a ordem
 * é a do próprio usuário (prioridade, favoritos, atividade).
 */
import { diasParado, type Franquia, type ObraResumo, type StatusPessoal } from './entretenimento'
import { TIPOS_BIBLIOTECA } from './entretenimentoBiblioteca'

export interface Contagens {
  andamento: number
  quero: number
  concluido: number
  favoritos: number
}

const favorita = (o: ObraResumo, fr: Map<number, Franquia>): boolean => o.favorito || (o.franquiaId != null && !!fr.get(o.franquiaId)?.favorito)
const mapa = (franquias: Franquia[]): Map<number, Franquia> => new Map(franquias.map((f) => [f.id, f]))
/** Momento de referência da atividade: consumo; senão qualquer evento; senão a edição. */
const atividade = (o: ObraResumo): string => o.ultimoConsumoEm ?? o.ultimaAtividadeEm ?? o.atualizadoEm

function contar(obras: ObraResumo[], fr: Map<number, Franquia>): Contagens {
  const n = (s: StatusPessoal): number => obras.filter((o) => o.status === s).length
  return { andamento: n('andamento'), quero: n('quero'), concluido: n('concluido'), favoritos: obras.filter((o) => favorita(o, fr)).length }
}

/** Contagens da Biblioteca (audiovisual + mangá) e dos Livros, separadas como as abas. */
export function contagens(obras: ObraResumo[], franquias: Franquia[]): { biblioteca: Contagens; livros: Contagens } {
  const fr = mapa(franquias)
  return {
    biblioteca: contar(obras.filter((o) => TIPOS_BIBLIOTECA.includes(o.tipo)), fr),
    livros: contar(obras.filter((o) => o.tipo === 'livro'), fr)
  }
}

export interface Parada {
  obra: ObraResumo
  dias: number
}

export interface Visao {
  /** Em andamento e não esquecidas: prioridade primeiro, depois a atividade mais recente. */
  continuar: ObraResumo[]
  /** Não iniciadas: favoritas, depois prioridade, depois as cadastradas mais recentemente. */
  quero: ObraResumo[]
  /** Em andamento sem consumo há `dias` (regras em `diasParado`): as mais prioritárias e mais paradas primeiro. */
  paradas: Parada[]
  /** Favoritas que ainda não aparecem nas seções acima (para não repetir). */
  favoritas: ObraResumo[]
  /** Franquias favoritas (acesso rápido). */
  franquiasFavoritas: Franquia[]
  /** Livros em andamento (com os dias parados, quando esquecidos). */
  leitura: Parada[]
  /** Totais antes do corte (para "ver todas"). */
  totais: { continuar: number; quero: number; paradas: number }
}

export const LIMITES = { continuar: 8, quero: 6, paradas: 6, favoritas: 10, leitura: 6 }

export function montarVisao(obras: ObraResumo[], franquias: Franquia[], hoje: Date, dias: number, limites = LIMITES): Visao {
  const fr = mapa(franquias)
  const audiovisual = obras.filter((o) => TIPOS_BIBLIOTECA.includes(o.tipo))
  const porTitulo = (a: ObraResumo, b: ObraResumo): number => a.titulo.localeCompare(b.titulo, undefined, { sensitivity: 'base', numeric: true })

  const paradasTodas: Parada[] = []
  const continuarTodas: ObraResumo[] = []
  for (const o of audiovisual) {
    if (o.status !== 'andamento') continue
    const d = diasParado(o, hoje, dias)
    if (d != null) paradasTodas.push({ obra: o, dias: d })
    else continuarTodas.push(o)
  }
  continuarTodas.sort((a, b) => b.prioridade - a.prioridade || atividade(b).localeCompare(atividade(a)) || porTitulo(a, b))
  paradasTodas.sort((a, b) => b.obra.prioridade - a.obra.prioridade || b.dias - a.dias || porTitulo(a.obra, b.obra))

  const queroTodas = audiovisual
    .filter((o) => o.status === 'quero')
    .sort((a, b) => Number(favorita(b, fr)) - Number(favorita(a, fr)) || b.prioridade - a.prioridade || b.criadoEm.localeCompare(a.criadoEm) || porTitulo(a, b))

  const continuar = continuarTodas.slice(0, limites.continuar)
  const quero = queroTodas.slice(0, limites.quero)
  const paradas = paradasTodas.slice(0, limites.paradas)
  const mostradas = new Set([...continuar, ...quero, ...paradas.map((p) => p.obra)].map((o) => o.id))
  const favoritas = audiovisual
    .filter((o) => o.favorito && !mostradas.has(o.id))
    .sort((a, b) => atividade(b).localeCompare(atividade(a)) || porTitulo(a, b))
    .slice(0, limites.favoritas)
  const franquiasFavoritas = franquias.filter((f) => f.favorito).sort((a, b) => a.titulo.localeCompare(b.titulo))

  const leitura = obras
    .filter((o) => o.tipo === 'livro' && o.status === 'andamento')
    .sort((a, b) => b.prioridade - a.prioridade || atividade(b).localeCompare(atividade(a)) || porTitulo(a, b))
    .slice(0, limites.leitura)
    .map((o) => ({ obra: o, dias: diasParado(o, hoje, dias) ?? 0 }))

  return { continuar, quero, paradas, favoritas, franquiasFavoritas, leitura, totais: { continuar: continuarTodas.length, quero: queroTodas.length, paradas: paradasTodas.length } }
}
