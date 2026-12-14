import { identidadesServidor, type ManifestoServidor } from './manifesto'
import { montarRegistro } from '../shared/modulos/registro'
import { manifesto as agentes } from './agentes/manifesto'
import { manifesto as automacoes } from './automacoes/manifesto'
import { manifesto as calendario } from './calendario/manifesto'
import { manifesto as decisoes } from './decisoes/manifesto'
import { manifesto as entretenimento } from './entretenimento/manifesto'
import { manifesto as erros } from './erros/manifesto'
import { manifesto as estudos } from './estudos/manifesto'
import { manifesto as financas } from './financas/manifesto'
import { manifesto as habitos } from './habitos/manifesto'
import { manifesto as links } from './links/manifesto'
import { manifesto as mensagens } from './chats/manifesto'
import { manifesto as projetos } from './projetos/manifesto'
import { manifesto as tarefas } from './tarefas/manifesto'
import { manifesto as timetracker } from './timetracker/manifesto'
import { manifesto as viagens } from './viagens/manifesto'

/**
 * Raiz de composição dos módulos do servidor (docs/arquitetura/modulos.md). Uma linha por módulo, em ordem
 * alfabética: duas sessões que acrescentam módulos diferentes mexem em linhas diferentes. O teste
 * `arquitetura-manifestos` falha se um `server/<modulo>/manifesto.ts` existir e não estiver aqui.
 */
export const MANIFESTOS_SERVIDOR: readonly ManifestoServidor[] = [
  agentes,
  automacoes,
  calendario,
  decisoes,
  entretenimento,
  erros,
  estudos,
  financas,
  habitos,
  links,
  mensagens,
  projetos,
  tarefas,
  timetracker,
  viagens,
]

let registro: ManifestoServidor[] | null = null

/** Manifestos validados, em ordem de registro. Inválido: lança ErroDeRegistro (o servidor não sobe). */
export function modulosDoServidor(): ManifestoServidor[] {
  return (registro ??= montarRegistro(MANIFESTOS_SERVIDOR, identidadesServidor))
}
