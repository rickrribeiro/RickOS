import crypto from 'node:crypto'
import { validarPedido, validarResposta, type Alternativa, type EstadoDaDecisao, type Motor, type TipoDeDecisao } from '../../shared/decisoes/modelo'
import type { DecisaoParaInterface, RespostaParaAgente } from '../../shared/decisoes/contrato'
import { enviarMensagemDaPessoa } from '../aiconv/publico'
import { conexao, tx } from '../database/sql'
import { broadcast } from '../events'
import { tt } from '../i18n'
import { credencialDaChamada, iguais } from '../seguranca'
import { notify } from '../services/notifications'
import { aoEventoRegistrado, sessaoPorChave } from './observacao'

/**
 * Decisões (Fase 6B.6/6B.7). Três coisas DISTINTAS que a Central nunca mistura:
 *   - decisão humana registrada (isto): uma pessoa escolhe; o agente consulta;
 *   - autorização operacional: nenhuma; uma decisão "arquitetural" ou um "pedido de aprovação operacional" não
 *     autoriza comando privilegiado;
 *   - aprovação nativa de ferramenta do fornecedor: continua no fluxo do próprio agente (Prompt Runner: conv:respond).
 * Conteúdo do agente é NÃO CONFIÁVEL: guardado e mostrado como texto, nunca executado nem repassado a outro modelo.
 *
 * Quem pode o quê (servidor; ROTAS_POR_FINALIDADE barra antes, isto é a segunda camada):
 *   solicitar/consultar/cancelar: token de agente (ou a pessoa); consultar e cancelar exigem o TICKET do pedido.
 *   responder/encerrar/entregar/listar: só a pessoa (sessão do navegador ou chave de acesso). Limite: protege contra
 *   erro de agente, não contra um processo que lê a chave de acesso do disco.
 */

interface Linha {
  id: string
  tipo: TipoDeDecisao
  pergunta: string
  contexto: string | null
  alternativas: string
  recomendacao: string | null
  consequencias: string | null
  bloqueante: number
  motor: Motor
  sessao: string
  projetoId: number | null
  tarefa: string | null
  artefato: string | null
  estado: EstadoDaDecisao
  ticketHash: string
  solicitadaPor: string
  criadaEm: string
  respostaAlternativa: number | null
  respostaTexto: string | null
  respondidaPor: string | null
  respondidaEm: string | null
  consultadaEm: string | null
  entregueEm: string | null
  retomadaEm: string | null
  canceladaEm: string | null
  encerradaEm: string | null
}

export class DecisaoRecusada extends Error {}
export class SoPessoa extends Error {
  constructor() {
    super(tt('decisoes.soPessoa'))
  }
}

const hash = (t: string): string => crypto.createHash('sha256').update(t).digest('hex')
const agora = (): string => new Date().toISOString()
const avisar = (id: string): void => broadcast('decisoes:update', { tipo: 'decisao', id })

export function exigirPessoa(): string {
  const c = credencialDaChamada()
  if (c === 'cookie' || c === 'bearer') return `humano:${c}`
  if (c === undefined) return 'humano:interno'
  throw new SoPessoa()
}

async function linha(id: string): Promise<Linha> {
  const l = (await conexao()).one<Linha>('SELECT * FROM dec_decisoes WHERE id = ?', [id])
  if (!l) throw new DecisaoRecusada(tt('decisoes.naoEncontrada'))
  return l
}

function conferirTicket(l: Linha, ticket: unknown): void {
  if (typeof ticket !== 'string' || !iguais(hash(ticket), l.ticketHash)) throw new DecisaoRecusada(tt('decisoes.ticketInvalido'))
}

const alternativasDe = (l: Linha): Alternativa[] => {
  try {
    return JSON.parse(l.alternativas) as Alternativa[]
  } catch {
    return []
  }
}

export function paraInterface(l: Linha, sessao: { estado: string; conversaId: string | null } | null): DecisaoParaInterface {
  return {
    id: l.id,
    tipo: l.tipo,
    pergunta: l.pergunta,
    contexto: l.contexto,
    alternativas: alternativasDe(l),
    recomendacao: l.recomendacao,
    consequencias: l.consequencias,
    bloqueante: !!l.bloqueante,
    motor: l.motor,
    sessao: l.sessao,
    sessaoEstado: sessao?.estado ?? null,
    controlavel: !!sessao?.conversaId,
    projetoId: l.projetoId,
    tarefa: l.tarefa,
    artefato: l.artefato,
    estado: l.estado,
    solicitadaPor: l.solicitadaPor,
    criadaEm: l.criadaEm,
    resposta: l.respondidaEm ? { alternativa: l.respostaAlternativa, texto: l.respostaTexto } : null,
    respondidaPor: l.respondidaPor,
    respondidaEm: l.respondidaEm,
    consultadaEm: l.consultadaEm,
    entregueEm: l.entregueEm,
    retomadaEm: l.retomadaEm,
    canceladaEm: l.canceladaEm,
    encerradaEm: l.encerradaEm
  }
}

