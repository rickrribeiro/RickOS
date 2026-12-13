/**
 * Radar de novidades: botão → uma chamada ao Gemini com Google Search para as obras monitoradas
 * (lotes só acima de MAX_OBRAS_POR_CHAMADA, sem quebrar franquias). Nada aqui roda sozinho: só
 * `verificarNovidades`, chamado pelo canal ent:verificar a partir de um clique.
 *
 * A IA traz FATOS externos; o rickOS grava os confirmados em ent_releases (origem 'ia') e calcula
 * localmente o que está pendente (emDia). Novidades (ent_news) só para o que é novo ou mudou de
 * forma relevante (anúncio → lançamento, data mais precisa ou remarcada). Progresso, nota, status
 * e histórico pessoal nunca são tocados. Não guarda o texto gerado nem páginas: só fatos e
 * referências das fontes (ver ressalva contratual em docs/entretenimento.md).
 */
import crypto from 'crypto'
import {
  PRECISOES_DATA,
  elegivelAoRadar,
  emDia,
  normalizarTitulo,
  type DesfechoConsulta,
  type Lancamento,
  type ObraInput,
  type ObraResumo
} from '../../shared/entretenimento'
import type { EscopoRadar, EstadoRadar, NovidadeRadar, ConsultaRadar, PlanoRadar } from '../../shared/entretenimentoRadar'
import { MODELO_RADAR, RADAR_SCHEMA, VERSAO_RADAR, aceitaSchemaComBusca } from '../../shared/prompts/entretenimento/radar'
import { getSetting } from '../configuracoes'
import { recordAiUsage } from '../ia/uso'
import { tt } from '../i18n'
import { montarChamada, resolverExecucao } from '../ia/gateway'
import { ErroGemini, gerarComBusca, type ClienteGemini, type ResultadoGemini } from '../ia/motores/gemini'
import { decodeSecret } from '../services/secrets'
import { agruparPorFranquia, interpretar, lotes, montarEntrada, urlsDasFontes, type Interpretacao } from './radarContrato'
import * as repo from './repo'
import { type Conexao } from '../database/sql'

/** Mesma chave do Gemini do Resumo de Notícias (Configurações), criptografada em settings. */
const CHAVE_GEMINI = 'gemini_api_key'

/** Preço por 1M tokens (saída inclui raciocínio). Modelo fora da tabela: custo não calculado. */
const PRECOS: Record<string, { entrada: number; saida: number; pesquisa: 'consulta' | 'prompt' }> = {
  'gemini-3.1-flash-lite': { entrada: 0.25, saida: 1.5, pesquisa: 'consulta' },
  'gemini-3.5-flash-lite': { entrada: 0.3, saida: 2.5, pesquisa: 'consulta' },
  'gemini-2.5-flash-lite': { entrada: 0.1, saida: 0.4, pesquisa: 'prompt' },
  'gemini-2.5-flash': { entrada: 0.3, saida: 2.5, pesquisa: 'prompt' }
}
/** Gemini 3+: por pesquisa (após 5.000/mês grátis); 2.5: por prompt (após a franquia diária). */
const PRECO_PESQUISA = { consulta: 14 / 1000, prompt: 35 / 1000 }

let cliente: ClienteGemini | undefined
/** Testes: troca o cliente do Gemini por um mock (nunca há chamada real nos testes). */
export function definirClienteGemini(c: ClienteGemini | undefined): void {
  cliente = c
}

// ── Escopo e plano ───────────────────────────────────────────────────────────

/** Obras do escopo que podem ir ao Radar (regra aplicada AQUI, não só na UI). */
async function obrasDoEscopo(e: EscopoRadar): Promise<ObraResumo[]> {
  const todas = (await repo.listarObras()).filter(elegivelAoRadar)
  switch (e?.tipo) {
    case 'obra':
      return todas.filter((o) => o.id === Number(e.id))
    case 'franquia':
      return todas.filter((o) => o.franquiaId === Number(e.id))
    case 'obras': {
      const ids = new Set((Array.isArray(e.ids) ? e.ids : []).map(Number))
      return todas.filter((o) => ids.has(o.id))
    }
    default:
      return todas
  }
}

/** Modelo em uso: o da setting (Configurações) ou o padrão. */
const modeloAtual = async (): Promise<string> => (await resolverExecucao('entretenimento.radar')).modelo || MODELO_RADAR

