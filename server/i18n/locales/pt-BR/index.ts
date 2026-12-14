import { common } from './common'
import { rpc } from './rpc'
import { services } from './services'
import { flights } from './flights'
import { chats } from './chats'
import { aiconv } from './aiconv'
import { db } from './db'
import { estudos } from './estudos'
import { chatgpt } from './chatgpt'
import { entretenimento } from './entretenimento'
import { links } from './links'
import { decisoes } from './decisoes'
import { automacoes } from './automacoes'

/** Textos que o servidor manda para a interface (notificações, alertas, erros). Prompts de IA NÃO entram aqui. */
export const ptBR = {
  ...common,
  ...rpc,
  ...services,
  ...flights,
  ...chats,
  ...aiconv,
  ...db,
  ...estudos,
  ...chatgpt,
  ...entretenimento,
  ...links,
  ...decisoes,
  ...automacoes
}

export type ServerKey = keyof typeof ptBR
export type ServerMessages = Record<ServerKey, string>
