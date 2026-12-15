import type { ServerMessages } from '../pt-BR'
import { common } from './common'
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
import { rpc } from './rpc'

export const en: ServerMessages = {
  ...common,
  ...services,
  ...flights,
  ...chats,
  ...aiconv,
  ...db,
  ...rpc,
  ...estudos,
  ...chatgpt,
  ...entretenimento,
  ...links,
  ...decisoes,
  ...automacoes
}