export async function planoRadar(e: EscopoRadar): Promise<PlanoRadar> {
  const obras = await obrasDoEscopo(e)
  const ls = lotes(agruparPorFranquia(obras, await repo.listarFranquias()))
  return { obras: obras.length, chamadas: ls.length, modelo: await modeloAtual() }
}

// ── Execução (uma por vez) ───────────────────────────────────────────────────

let rodando: { execucao: string; inicio: string; obras: number; chamadas: number; feitas: number; escopo: EscopoRadar } | null = null
let aoMudar: (obraIds: number[] | null) => void = () => undefined
export function definirAviso(fn: (obraIds: number[] | null) => void): void {
  aoMudar = fn
}

const hojeISO = (): string => repo.agora().slice(0, 10)

/**
 * Começa a verificação e volta logo (o trabalho segue em segundo plano; a UI acompanha pelo evento
 * ent:updated). Recusa se já houver uma rodando (duplo clique, outra aba, outro dispositivo).
 */
export async function verificarNovidades(e: EscopoRadar): Promise<PlanoRadar & { execucao: string }> {
  if (rodando) throw new repo.EntError(tt('ent.erro.radarRodando'))
  const chave = decodeSecret(await getSetting(CHAVE_GEMINI))?.trim() || null
  if (!chave && !cliente) throw new repo.EntError(tt('ent.erro.radarSemChave'))
  const obras = await obrasDoEscopo(e)
  if (!obras.length) throw new repo.EntError(tt('ent.erro.radarNada'))
  const ls = lotes(agruparPorFranquia(obras, await repo.listarFranquias()))
  const execucao = crypto.randomUUID()
  rodando = { execucao, inicio: repo.agora(), obras: obras.length, chamadas: ls.length, feitas: 0, escopo: e }
  aoMudar(null)
  const trabalho = (async () => {
    try {
      for (const [i, lote] of ls.entries()) {
        await executarLote(execucao, i, ls.length, lote.flatMap((g) => g.obras), montarEntrada(lote), chave)
        if (rodando) rodando.feitas = i + 1
        aoMudar(lote.flatMap((g) => g.obras.map((o) => o.id)))
      }
    } finally {
      rodando = null
      aoMudar(null)
    }
  })()
  trabalho.catch(() => undefined) // erros já ficam gravados na consulta
  // testes esperam o fim; a RPC devolve na hora
  ultimoTrabalho = trabalho
  return { obras: obras.length, chamadas: ls.length, modelo: await modeloAtual(), execucao }
}
let ultimoTrabalho: Promise<void> = Promise.resolve()
/** Testes: espera a verificação em segundo plano terminar. */
export const aguardar = (): Promise<void> => ultimoTrabalho.catch(() => undefined)

function custo(modelo: string, r: ResultadoGemini | null): { inferenciaUsd: number | null; pesquisaMaxUsd: number | null } {
  const p = PRECOS[modelo] ?? PRECOS[Object.keys(PRECOS).sort((a, b) => b.length - a.length).find((k) => modelo.startsWith(k)) ?? '']
  if (!p || !r?.uso) return { inferenciaUsd: null, pesquisaMaxUsd: null }
  const inferenciaUsd = ((r.uso.entrada + r.uso.ferramentas) * p.entrada + (r.uso.saida + r.uso.raciocinio) * p.saida) / 1_000_000
  const n = p.pesquisa === 'consulta' ? (r.busca?.consultas.length ?? 0) : r.busca?.consultas.length ? 1 : 0
  return { inferenciaUsd, pesquisaMaxUsd: n * PRECO_PESQUISA[p.pesquisa] }
}

const MENSAGENS: Record<ErroGemini['codigo'], Parameters<typeof tt>[0]> = {
  sem_chave: 'ent.erro.radarSemChave',
  chave_invalida: 'ent.erro.radarChave',
  sem_busca: 'ent.erro.radarSemBusca',
  modelo_indisponivel: 'ent.erro.radarModelo',
  limite: 'ent.erro.radarLimite',
  tempo: 'ent.erro.radarTempo',
  bloqueado: 'ent.erro.radarProvedor',
  provedor: 'ent.erro.radarProvedor'
}