/** Pedido de um agente. Devolve o ticket UMA vez (guardado só como hash): é ele que consulta e cancela. */
export async function solicitar(bruto: unknown): Promise<{ id: string; ticket: string; estado: EstadoDaDecisao }> {
  const r = validarPedido(bruto)
  if (!r.ok) throw new DecisaoRecusada(r.erro)
  const p = r.pedido
  const c = credencialDaChamada()
  const por = c === 'agente' ? 'agente' : c === 'cookie' || c === 'bearer' ? `humano:${c}` : 'interno'
  const id = crypto.randomUUID()
  const ticket = crypto.randomBytes(24).toString('base64url')
  const projeto = p.projeto ?? (await sessaoPorChave(p.motor, p.sessao))?.projetoId ?? null
  await tx((db) =>
    db.run(
      `INSERT INTO dec_decisoes (id, tipo, pergunta, contexto, alternativas, recomendacao, consequencias, bloqueante, motor, sessao, projetoId, tarefa, artefato, estado, ticketHash, solicitadaPor, criadaEm)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pendente', ?, ?, ?)`,
      [id, p.tipo, p.pergunta, p.contexto, JSON.stringify(p.alternativas), p.recomendacao, p.consequencias, p.bloqueante ? 1 : 0, p.motor, p.sessao, projeto, p.tarefa, p.artefato, hash(ticket), por, agora()]
    )
  )
  avisar(id)
  if (p.bloqueante) void notify({ title: tt('decisoes.novaBloqueante', { motor: p.motor }), body: p.pergunta.slice(0, 160), source: 'ia', page: 'decisoes' })
  return { id, ticket, estado: 'pendente' }
}

/**
 * Consulta do agente (com o ticket). A primeira leitura de uma resposta marca "consultada". A resposta vem rotulada
 * como decisão humana registrada, que não autoriza comando nem aprova ferramenta.
 */
export async function consultar(id: string, ticket: unknown): Promise<RespostaParaAgente> {
  const l = await linha(id)
  conferirTicket(l, ticket)
  if (l.estado === 'respondida' && !l.consultadaEm) {
    await tx((db) => db.run('UPDATE dec_decisoes SET consultadaEm = ? WHERE id = ? AND consultadaEm IS NULL', [agora(), id]))
    avisar(id)
  }
  const alts = alternativasDe(l)
  return {
    id: l.id,
    estado: l.estado,
    natureza: 'decisao-humana-registrada',
    naoAutoriza: 'Não autoriza comandos privilegiados nem aprova ferramentas; a aprovação de ferramenta continua no fluxo do agente.',
    resposta: l.respondidaEm
      ? { alternativa: l.respostaAlternativa, rotulo: l.respostaAlternativa != null ? (alts[l.respostaAlternativa]?.rotulo ?? null) : null, texto: l.respostaTexto, respondidaEm: l.respondidaEm }
      : null
  }
}

/** O agente desiste do PRÓPRIO pedido pendente (com o ticket). */
export async function cancelar(id: string, ticket: unknown): Promise<{ estado: EstadoDaDecisao }> {
  const l = await linha(id)
  conferirTicket(l, ticket)
  if (l.estado !== 'pendente') throw new DecisaoRecusada(tt('decisoes.estadoNaoPermite', { estado: l.estado }))
  await tx((db) => db.run("UPDATE dec_decisoes SET estado = 'cancelada', canceladaEm = ? WHERE id = ? AND estado = 'pendente'", [agora(), id]))
  avisar(id)
  return { estado: 'cancelada' }
}

/** Resposta de uma PESSOA. Agente (mesmo com o ticket) nunca responde. */
export async function responder(id: string, bruta: unknown): Promise<DecisaoParaInterface> {
  const por = exigirPessoa()
  const l = await linha(id)
  if (l.estado !== 'pendente') throw new DecisaoRecusada(tt('decisoes.estadoNaoPermite', { estado: l.estado }))
  const r = validarResposta(bruta, alternativasDe(l).length)
  if (!r.ok) throw new DecisaoRecusada(r.erro)
  const mudou = await tx(
    (db) =>
      db.run("UPDATE dec_decisoes SET estado = 'respondida', respostaAlternativa = ?, respostaTexto = ?, respondidaPor = ?, respondidaEm = ? WHERE id = ? AND estado = 'pendente'", [r.resposta.alternativa, r.resposta.texto, por, agora(), id]).changes
  )
  if (!mudou) throw new DecisaoRecusada(tt('decisoes.estadoNaoPermite', { estado: (await linha(id)).estado }))
  avisar(id)
  return comSessao(await linha(id))
}

