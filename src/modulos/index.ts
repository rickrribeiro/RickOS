import type { ComponentType } from 'react'
import { montarRegistro } from '../../shared/modulos/registro'
import { paginaPreguicosa } from '../components/PaginaPreguicosa'
import { identidadesFront, type ItemDeNavegacao, type ManifestoFront } from './tipos'
import { manifesto as entretenimento } from '../modules/entretenimento/manifesto'

/**
 * Raiz de composição dos módulos do front (docs/arquitetura/modulos.md). Uma linha por módulo, em ordem
 * alfabética. O teste `arquitetura-manifestos` falha se um `src/modules/<modulo>/manifesto.ts(x)` existir e não
 * estiver aqui.
 */
export const MANIFESTOS_FRONT = [
  entretenimento,
] as const

/** Páginas que vêm de módulos com manifesto (entram no union `Page`). */
export type PaginaDeModulos = (typeof MANIFESTOS_FRONT)[number]['paginas'][number]['id']

/** Garantia de tipo: os ids das páginas dos manifestos são literais (senão `Page` viraria `string`). */
const _paginasLiterais: string extends PaginaDeModulos ? never : true = true
void _paginasLiterais

/** Validado no carregamento do app: id repetido, dependência ausente ou página duplicada param tudo com erro claro. */
export const MODULOS_FRONT: ManifestoFront[] = montarRegistro<ManifestoFront>(MANIFESTOS_FRONT, identidadesFront)

/** Componentes das páginas dos módulos, sob demanda (um chunk por página). */
export const paginasDosModulos = (): Record<PaginaDeModulos, ComponentType> =>
  Object.fromEntries(MODULOS_FRONT.flatMap((m) => m.paginas.map((p) => [p.id, paginaPreguicosa(p.carregar)]))) as unknown as Record<PaginaDeModulos, ComponentType>

export const navegacaoDosModulos = (): ItemDeNavegacao[] => MODULOS_FRONT.flatMap((m) => m.navegacao ?? [])