async function executarLote(execucao: string, i: number, n: number, obras: ObraResumo[], entrada: string, chave: string | null): Promise<void> {
  const ids = obras.map((o) => o.id)
  const queryId = await repo.tx((db) => {
    repo.exec(db, "INSERT INTO ent_ai_queries (kind, status, workIds, model, startedAt) VALUES ('radar', 'rodando', ?, ?, ?)", [JSON.stringify(ids), MODELO_RADAR, repo.agora()])
    return repo.lastId(db)
  })
  let r: ResultadoGemini | null = null
  let modelo = MODELO_RADAR
  try {
    const chamada = await montarChamada('entretenimento.radar', { data: hojeISO(), obras: entrada })
    modelo = chamada.modelo || MODELO_RADAR
    r = await gerarComBusca({ chave, modelo, prompt: chamada.prompt, schema: aceitaSchemaComBusca(modelo) ? RADAR_SCHEMA : undefined, maxSaida: 8192 }, cliente)
    const it = interpretar(r, obras, hojeISO())
    await gravar(queryId, execucao, i, n, obras, r, it, modelo)
  } catch (e) {
    const msg = e instanceof ErroGemini ? tt(MENSAGENS[e.codigo]) : e instanceof Error ? e.message : String(e)
    // falha não apaga nada confirmado antes: só registra a tentativa
    await repo.tx((db) => {
      repo.exec(db, "UPDATE ent_ai_queries SET status = 'erro', finishedAt = ?, error = ?, outcomes = ?, result = ? WHERE id = ?", [
        repo.agora(),
        msg.slice(0, 500),
        JSON.stringify(Object.fromEntries(ids.map((id) => [id, 'erro']))),
        // detalhe do provedor para diagnóstico (só a mensagem; a chave nunca aparece nela)
        JSON.stringify({ versao: VERSAO_RADAR, execucao, lote: [i + 1, n], detalhe: (e instanceof Error ? e.message : String(e)).replace(/key=[^&\s]+/gi, 'key=…').slice(0, 400) }),
        queryId
      ])
      for (const id of ids) repo.exec(db, "UPDATE ent_works SET radarCheckedAt = ?, radarOutcome = 'erro' WHERE id = ?", [repo.agora(), id])
    })
    registrarUso(modelo, r, true)
  }
}

function registrarUso(modelo: string, r: ResultadoGemini | null, erro: boolean): void {
  void recordAiUsage({
    source: 'entretenimento',
    model: r?.modelo ?? modelo,
    inputTokens: (r?.uso?.entrada ?? 0) + (r?.uso?.ferramentas ?? 0),
    outputTokens: (r?.uso?.saida ?? 0) + (r?.uso?.raciocinio ?? 0),
    cacheReadTokens: 0,
    cacheCreationTokens: 0,
    costUsd: custo(modelo, r).inferenciaUsd ?? 0,
    durationMs: r?.duracaoMs ?? null,
    numTurns: 1,
    isError: erro
  }).catch(() => undefined)
}

// ── Persistência ─────────────────────────────────────────────────────────────

const ORDEM_PRECISAO = ['desconhecida', 'ano', 'trimestre', 'mes', 'dia']
/** A data ficou mais precisa, ou mudou com precisão de mês/dia (remarcação)? */
function dataRelevante(a: Pick<Lancamento, 'data' | 'precisao'>, b: Pick<Lancamento, 'data' | 'precisao'>): boolean {
  const pa = ORDEM_PRECISAO.indexOf(a.precisao)
  const pb = ORDEM_PRECISAO.indexOf(b.precisao)
  if (pb > pa) return true
  return pb === pa && pb >= 3 && !!b.data && b.data !== a.data
}

/**
 * Lançado de episódio/capítulo/temporada já consumido não é novidade (o fato fica gravado).
 * Filme/especial/spin-off/continuação/cancelamento e qualquer anúncio são.
 */
function novidadeAcionavel(o: ObraResumo, l: Pick<Lancamento, 'tipo' | 'situacao' | 'temporada' | 'episodio' | 'episodioAbsoluto' | 'capituloNum'>): boolean {
  if (l.situacao !== 'lancado') return true
  if (l.tipo !== 'episodio' && l.tipo !== 'capitulo' && l.tipo !== 'temporada') return true
  return emDia(o.tipo, o.ciclo?.progresso ?? null, l) !== 'em_dia'
}

