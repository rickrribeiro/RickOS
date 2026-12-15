import Fastify, { FastifyInstance } from 'fastify'
import fastifyStatic from '@fastify/static'
import fs from 'fs'
import path from 'path'
import { ambiente, getConfig, setConfig, isLocalHost, ServerConfig } from './config'
import { arquivoParaExportar, encerrarPersistencia, snapshotDailyIfNeeded, estadoPersistencia, prepararMigracoesDeModulos, versaoAlvo } from './database/db'
import { conexao } from './database/sql'
import { infoBuild, exigirArtefatoDeRelease } from './build'
import { assistedBusy, stopAssisted } from './flights/assisted'
import { stopAllRuns } from './aiconv/runner'
import { encerrarProgramasAtivos } from './processos'
import { canalSoLocal, ErroDeContrato } from './contratos'
import { modulosDoServidor } from './modulos'
import { callRpc, handlers, startScheduler, stopScheduler } from './rpc'
import { recuperarEstudosNoBoot } from './estudos/rpc'
import { subscribe } from './events'
import { finishGoogleConnect } from './services/google'
import { registerChatAgentRoutes } from './chats/agentRelay'
import { atualizarHookSeInstalado } from './services/claudeHook'
import { fetchAsset } from './chats/service'
import { attachmentFile } from './estudos/attachments'
import { loadServerLocale, tt } from './i18n'
import { autenticado, CANAIS_SO_LOCAIS, comOrigem, credencialDe, OperacaoSoLocal, requisicaoLocal, cabecalhoCookie, cabecalhoCookieApagado, chaveDeAcesso, cookieDaRequisicao, criarSessao, definirOrigensExtras, encerrarSessao, guarda, iguais, loginBloqueado, montarPolitica, registrarFalhaLogin } from './seguranca'
import { registrarErro, registrarFalhaDeRpc } from './erros/publico'

export interface StartedServer {
  app: FastifyInstance
  url: string
  /** Chave de acesso (só para o processo que embute o servidor, ex.: main do Electron; nunca para o renderer). */
  chave: string
  close: () => Promise<void>
}

/**
 * Start the rickOS HTTP server: the single owner of the database.
 *  POST /api/rpc/:channel   { args: [...] } → { ok, result } | { ok:false, error }
 *  GET  /api/events         SSE stream of push events
 *  GET  /api/export/db      download the SQLite file
 *  GET  /api/google/callback OAuth redirect (public-URL mode)
 *  GET  /api/health
 *  /*                       the built web front (when staticDir exists)
 */
let observandoProcesso = false
/**
 * Exceção e rejeição não tratadas vão para o log de erros (Fase 7.1). `uncaughtExceptionMonitor` só observa: o
 * comportamento do processo (encerrar) continua o mesmo de antes.
 */
function observarFalhasDoProcesso(): void {
  if (observandoProcesso) return
  observandoProcesso = true
  process.on('uncaughtExceptionMonitor', (e, origem) => {
    const operacao = origem === 'unhandledRejection' ? 'rejeicao-nao-tratada' : 'excecao-nao-tratada'
    registrarErro({ origem: 'backend', modulo: 'servidor', operacao, categoria: 'excecao-nao-tratada' }, e)
  })
}

