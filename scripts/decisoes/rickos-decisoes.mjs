#!/usr/bin/env node
// rickOS · CLI da Central de Decisões para AGENTES (Fase 6B.6). Sem dependências; fala com o servidor local pelo
// token de agente (que nunca responde decisão nem administra nada). Saída em JSON no stdout.
//
//   node rickos-decisoes.mjs --config <dados>/hooks/central.json <comando> [opções]
//   (ou RICKOS_CENTRAL=<central.json>; `npm run decisoes -- …` no repositório)
//
//   solicitar --motor claude|codex --sessao <id> --pergunta <texto> [--tipo arquitetural|negocio|revisao-de-resultado|
//             aprovacao-operacional|notificacao] [--contexto <texto>] [--alternativa <rótulo>]... [--recomendacao <texto>]
//             [--consequencias <texto>] [--nao-bloqueante] [--tarefa <texto>] [--artefato <ref>] [--projeto <id>]
//       → {"id","ticket","estado"}  guarde o ticket: só ele consulta e cancela este pedido
//   status   <id> --ticket <t>      → estado e, se houver, a resposta (a primeira leitura marca "consultada")
//   resposta <id> --ticket <t>      → só a resposta (sai 5 se ainda pendente)
//   aguardar <id> --ticket <t> [--intervalo <s>=10] [--maximo <s>=3600]
//       consulta em intervalo (polling explícito) até sair de "pendente"; sai 0 respondida, 3 cancelada/encerrada,
//       4 tempo esgotado
//   cancelar <id> --ticket <t>      → desiste do PRÓPRIO pedido pendente
//
// A resposta é uma DECISÃO HUMANA REGISTRADA: não autoriza comandos privilegiados nem aprova ferramentas.
// Saídas: 0 ok · 1 erro (servidor fora, recusa) · 2 uso · 3 cancelada/encerrada · 4 tempo esgotado · 5 pendente
import { readFileSync } from 'node:fs'

const args = process.argv.slice(2)
const flags = new Map()
const posicionais = []
for (let i = 0; i < args.length; i++) {
  const a = args[i]
  if (a === '--nao-bloqueante') flags.set('nao-bloqueante', true)
  else if (a.startsWith('--')) {
    const k = a.slice(2)
    const v = args[++i]
    if (v === undefined) uso(`falta o valor de --${k}`)
    if (k === 'alternativa') flags.set(k, [...(flags.get(k) ?? []), v])
    else flags.set(k, v)
  } else posicionais.push(a)
}

function uso(msg) {
  process.stderr.write(`${msg}\nuso: rickos-decisoes.mjs --config <central.json> solicitar|status|resposta|aguardar|cancelar …\n`)
  process.exit(2)
}
function sair(codigo, obj) {
  if (obj !== undefined) process.stdout.write(JSON.stringify(obj, null, 2) + '\n')
  process.exit(codigo)
}

const arqConfig = flags.get('config') ?? process.env.RICKOS_CENTRAL
if (!arqConfig) uso('informe --config ou RICKOS_CENTRAL')
let cfg
let token
try {
  cfg = JSON.parse(readFileSync(arqConfig, 'utf8'))
  token = readFileSync(cfg.tokenAgente, 'utf8').trim()
} catch (e) {
  process.stderr.write(`configuração da Central ilegível: ${e.message}\n`)
  process.exit(1)
}

async function rpc(canal, ...a) {
  let r
  try {
    r = await fetch(`${cfg.url}/api/rpc/decisoes:${canal}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ args: a }),
      signal: AbortSignal.timeout(15_000)
    })
  } catch (e) {
    process.stderr.write(`Central fora do ar (${cfg.url}): ${e.message}\n`)
    process.exit(1)
  }
  const j = await r.json().catch(() => ({}))
  if (!r.ok || !j.ok) {
    process.stderr.write(`recusado (${r.status}): ${j.error ?? j.motivo ?? 'erro'}\n`)
    process.exit(1)
  }
  return j.result
}

const [comando, id] = posicionais
const ticket = flags.get('ticket')
const precisaId = () => {
  if (!id) uso('informe o id da decisão')
  if (!ticket) uso('informe --ticket')
}

if (comando === 'solicitar') {
  const pedido = {
    tipo: flags.get('tipo') ?? 'arquitetural',
    motor: flags.get('motor'),
    sessao: flags.get('sessao'),
    pergunta: flags.get('pergunta'),
    contexto: flags.get('contexto'),
    alternativas: flags.get('alternativa') ?? [],
    recomendacao: flags.get('recomendacao'),
    consequencias: flags.get('consequencias'),
    bloqueante: !flags.get('nao-bloqueante'),
    tarefa: flags.get('tarefa'),
    artefato: flags.get('artefato'),
    projeto: flags.has('projeto') ? Number(flags.get('projeto')) : null
  }
  if (!pedido.motor || !pedido.sessao || !pedido.pergunta) uso('solicitar exige --motor, --sessao e --pergunta')
  sair(0, await rpc('solicitar', pedido))
} else if (comando === 'status') {
  precisaId()
  sair(0, await rpc('consultar', id, ticket))
} else if (comando === 'resposta') {
  precisaId()
  const r = await rpc('consultar', id, ticket)
  if (r.estado === 'pendente') sair(5, { estado: r.estado })
  sair(r.resposta ? 0 : 3, { estado: r.estado, resposta: r.resposta, natureza: r.natureza, naoAutoriza: r.naoAutoriza })
} else if (comando === 'aguardar') {
  precisaId()
  const intervalo = Math.max(2, Number(flags.get('intervalo') ?? 10)) * 1000
  const ate = Date.now() + Math.max(1, Number(flags.get('maximo') ?? 3600)) * 1000
  for (;;) {
    const r = await rpc('consultar', id, ticket)
    if (r.estado !== 'pendente') sair(r.estado === 'respondida' ? 0 : 3, r)
    if (Date.now() + intervalo > ate) sair(4, { estado: r.estado, aviso: 'tempo esgotado; a decisão continua pendente' })
    await new Promise((ok) => setTimeout(ok, intervalo))
  }
} else if (comando === 'cancelar') {
  precisaId()
  sair(0, await rpc('cancelar', id, ticket))
} else uso(`comando desconhecido: ${comando ?? '(nenhum)'}`)