function upsertNovidade(
  db: Conexao,
  queryId: number,
  workId: number,
  chave: string,
  campos: { kind: string; state: string; title: string; season?: number | null; episode?: number | null; episodeAbs?: number | null; chapterNum?: number | null; date: string | null; datePrecision: string; sources: string[]; suggestedWork?: unknown },
  reativar: boolean
): void {
  const t = repo.agora()
  const existente = repo.one<{ id: number; status: string }>(db, 'SELECT id, status FROM ent_news WHERE workId = ? AND dedupKey = ?', [workId, chave])
  const vals = [
    campos.kind,
    campos.state,
    campos.title,
    campos.season ?? null,
    campos.episode ?? null,
    campos.episodeAbs ?? null,
    campos.chapterNum ?? null,
    campos.date,
    campos.datePrecision,
    JSON.stringify(campos.sources),
    campos.suggestedWork ? JSON.stringify(campos.suggestedWork) : null
  ]
  if (!existente) {
    repo.exec(
      db,
      `INSERT INTO ent_news (workId, queryId, kind, state, title, season, episode, episodeAbs, chapterNum, date, datePrecision, sources, suggestedWork, dedupKey, status, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'nova', ?, ?)`,
      [workId, queryId, ...vals, chave, t, t]
    )
    return
  }
  // decisão do usuário é preservada; só uma mudança relevante a traz de volta como "nova"
  if (!reativar) return
  repo.exec(
    db,
    `UPDATE ent_news SET queryId = ?, kind = ?, state = ?, title = ?, season = ?, episode = ?, episodeAbs = ?, chapterNum = ?, date = ?, datePrecision = ?, sources = ?,
       suggestedWork = COALESCE(?, suggestedWork), status = CASE WHEN status = 'adicionada' THEN status ELSE 'nova' END, updatedAt = ? WHERE id = ?`,
    [queryId, ...vals, t, existente.id]
  )
}

const tituloDoLancamento = (o: ObraResumo, l: Pick<Lancamento, 'tipo' | 'titulo' | 'temporada' | 'episodio' | 'episodioAbsoluto' | 'capituloNum'>): string =>
  l.titulo ?? [o.titulo, l.temporada != null ? `T${l.temporada}` : '', l.episodio != null ? `E${l.episodio}` : '', l.episodioAbsoluto != null ? `ep. ${l.episodioAbsoluto}` : '', l.capituloNum != null ? `cap. ${l.capituloNum}` : ''].filter(Boolean).join(' ')