export async function startServer(overrides: Partial<ServerConfig> = {}, opts: { origensExtras?: string[]; /** só testes: não liga os timers do agendador */ semAgendador?: boolean } = {}): Promise<StartedServer> {
  setConfig(overrides)
  const cfg = getConfig()
  observarFalhasDoProcesso()
  await prepararMigracoesDeModulos() // nível de schema deste build (/api/health) antes de qualquer requisição
  // Stable: só artefato de release (nada de tsx/watch/checkout), antes de tocar em qualquer dado
  if (ambiente() === 'stable') exigirArtefatoDeRelease()
  // fail-closed: política e chave válidas antes de abrir a porta
  definirOrigensExtras(opts.origensExtras ?? [])
  montarPolitica()
  const chave = chaveDeAcesso()
  atualizarHookSeInstalado()
  if (!isLocalHost(cfg.host) && !cfg.token) {
    throw new Error(tt('rpc.rickosTokenEObrigatorioQuando', { host: cfg.host }))
  }
  if (!isLocalHost(cfg.host) && !cfg.publicUrl.startsWith('https://'))
    console.warn(
      `[rickOS] servidor exposto em ${cfg.host} sem HTTPS: chave e cookie trafegam em texto claro nesta rede. ` +
        'Use só em rede privada criptografada (ex.: VPN) ou atrás de um proxy HTTPS com RICKOS_PUBLIC_URL=https://…'
    )

  await conexao() // abre (e migra, se preciso) o banco antes de aceitar requisições
  await loadServerLocale()
  snapshotDailyIfNeeded()
  await recuperarEstudosNoBoot()

  const app = Fastify({ bodyLimit: 200 * 1024 * 1024 })

  // Segurança central (server/seguranca.ts): Host, Origin/CORS, CSRF e autenticação por
  // cookie de sessão (navegador) ou Bearer no header (fora do navegador). Nada de token em URL.
  app.addHook('onRequest', guarda)
  // Cabeçalhos de defesa em todas as respostas (não mudam o visual): sem sniffing de tipo, sem Referer para fora,
  // interface fora de iframes de outros sites; páginas HTML sem <object>/<embed> e sem <base> trocado.
  app.addHook('onSend', async (_req, reply, payload) => {
    if (!reply.hasHeader('X-Content-Type-Options')) reply.header('X-Content-Type-Options', 'nosniff')
    reply.header('Referrer-Policy', 'no-referrer')
    reply.header('X-Frame-Options', 'DENY')
    if (!reply.hasHeader('Content-Security-Policy') && String(reply.getHeader('Content-Type') ?? '').startsWith('text/html'))
      reply.header('Content-Security-Policy', "object-src 'none'; base-uri 'self'")
    return payload
  })

  // Sessão do navegador: troca a chave de acesso por um cookie HttpOnly/SameSite=Strict.
  app.get('/api/session', async (req) => ({ ok: true, autenticado: autenticado(req) }))
  app.post<{ Body: { chave?: string } }>('/api/session', async (req, reply) => {
    const ip = req.ip
    if (loginBloqueado(ip)) return reply.code(429).header('Cache-Control', 'no-store').send({ ok: false, error: 'too many attempts' })
    const chave = typeof req.body?.chave === 'string' ? req.body.chave.trim() : ''
    if (!chave || !iguais(chave, chaveDeAcesso())) {
      registrarFalhaLogin(ip)
      return reply.code(401).header('Cache-Control', 'no-store').send({ ok: false, error: 'unauthorized' })
    }
    const s = criarSessao()
    reply.header('Set-Cookie', cabecalhoCookie(req, s.id, s.expiraEm)).header('Cache-Control', 'no-store')
    return { ok: true }
  })
  app.delete('/api/session', async (req, reply) => {
    encerrarSessao(cookieDaRequisicao(req))
    reply.header('Set-Cookie', cabecalhoCookieApagado()).header('Cache-Control', 'no-store')
    return { ok: true }
  })

  // Identidade: o Electron e os scripts conferem ambiente e schema antes de usar o servidor (nunca aceitam
  // qualquer servidor só porque responde). Versão e commit só para clientes autenticados.
  app.get('/api/health', async (req) => {
    const b = infoBuild()
    const p = estadoPersistencia()
    return {
      ok: true,
      auth: true,
      channels: handlers.size,
      busy: !!assistedBusy(),
      ambiente: ambiente(),
      schema: versaoAlvo(),
      persistencia: p.ok ? 'ok' : 'interrompida',
      ...(autenticado(req) ? { build: { origem: b.origem, versao: b.versao, commit: b.commit } } : {})
    }
  })

  app.post<{ Params: { channel: string }; Body: { args?: unknown[]; undef?: number[] } }>(
    '/api/rpc/:channel',
    async (req, reply) => {
      const args = Array.isArray(req.body?.args) ? [...req.body.args] : []
      // restore `undefined` args (JSON turns them into null) — see src/api/transport.ts
      for (const i of req.body?.undef ?? []) if (Number.isInteger(i) && i >= 0 && i < 64) args[i] = undefined
      if ((CANAIS_SO_LOCAIS.has(req.params.channel) || canalSoLocal(req.params.channel)) && !requisicaoLocal(req)) {
        reply.code(403)
        return { ok: false, error: tt('rpc.operacaoSoLocal') }
      }
      try {
        const result = await comOrigem(requisicaoLocal(req), () => callRpc(req.params.channel, args), credencialDe(req))
        return { ok: true, result: result === undefined ? null : result }
      } catch (e) {
        if (e instanceof OperacaoSoLocal) {
          reply.code(403)
          return { ok: false, error: tt('rpc.operacaoSoLocal') }
        }
        // argumento recusado pelo contrato é erro do cliente (400), não do servidor
        reply.code(e instanceof ErroDeContrato ? 400 : handlers.has(req.params.channel) ? 500 : 404)
        // só canal existente e falha com cara de defeito (server/erros/classificar.ts); validação não vira bug
        if (handlers.has(req.params.channel) && registrarFalhaDeRpc(e))
          registrarErro({ origem: 'backend', modulo: req.params.channel.split(':')[0].toLowerCase(), operacao: req.params.channel, categoria: 'excecao' }, e)
        return { ok: false, error: e instanceof Error ? e.message : String(e) }
      }
    }
  )

  app.get('/api/events', (req, reply) => {
    reply.hijack()
    const res = reply.raw
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      // CORS só para origem permitida (a guarda já recusou as outras)
      ...(req.headers.origin ? { 'Access-Control-Allow-Origin': req.headers.origin, 'Access-Control-Allow-Credentials': 'true', Vary: 'Origin' } : {})
    })
    res.write('retry: 3000\n\n')
    const off = subscribe((channel, payload) => {
      res.write(`event: message\ndata: ${JSON.stringify({ channel, payload })}\n\n`)
    })
    const ping = setInterval(() => res.write(': ping\n\n'), 25000)
    req.raw.on('close', () => {
      clearInterval(ping)
      off()
    })
  })

  // Central de Mensagens: agente local do Beeper (conexão de saída do Mac) e anexos.
  registerChatAgentRoutes(app)
  app.get<{ Querystring: { t?: string } }>('/api/chats/asset', async (req, reply) => {
    try {
      const a = await fetchAsset(String(req.query.t || ''))
      reply.header('Content-Type', a.contentType)
      reply.header('Cache-Control', 'private, max-age=3600')
      reply.header('X-Content-Type-Options', 'nosniff')
      reply.header('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; media-src 'self'")
      return reply.send(a.body)
    } catch (e) {
      return reply.code(404).send({ ok: false, error: e instanceof Error ? e.message : tt('rpc.anexoIndisponivel') })
    }
  })

  // Rotas HTTP declaradas nos manifestos dos módulos (server/manifesto.ts), depois da guarda
  for (const m of modulosDoServidor()) m.rotas?.(app)

  // Estudos: imagens do caderno (link estável anexos/<arquivo>)
  app.get<{ Params: { file: string } }>('/api/estudos/anexo/:file', async (req, reply) => {
    const a = await attachmentFile(String(req.params.file || ''))
    if (!a) return reply.code(404).send({ ok: false, error: tt('rpc.anexoIndisponivel') })
    reply.header('Content-Type', a.mime)
    reply.header('Cache-Control', 'private, max-age=31536000, immutable')
    reply.header('X-Content-Type-Options', 'nosniff')
    reply.header('Content-Security-Policy', "default-src 'none'")
    return reply.send(fs.createReadStream(a.file))
  })

  app.get('/api/export/db', async (_req, reply) => {
    await conexao() // banco aberto
    // cópia consistente (no motor nativo, o arquivo principal sozinho pode não ter o que está no WAL)
    const { arquivo, descartar } = arquivoParaExportar()
    const now = new Date()
    const pad = (n: number): string => String(n).padStart(2, '0')
    const name = `timetracker_snapshot_${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.sqlite`
    reply.header('Content-Type', 'application/x-sqlite3')
    reply.header('Content-Disposition', `attachment; filename="${name}"`)
    try {
      return reply.send(fs.readFileSync(arquivo))
    } finally {
      descartar()
    }
  })

  app.get('/api/google/callback', async (req, reply) => {
    const params = new URLSearchParams(req.query as Record<string, string>)
    reply.header('Content-Type', 'text/html; charset=utf-8')
    return finishGoogleConnect(params)
  })

  const staticDir = path.resolve(cfg.staticDir || path.join(process.cwd(), 'dist'))
  if (fs.existsSync(path.join(staticDir, 'index.html'))) {
    await app.register(fastifyStatic, { root: staticDir, prefix: '/' })
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.code(404).send({ ok: false, error: tt('rpc.notFound') })
      // asset que não existe (build trocado com a página aberta): 404 de verdade, não o index.html como se fosse
      // JavaScript; o front reconhece a falha do chunk e recarrega uma vez (src/components/PaginaPreguicosa.tsx)
      if (req.url.startsWith('/assets/')) return reply.code(404).header('Cache-Control', 'no-store').send({ ok: false, error: tt('rpc.notFound') })
      return reply.sendFile('index.html')
    })
  }

  if (!opts.semAgendador) startScheduler()

  await app.listen({ port: cfg.port, host: cfg.host })
  const url = `http://${cfg.host === '0.0.0.0' ? '127.0.0.1' : cfg.host}:${cfg.port}`
  return {
    app,
    url,
    chave,
    close: async () => {
      // A conexão SSE do navegador nunca termina sozinha: sem fechá-la, o app.close() espera
      // para sempre e o processo fica vivo SEM a porta, gravando no mesmo banco que o próximo
      // servidor (dois escritores do sql.js = um apaga o que o outro gravou).
      // 1. nada novo começa: agendador e motores de fundo param
      stopScheduler()
      stopAssisted()
      // Prompt Runner: mata os processos do Claude e grava os turnos como interrompidos
      await stopAllRuns().catch(() => undefined)
      // agentes do gateway (delegações, IA agentic) e outros processos longos: grupo inteiro, com graça curta
      await encerrarProgramasAtivos().catch(() => undefined)
      // 2. requisições em andamento terminam (até 3 s) e a porta fecha
      const closing = app.close()
      app.server.closeAllConnections?.()
      let limite: NodeJS.Timeout | undefined
      await Promise.race([closing, new Promise((r) => (limite = setTimeout(r, 3000)))])
      // fechou antes do limite: o timer não pode segurar o processo (custava até 3 s a cada encerramento)
      clearTimeout(limite)
      // 3. gravação final + trava liberada; falha aqui rejeita close() (o processo sai com erro)
      encerrarPersistencia()
    }
  }
}
