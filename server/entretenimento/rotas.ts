import type { FastifyInstance } from 'fastify'
import fs from 'fs'
import { tt } from '../i18n'
import { arquivoDaCapa } from './capas'

/** Rotas HTTP do Entretenimento (registradas pelo manifesto, depois da guarda de autenticação). */
export function rotasEntretenimento(app: FastifyInstance): void {
  // Entretenimento: capas locais (nome = hash do conteúdo, validado; nada de caminho do cliente)
  app.get<{ Params: { file: string } }>('/api/ent/capa/:file', async (req, reply) => {
    const c = arquivoDaCapa(String(req.params.file || ''))
    if (!c) return reply.code(404).send({ ok: false, error: tt('rpc.anexoIndisponivel') })
    reply.header('Content-Type', c.mime)
    reply.header('Cache-Control', 'private, max-age=31536000, immutable')
    reply.header('X-Content-Type-Options', 'nosniff')
    reply.header('Content-Security-Policy', "default-src 'none'")
    return reply.send(fs.createReadStream(c.file))
  })
}