async function gravar(queryId: number, execucao: string, i: number, n: number, obras: ObraResumo[], r: ResultadoGemini, it: Interpretacao, modelo: string): Promise<void> {
  // estado ATUAL das obras (o progresso pode ter mudado enquanto a consulta rodava): o snapshot
  // enviado ao modelo nunca decide o que é pendente
  const atuais = new Map((await repo.listarObras()).map((o) => [o.id, o]))
  const porId = new Map(obras.map((o) => [o.id, atuais.get(o.id) ?? o]))
  const fontes = r.busca?.fontes ?? []
  const outcomes: Record<number, DesfechoConsulta> = {}
  let novidades = 0
  await repo.tx((db) => {
    for (const res of it.obras) {
      const o = porId.get(res.obraId)!
      outcomes[o.id] = res.desfecho
      // o estado atual da obra (progresso pode ter mudado durante a consulta)
      if (!atuais.has(o.id) || !repo.one(db, 'SELECT id FROM ent_works WHERE id = ?', [o.id])) continue // excluída enquanto a consulta rodava
      repo.exec(db, 'UPDATE ent_works SET radarCheckedAt = ?, radarOutcome = ? WHERE id = ?', [repo.agora(), res.desfecho, o.id])
      const urls = urlsDasFontes(fontes, res.fontes)
      for (const l of res.lancamentos) {
        const antes = repo.one<{ state: string; date: string | null; datePrecision: string }>(db, 'SELECT state, date, datePrecision FROM ent_releases WHERE workId = ? AND dedupKey = ?', [
          o.id,
          // mesma chave que registrarLancamentoSync calcula
          repo.validarLancamento(l).chave
        ])
        const depois = repo.registrarLancamentoSync(db, o.id, { ...l, fontes: urls }, 'ia')
        const relevante =
          !antes ||
          (antes.state === 'anunciado' && depois.situacao === 'lancado') ||
          dataRelevante({ data: antes.date, precisao: (PRECISOES_DATA as readonly string[]).includes(antes.datePrecision) ? (antes.datePrecision as Lancamento['precisao']) : 'desconhecida' }, depois)
        if (!relevante || !novidadeAcionavel(o, depois)) continue
        upsertNovidade(
          db,
          queryId,
          o.id,
          depois.chave,
          {
            kind: depois.tipo,
            state: depois.situacao,
            title: tituloDoLancamento(o, depois),
            season: depois.temporada,
            episode: depois.episodio,
            episodeAbs: depois.episodioAbsoluto,
            chapterNum: depois.capituloNum,
            date: depois.data,
            datePrecision: depois.precisao,
            sources: depois.fontes
          },
          true
        )
        novidades++
      }
    }
    // obras relacionadas: sugestão (nunca cadastradas sozinhas)
    for (const rel of it.relacionadas) {
      const chave = `rel|${normalizarTitulo(rel.titulo)}`
      const antes = repo.one<{ state: string }>(db, 'SELECT state FROM ent_news WHERE workId = ? AND dedupKey = ?', [rel.obraId, chave])
      const ref = porId.get(rel.obraId)!
      upsertNovidade(
        db,
        queryId,
        rel.obraId,
        chave,
        {
          kind: rel.tipo === 'filme' ? 'filme' : 'spinoff',
          state: rel.situacao,
          title: rel.titulo,
          date: rel.data,
          datePrecision: rel.precisao,
          sources: urlsDasFontes(fontes, it.obras.find((x) => x.obraId === rel.obraId)?.fontes ?? []),
          suggestedWork: { titulo: rel.titulo, tipo: rel.tipo, franquiaId: ref.franquiaId }
        },
        !!antes && antes.state === 'anunciado' && rel.situacao === 'lancado'
      )
      if (!antes) novidades++
    }
    const inconclusivas = it.obras.filter((x) => x.desfecho === 'inconclusivo').map((x) => x.obraId)
    const c = custo(modelo, r)
    const status = it.invalida ? 'erro' : inconclusivas.length ? 'parcial' : 'ok'
    repo.exec(
      db,
      `UPDATE ent_ai_queries SET status = ?, finishedAt = ?, durationMs = ?, inputTokens = ?, outputTokens = ?, costUsd = ?, outcomes = ?, result = ?, error = ?, model = ? WHERE id = ?`,
      [
        status,
        repo.agora(),
        r.duracaoMs,
        r.uso ? r.uso.entrada + r.uso.ferramentas : null,
        r.uso ? r.uso.saida + r.uso.raciocinio : null,
        c.inferenciaUsd,
        JSON.stringify(outcomes),
        // só metadados e referências: o texto gerado e as páginas não são guardados
        JSON.stringify({
          versao: VERSAO_RADAR,
          execucao,
          lote: [i + 1, n],
          modeloEfetivo: r.modelo,
          motivoFim: r.motivoFim,
          semSchema: r.semSchema,
          comPesquisa: it.comPesquisa,
          consultas: r.busca?.consultas ?? [],
          fontes: fontes.slice(0, 40),
          sugestoesHtml: r.busca?.sugestoesHtml ?? null,
          tokens: r.uso,
          custo: { ...c, nota: 'pesquisa: estimativa máxima (sem descontar a franquia gratuita); webSearchQueries não é a contagem de cobrança' },
          inconclusivas,
          ambiguas: it.obras.filter((x) => x.ambigua).map((x) => x.obraId),
          descartados: it.obras.reduce((s, x) => s + x.descartados, 0),
          novidades
        }),
        it.invalida ? tt('ent.erro.radarResposta') : !it.comPesquisa ? tt('ent.erro.radarSemPesquisa') : null,
        r.modelo,
        queryId
      ]
    )
  })
  registrarUso(modelo, r, it.invalida)
}

// ── Leitura para a UI ────────────────────────────────────────────────────────

function aConsulta(row: Record<string, unknown>): ConsultaRadar {
  const res = (() => {
    try {
      return JSON.parse(String(row.result ?? '{}')) as Record<string, unknown>
    } catch {
      return {}
    }
  })()
  const outcomes = (() => {
    try {
      return JSON.parse(String(row.outcomes ?? '{}')) as Record<string, DesfechoConsulta>
    } catch {
      return {}
    }
  })()
  const custoR = (res.custo ?? {}) as { inferenciaUsd?: number | null; pesquisaMaxUsd?: number | null }
  return {
    id: Number(row.id),
    execucao: String(res.execucao ?? row.id),
    status: String(row.status) as ConsultaRadar['status'],
    inicio: String(row.startedAt),
    fim: (row.finishedAt as string) ?? null,
    modelo: (row.model as string) ?? null,
    obras: Object.keys(outcomes).length || JSON.parse(String(row.workIds ?? '[]')).length,
    desfechos: outcomes,
    erro: (row.error as string) ?? null,
    duracaoMs: row.durationMs == null ? null : Number(row.durationMs),
    tokensEntrada: row.inputTokens == null ? null : Number(row.inputTokens),
    tokensSaida: row.outputTokens == null ? null : Number(row.outputTokens),
    tokensRaciocinio: ((res.tokens as { raciocinio?: number } | null)?.raciocinio ?? null) as number | null,
    pesquisas: Array.isArray(res.consultas) ? res.consultas.length : null,
    custoInferenciaUsd: custoR.inferenciaUsd ?? null,
    custoPesquisaMaxUsd: custoR.pesquisaMaxUsd ?? null,
    fontes: Array.isArray(res.fontes) ? (res.fontes as { uri: string; titulo: string }[]) : [],
    sugestoesHtml: typeof res.sugestoesHtml === 'string' ? res.sugestoesHtml : null,
    novidades: Number(res.novidades ?? 0),
    versao: String(res.versao ?? ''),
    detalhe: typeof res.detalhe === 'string' ? res.detalhe : null
  }
}