/** Uma pessoa arquiva: notificação vista, decisão respondida já tratada, ou pendente que não será respondida. */
export async function encerrar(id: string): Promise<DecisaoParaInterface> {
  exigirPessoa()
  const l = await linha(id)
  if (l.estado === 'cancelada' || l.estado === 'encerrada') throw new DecisaoRecusada(tt('decisoes.estadoNaoPermite', { estado: l.estado }))
  await tx((db) => db.run("UPDATE dec_decisoes SET estado = 'encerrada', encerradaEm = ? WHERE id = ?", [agora(), id]))
  avisar(id)
  return comSessao(await linha(id))
}

/**
 * Entrega a resposta a uma execução CONTROLÁVEL (conversa do Prompt Runner), como mensagem da pessoa, pelo fluxo
 * normal de `conv:send` (mesmas regras de origem). Só por ação explícita da pessoa. Sessão externa: o agente consulta.
 */
export async function entregar(id: string): Promise<DecisaoParaInterface> {
  exigirPessoa()
  const l = await linha(id)
  if (l.estado !== 'respondida') throw new DecisaoRecusada(tt('decisoes.estadoNaoPermite', { estado: l.estado }))
  const s = await sessaoPorChave(l.motor, l.sessao)
  if (!s?.conversaId) throw new DecisaoRecusada(tt('decisoes.semConversa'))
  const alt = l.respostaAlternativa != null ? alternativasDe(l)[l.respostaAlternativa]?.rotulo : null
  const resposta = [alt ? tt('decisoes.alternativaEscolhida', { rotulo: alt }) : null, l.respostaTexto].filter(Boolean).join(' — ')
  await enviarMensagemDaPessoa(s.conversaId, tt('decisoes.entregaTexto', { pergunta: l.pergunta, resposta }))
  await tx((db) => db.run('UPDATE dec_decisoes SET entregueEm = ? WHERE id = ?', [agora(), id]))
  avisar(id)
  return comSessao(await linha(id))
}

async function comSessao(l: Linha): Promise<DecisaoParaInterface> {
  const s = await sessaoPorChave(l.motor, l.sessao)
  return paraInterface(l, s ? { estado: s.estado, conversaId: s.conversaId } : null)
}

/** Pendentes (bloqueantes primeiro, mais antigas primeiro) ou histórico (respondidas, canceladas, encerradas). */
export async function listar(qual: 'pendentes' | 'historico', limite = 300): Promise<DecisaoParaInterface[]> {
  exigirPessoa()
  const db = await conexao()
  const ls =
    qual === 'pendentes'
      ? db.all<Linha>("SELECT * FROM dec_decisoes WHERE estado = 'pendente' ORDER BY bloqueante DESC, criadaEm ASC LIMIT ?", [limite])
      : db.all<Linha>("SELECT * FROM dec_decisoes WHERE estado != 'pendente' ORDER BY COALESCE(encerradaEm, canceladaEm, respondidaEm, criadaEm) DESC LIMIT ?", [limite])
  const out: DecisaoParaInterface[] = []
  for (const l of ls) out.push(await comSessao(l))
  return out
}

/** Sessões (motor|sessão) com decisão bloqueante pendente: derivação "aguardando decisão" do estado exibido. */
export async function sessoesAguardandoDecisao(): Promise<Set<string>> {
  const ls = (await conexao()).all<{ motor: string; sessao: string }>("SELECT DISTINCT motor, sessao FROM dec_decisoes WHERE estado = 'pendente' AND bloqueante = 1", [])
  return new Set(ls.map((x) => `${x.motor}|${x.sessao}`))
}

/**
 * Execução retomada (observada): depois de entregue (Prompt Runner) ou consultada (agente externo), o primeiro evento
 * de atividade mais novo que isso na mesma sessão. É observação, não prova de que a resposta foi seguida.
 */
const ATIVIDADE = new Set(['turno.inicio', 'subagente.inicio', 'interacao.pedida', 'turno.fim'])
aoEventoRegistrado((e, r) => {
  if (r.atrasado || !ATIVIDADE.has(e.tipo)) return
  void tx((db) =>
    db.run(
      "UPDATE dec_decisoes SET retomadaEm = ? WHERE motor = ? AND sessao = ? AND estado IN ('respondida', 'encerrada') AND retomadaEm IS NULL AND COALESCE(entregueEm, consultadaEm) IS NOT NULL AND COALESCE(entregueEm, consultadaEm) <= ?",
      [agora(), e.motor, e.sessao, e.em]
    ).changes
  )
    .then((n) => n && broadcast('decisoes:update', { tipo: 'decisao', id: null }))
    .catch(() => undefined)
})
