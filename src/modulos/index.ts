import type { ComponentType } from 'react'
import { montarRegistro } from '../../shared/modulos/registro'
import { paginaPreguicosa } from '../components/PaginaPreguicosa'
import { identidadesFront, type ApiDeModulo, type ItemDeNavegacao, type ManifestoFront } from './tipos'
import { manifesto as agentes } from '../modules/agentes/manifesto'
import { manifesto as automacoes } from '../modules/automations/manifesto'
import { manifesto as calendario } from '../modules/calendar/manifesto'
import { manifesto as decisoes } from '../modules/decisoes/manifesto'
import { manifesto as entretenimento } from '../modules/entretenimento/manifesto'
import { manifesto as financas } from '../modules/finance/manifesto'
import { manifesto as habitos } from '../modules/habits/manifesto'
import { manifesto as mensagens } from '../modules/crm/manifesto'
import { manifesto as projetos } from '../modules/projects/manifesto'
import { manifesto as promptRunner } from '../modules/promptRunner/manifesto'
import { manifesto as tarefas } from '../modules/todo/manifesto'
import { manifesto as timetracker } from '../modules/timetracker/manifesto'
import { manifesto as viagens } from '../modules/travel/manifesto'

/**
 * Raiz de composição dos módulos do front (docs/arquitetura/modulos.md). Uma linha por módulo, em ordem
 * alfabética. O teste `arquitetura-manifestos` falha se um `src/modules/<modulo>/manifesto.ts(x)` existir e não
 * estiver aqui.
 */
export const MANIFESTOS_FRONT = [
  agentes,
  automacoes,
  calendario,
  decisoes,
  entretenimento,
  financas,
  habitos,
  mensagens,
  projetos,
  promptRunner,
  tarefas,
  timetracker,
  viagens,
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

type ApisDeclaradas = Extract<(typeof MANIFESTOS_FRONT)[number], { apis: readonly ApiDeModulo[] }>['apis'][number]

/** Namespaces de `window.api` que vêm dos manifestos (entram em `Window['api']`, src/types/index.ts). */
export type ApiDosModulos = { [A in ApisDeclaradas as A['nome']]: ReturnType<A['criar']> }

/** Clientes dos módulos, para `createApi` espalhar em `window.api`. */
export const apisDosModulos = (): ApiDosModulos =>
  Object.fromEntries(MODULOS_FRONT.flatMap((m) => (m.apis ?? []).map((a) => [a.nome, a.criar()]))) as ApiDosModulos

/** Garantia de tipo: cada `window.api.<nome>` dos manifestos é tipado (não `any`/`unknown`). */
const _apisTipadas: unknown extends ApiDosModulos[keyof ApiDosModulos] ? never : true = true
void _apisTipadas