export async function estadoRadar(): Promise<EstadoRadar> {
  const obras = await repo.listarObras()
  const consultas = await repo.ler((db) => repo.all(db, "SELECT * FROM ent_ai_queries WHERE kind = 'radar' ORDER BY id DESC LIMIT 20").map(aConsulta))
  const ultima = consultas[0]
  return {
    modelo: await modeloAtual(),
    monitoradas: obras.filter(elegivelAoRadar).length,
    rodando: rodando ? { inicio: rodando.inicio, obras: rodando.obras, chamadas: rodando.chamadas, feitas: rodando.feitas } : null,
    ultima: ultima ? consultas.filter((c) => c.execucao === ultima.execucao) : [],
    historico: consultas
  }
}

/** Novidades com a obra (as dispensadas só se pedidas). `acionavel` = ainda não consumida. */
export async function listarNovidades(f: { dispensadas?: boolean } = {}): Promise<NovidadeRadar[]> {
  const obras = new Map((await repo.listarObras()).map((o) => [o.id, o]))
  return repo.ler((db) =>
    repo
      .all(db, `SELECT * FROM ent_news ${f.dispensadas ? '' : "WHERE status IN ('nova', 'vista')"} ORDER BY updatedAt DESC, id DESC LIMIT 300`)
      .map((r): NovidadeRadar | null => {
        const o = obras.get(Number(r.workId))
        if (!o) return null
        const l = {
          tipo: String(r.kind) as Lancamento['tipo'],
          situacao: String(r.state) as Lancamento['situacao'],
          temporada: r.season == null ? null : Number(r.season),
          episodio: r.episode == null ? null : Number(r.episode),
          episodioAbsoluto: r.episodeAbs == null ? null : Number(r.episodeAbs),
          capituloNum: r.chapterNum == null ? null : Number(r.chapterNum)
        }
        const relacionada = r.suggestedWork ? (JSON.parse(String(r.suggestedWork)) as NovidadeRadar['relacionada']) : null
        return {
          id: Number(r.id),
          obraId: o.id,
          obraTitulo: o.titulo,
          obraTipo: o.tipo,
          franquiaTitulo: o.franquiaTitulo,
          capa: o.capa,
          ...l,
          titulo: String(r.title),
          data: (r.date as string) ?? null,
          precisao: String(r.datePrecision) as Lancamento['precisao'],
          fontes: JSON.parse(String(r.sources ?? '[]')),
          status: String(r.status) as NovidadeRadar['status'],
          relacionada,
          // reatividade local: consumiu o que saiu? deixa de ser acionável (o registro fica)
          acionavel: relacionada ? true : novidadeAcionavel(o, l),
          em: String(r.updatedAt)
        }
      })
      .filter((x): x is NovidadeRadar => !!x)
  )
}

export async function marcarNovidade(id: number, status: 'nova' | 'vista' | 'dispensada'): Promise<void> {
  if (!['nova', 'vista', 'dispensada'].includes(status)) throw new repo.EntError(tt('ent.erro.statusInvalido'))
  await repo.tx((db) => repo.exec(db, "UPDATE ent_news SET status = ?, updatedAt = ? WHERE id = ? AND status <> 'adicionada'", [status, repo.agora(), Number(id)]))
}

/** Cadastra a obra sugerida COM a confirmação do usuário (dados do formulário) e marca a novidade. */
export async function adicionarRelacionada(id: number, input: ObraInput): Promise<ObraResumo> {
  const o = await repo.criarObra(input)
  await repo.tx((db) => repo.exec(db, "UPDATE ent_news SET status = 'adicionada', updatedAt = ? WHERE id = ?", [repo.agora(), Number(id)]))
  return o
}
