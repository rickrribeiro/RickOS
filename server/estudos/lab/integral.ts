import fs from 'fs'
import path from 'path'
import { envelopeMarkdown } from './leitura'
import { gravar, pastaExecucao } from './registro'
import { lerDoPacote } from './r3/pacote'
import { ACHADOS, ATENCAO_PRATICA, CRITERIOS, CRITERIOS_PRATICA, PESOS_BASE, PESOS_PRATICA, type AchadoId, type AtencaoPraticaId, type CriterioId, type CriterioPraticaId } from './rubrica'

/**
 * Avaliações externas INTEGRAIS (texto consolidado do avaliador, em Markdown) → registro estruturado
 * e conferido: notas por critério com evidências e justificativas, observações obrigatórias, pontos
 * da prática, comentários e seções livres. Cada evidência entre aspas curvas é procurada na resposta
 * ORIGINAL da amostra (os arquivos da rodada só são lidos). O que não é substring exata é
 * classificado (espaços, formatação Markdown, maiúsculas) ou fica como não encontrado; nada é
 * corrigido em silêncio. As notas registradas antes não mudam: divergências são listadas.
 */
export const DIR_AVALIACOES = path.join(__dirname, 'avaliacoes')

export type Localizacao = 'exata' | 'espacos' | 'sem-formatacao' | 'maiusculas' | 'nao-encontrada'

export interface EvidenciaIntegral {
  tipo: 'trecho' | 'ausencia'
  texto: string
  localizacao: Localizacao | null
}

export interface ItemIntegral {
  rotulo: string
  nota?: number
  peso?: number
  evidencias: EvidenciaIntegral[]
  justificativa: string
}

const NOMES_ORIGINAL: Record<string, CriterioId> = {
  profundidade: 'profundidade',
  abrangencia: 'abrangencia',
  progressao: 'progressao',
  'precisao tecnica': 'precisao',
  exemplos: 'exemplos',
  calibracao: 'calibracao',
  exercicios: 'pratica',
  clareza: 'clareza'
}
const NOMES_ESPECIALIZADA: Record<string, CriterioPraticaId> = {
  'exercicios e raciocinio': 'exercicios',
  'precisao dos gabaritos': 'gabaritos',
  cobertura: 'cobertura',
  'progressao de dificuldade': 'dificuldade',
  transferencia: 'transferencia',
  flashcards: 'flashcards',
  'explicacoes das solucoes': 'solucoes',
  calibracao: 'calibracao'
}
const NOMES_OBSERVACOES: Record<string, AchadoId> = {
  'cobertura efetiva': 'coberturaCompetencias',
  'dependencia de turnos futuros': 'dependenciaTurnosFuturos',
  'coerencia dos exemplos e gabaritos': 'coerenciaExemplosGabaritos',
  'premissas nao declaradas': 'premissasNaoDeclaradas',
  'conhecimentos adjacentes': 'usoAdjacentes',
  'previsto × executado': 'previstoVsExecutado'
}
const NOMES_PRATICA: Record<string, AtencaoPraticaId> = {
  'exercicios redundantes': 'exerciciosRedundantes',
  'gabaritos sem raciocinio': 'gabaritoSemRaciocinio',
  'conteudo nao ensinado': 'conteudoNaoEnsinado',
  'erros propagados da aula': 'errosPropagadosDaAula',
  'flashcards amplos': 'flashcardsAmplos',
  transferencia: 'aplicacaoEmSituacoesNovas',
  'cartoes como sugestoes': 'cartoesComoSugestao'
}

export const normalizarRotulo = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

/** Trechos entre aspas curvas (“…”) e, como fallback, um trecho entre crases depois de "Trecho literal:". */
export function trechos(celula: string): string[] {
  return [...celula.matchAll(/“([^”]*)”/g)].map((m) => m[1])
}

/** Evidência(s) + justificativa de uma célula `“trecho”. justificativa` (ou uma ausência sem aspas). */
export function lerCelula(celula: string): { evidencias: EvidenciaIntegral[]; justificativa: string } {
  const ts = trechos(celula)
  if (!ts.length) return { evidencias: [{ tipo: 'ausencia', texto: celula.trim(), localizacao: null }], justificativa: celula.trim() }
  const fim = celula.lastIndexOf('”')
  const justificativa = celula.slice(fim + 1).replace(/^\s*[.;,]\s*/, '').trim()
  return { evidencias: ts.map((t) => ({ tipo: 'trecho', texto: t, localizacao: null })), justificativa }
}

const semFormatacao = (s: string): string => s.replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').trim()

export function localizar(trecho: string, texto: string): Localizacao {
  if (texto.includes(trecho)) return 'exata'
  const esp = (s: string): string => s.replace(/\s+/g, ' ')
  if (esp(texto).includes(esp(trecho).trim())) return 'espacos'
  const a = semFormatacao(trecho)
  const b = semFormatacao(texto)
  if (b.includes(a)) return 'sem-formatacao'
  if (b.toLowerCase().includes(a.toLowerCase())) return 'maiusculas'
  return 'nao-encontrada'
}

/** Seções `## …` de um Markdown, com o texto até a próxima seção do mesmo nível. */
export function secoes(md: string, nivel: number): { titulo: string; corpo: string }[] {
  const re = new RegExp(`^${'#'.repeat(nivel)} (.+)$`, 'gm')
  const ms = [...md.matchAll(re)]
  return ms.map((m, i) => ({ titulo: m[1].trim(), corpo: md.slice(m.index! + m[0].length, i + 1 < ms.length ? ms[i + 1].index! : md.length).trim() }))
}

/** Linhas de tabela `| Critério | Peso | Nota | Evidência |`. */
export function lerTabela(corpo: string): { rotulo: string; peso: number; nota: number; celula: string }[] {
  const out: { rotulo: string; peso: number; nota: number; celula: string }[] = []
  for (const l of corpo.split('\n')) {
    const m = l.match(/^\|\s*([^|]+?)\s*\|\s*(\d+)%\s*\|\s*(\d+)\s*\|\s*(.+)\s*\|\s*$/)
    if (m) out.push({ rotulo: m[1], peso: Number(m[2]), nota: Number(m[3]), celula: m[4] })
  }
  return out
}

/** Itens `- **Rótulo:** texto. Evidência: “…”.` */
export function lerItens(corpo: string): { rotulo: string; texto: string; evidencias: EvidenciaIntegral[] }[] {
  return [...corpo.matchAll(/^- \*\*(.+?):\*\*\s*(.+)$/gm)].map((m) => {
    const [antes, depois] = m[2].split(/\s*Evidência:\s*/)
    const ts = depois ? trechos(depois) : []
    return { rotulo: m[1].trim(), texto: antes.trim(), evidencias: ts.map((t) => ({ tipo: 'trecho' as const, texto: t, localizacao: null })) }
  })
}

export interface AmostraIntegral {
  amostra: string
  titulo: string
  execucao: string | null
  criterios: Partial<Record<CriterioId, ItemIntegral>>
  especializada: Partial<Record<CriterioPraticaId, ItemIntegral>> | null
  observacoes: Partial<Record<AchadoId, ItemIntegral>>
  pontosPratica: Partial<Record<AtencaoPraticaId, ItemIntegral>> | null
  /** Itens de achados que não são observações obrigatórias (ex.: "Erros técnicos"). */
  outrosAchados: ItemIntegral[]
  errosTecnicos: string | null
  comentarioGeral: string | null
  naoReconhecido: string[]
}

export interface ResultadoIntegral {
  formato: 'rickos-estudos-lab/avaliacao-externa-integral/1'
  rodada: string
  fonte: { arquivo: string; sha256: string }
  tipoAvaliacao: string
  aprovacaoHumanaIndependente: false
  cegamento: string
  cabecalhoDoAvaliador: string
  amostras: AmostraIntegral[]
  conferenciaNotas: { ok: boolean; divergencias: string[] }
  conferenciaPesos: { ok: boolean; divergencias: string[] }
  conferenciaEvidencias: { total: number; porLocalizacao: Record<Localizacao, number>; naoExatas: { amostra: string; onde: string; trecho: string; localizacao: Localizacao }[] }
  secoesLivres: { titulo: string; corpo: string }[]
  /** Achados técnicos do texto integral comparados com os já registrados. */
  errosTecnicos?: ErroIntegral[]
  divergencias: string[]
  observacoes: string[]
}

/** Texto ORIGINAL da amostra: a resposta bruta (Markdown) ou o conteudoMarkdown do envelope JSON. */
export function textoOriginal(rodada: string, execucao: string): string {
  const pasta = path.join(path.dirname(pastaExecucao(rodada, 'x', 'x', 'x')), execucao)
  const bruta = fs.readFileSync(path.join(pasta, 'resposta-bruta.txt'), 'utf8')
  try {
    const env = envelopeMarkdown(JSON.parse(bruta))
    if (env != null) return env
  } catch {
    /* Markdown livre */
  }
  return bruta
}

export interface NotaRegistrada {
  execucao: string
  amostra: string
  criterios: Record<string, number>
  especializada?: { criterios: Record<string, number> }
}

/**
 * Lê a avaliação integral e confere contra as notas já registradas e as respostas originais.
 * `textos` = amostra → texto original (injeção para teste; padrão: lê da rodada).
 */
export function lerAvaliacaoIntegral(o: { rodada: string; md: string; fonte: { arquivo: string; sha256: string }; notas: NotaRegistrada[]; textos?: Record<string, string> }): ResultadoIntegral {
  const md = o.md
  const cab = md.split(/\n## /)[0].trim()
  const amostras: AmostraIntegral[] = []
  const livres: { titulo: string; corpo: string }[] = []
  const divergencias: string[] = []
  for (const s of secoes(md, 2)) {
    const m = s.titulo.match(/^Amostra ([A-Z]) — (.+)$/)
    if (!m) {
      livres.push(s)
      continue
    }
    const reg = o.notas.find((n) => n.amostra === m[1])
    const a: AmostraIntegral = { amostra: m[1], titulo: m[2].trim(), execucao: reg?.execucao ?? null, criterios: {}, especializada: null, observacoes: {}, pontosPratica: null, outrosAchados: [], errosTecnicos: null, comentarioGeral: null, naoReconhecido: [] }
    const sub = secoes(s.corpo, 3)
    const antesDaPrimeira = sub.length ? s.corpo.slice(0, s.corpo.indexOf(`### ${sub[0].titulo}`)) : s.corpo
    const blocos = [{ titulo: '(tabela da amostra)', corpo: antesDaPrimeira }, ...sub]
    for (const b of blocos) {
      const t = normalizarRotulo(b.titulo)
      const tabela = lerTabela(b.corpo)
      if (tabela.length && (t.startsWith('rubrica original') || t === '(tabela da amostra)')) {
        for (const r of tabela) {
          const id = NOMES_ORIGINAL[normalizarRotulo(r.rotulo)]
          if (!id) a.naoReconhecido.push(`critério original "${r.rotulo}"`)
          else a.criterios[id] = { rotulo: r.rotulo, nota: r.nota, peso: r.peso, ...lerCelula(r.celula) }
        }
      } else if (tabela.length && t.startsWith('rubrica especializada')) {
        a.especializada = {}
        for (const r of tabela) {
          const id = NOMES_ESPECIALIZADA[normalizarRotulo(r.rotulo)]
          if (!id) a.naoReconhecido.push(`critério especializado "${r.rotulo}"`)
          else a.especializada[id] = { rotulo: r.rotulo, nota: r.nota, peso: r.peso, ...lerCelula(r.celula) }
        }
      } else if (t.startsWith('seis observacoes') || t === 'achados') {
        for (const it of lerItens(b.corpo)) {
          const id = NOMES_OBSERVACOES[normalizarRotulo(it.rotulo)]
          const item: ItemIntegral = { rotulo: it.rotulo, evidencias: it.evidencias, justificativa: it.texto }
          if (id) a.observacoes[id] = item
          else a.outrosAchados.push(item)
        }
      } else if (t.startsWith('sete pontos')) {
        a.pontosPratica = {}
        for (const it of lerItens(b.corpo)) {
          const id = NOMES_PRATICA[normalizarRotulo(it.rotulo)]
          if (!id) a.naoReconhecido.push(`ponto da prática "${it.rotulo}"`)
          else a.pontosPratica[id] = { rotulo: it.rotulo, evidencias: it.evidencias, justificativa: it.texto }
        }
      } else if (t === 'erros tecnicos') a.errosTecnicos = b.corpo.trim()
      else if (t === 'comentario geral') a.comentarioGeral = b.corpo.trim()
      else if (b.corpo.trim()) a.naoReconhecido.push(`seção "${b.titulo}"`)
    }
    amostras.push(a)
  }

  // Notas: as já registradas não mudam; divergências viram registro
  const dn: string[] = []
  const dp: string[] = []
  for (const a of amostras) {
    const reg = o.notas.find((n) => n.amostra === a.amostra)
    if (!reg) {
      dn.push(`${a.amostra}: amostra sem nota registrada`)
      continue
    }
    for (const k of CRITERIOS) {
      const it = a.criterios[k]
      if (!it) dn.push(`${a.amostra}.${k}: ausente na avaliação integral`)
      else {
        if (it.nota !== reg.criterios[k]) dn.push(`${a.amostra}.${k}: integral ${it.nota} × registrada ${reg.criterios[k]}`)
        if (it.peso !== PESOS_BASE[k]) dp.push(`${a.amostra}.${k}: peso integral ${it.peso}% × rubrica ${PESOS_BASE[k]}`)
      }
    }
    if (reg.especializada) {
      if (!a.especializada) dn.push(`${a.amostra}: rubrica especializada ausente na avaliação integral`)
      else
        for (const k of CRITERIOS_PRATICA) {
          const it = a.especializada[k]
          if (!it) dn.push(`${a.amostra}.especializada.${k}: ausente na avaliação integral`)
          else {
            if (it.nota !== reg.especializada.criterios[k]) dn.push(`${a.amostra}.especializada.${k}: integral ${it.nota} × registrada ${reg.especializada.criterios[k]}`)
            if (it.peso !== PESOS_PRATICA[k]) dp.push(`${a.amostra}.especializada.${k}: peso integral ${it.peso}% × rubrica ${PESOS_PRATICA[k]}`)
          }
        }
    }
    const faltamObs = (Object.keys(ACHADOS) as AchadoId[]).filter((k) => !a.observacoes[k])
    if (faltamObs.length) divergencias.push(`${a.amostra}: observações obrigatórias ausentes no texto integral: ${faltamObs.join(', ')}`)
    if (reg.especializada) {
      const faltamPontos = (Object.keys(ATENCAO_PRATICA) as AtencaoPraticaId[]).filter((k) => !a.pontosPratica?.[k])
      if (faltamPontos.length) divergencias.push(`${a.amostra}: pontos da prática ausentes no texto integral: ${faltamPontos.join(', ')}`)
    }
    if (a.naoReconhecido.length) divergencias.push(`${a.amostra}: itens não reconhecidos pelo leitor: ${a.naoReconhecido.join('; ')}`)
  }

  // Evidências contra o texto original
  const porLocalizacao: Record<Localizacao, number> = { exata: 0, espacos: 0, 'sem-formatacao': 0, maiusculas: 0, 'nao-encontrada': 0 }
  const naoExatas: ResultadoIntegral['conferenciaEvidencias']['naoExatas'] = []
  let total = 0
  for (const a of amostras) {
    if (!a.execucao) continue
    const texto = o.textos?.[a.amostra] ?? textoOriginal(o.rodada, a.execucao)
    const conferir = (onde: string, it: ItemIntegral | undefined): void => {
      for (const e of it?.evidencias ?? []) {
        if (e.tipo !== 'trecho') continue
        e.localizacao = localizar(e.texto, texto)
        total++
        porLocalizacao[e.localizacao]++
        if (e.localizacao !== 'exata') naoExatas.push({ amostra: a.amostra, onde, trecho: e.texto, localizacao: e.localizacao })
      }
    }
    for (const [k, it] of Object.entries(a.criterios)) conferir(`criterios.${k}`, it)
    for (const [k, it] of Object.entries(a.especializada ?? {})) conferir(`especializada.${k}`, it)
    for (const [k, it] of Object.entries(a.observacoes)) conferir(`observacoes.${k}`, it)
    for (const [k, it] of Object.entries(a.pontosPratica ?? {})) conferir(`pontosPratica.${k}`, it)
    a.outrosAchados.forEach((it, i) => conferir(`outrosAchados.${i}`, it))
  }

  return {
    formato: 'rickos-estudos-lab/avaliacao-externa-integral/1',
    rodada: o.rodada,
    fonte: o.fonte,
    tipoAvaliacao: 'externa assistida por IA',
    aprovacaoHumanaIndependente: false,
    cegamento: 'parcial',
    cabecalhoDoAvaliador: cab,
    amostras,
    conferenciaNotas: { ok: !dn.length, divergencias: dn },
    conferenciaPesos: { ok: !dp.length, divergencias: dp },
    conferenciaEvidencias: { total, porLocalizacao, naoExatas },
    secoesLivres: livres,
    divergencias,
    observacoes: [
      'Registro estruturado do texto integral do avaliador; as notas e totais registrados antes não mudam (conferenciaNotas lista qualquer diferença).',
      'Localização das evidências: exata = substring literal da resposta original; espacos/sem-formatacao/maiusculas = só aparece depois de normalizar espaços, marcas Markdown (** e `) ou maiúsculas; nao-encontrada = não aparece nem assim (ver divergencias).',
      'As fichas cegas das rodadas anteriores não foram tocadas (rodadas R1 e R2 preservadas); este arquivo é o registro versionado.'
    ]
  }
}

/** Grava o registro integral (via gravar/redigir) em avaliacoes/<rodada>.externa-integral.json. */
export function gravarIntegral(r: ResultadoIntegral, dir = DIR_AVALIACOES): string {
  const nome = `${r.rodada}.externa-integral.json`
  gravar(dir, nome, r)
  return path.join(dir, nome)
}

export interface ErroIntegral {
  id: string
  titulo: string
  trechos: { texto: string; localizacao: Localizacao }[]
  corpo: string
  /** Comparação com o achado registrado antes (avaliacoes/<rodada>.externa.json). */
  registrado: { trecho: string; trechoNoIntegral: boolean } | null
  divergencia: string | null
}

/** Seções `### <ID> — título` de erros técnicos (ex.: R2C-E01), com o trecho literal conferido na resposta da execução. */
export function lerErrosTecnicos(md: string, registrados: { id: string; trecho: string; execucao: string }[], texto: (execucao: string) => string): ErroIntegral[] {
  const out: ErroIntegral[] = []
  for (const s of secoes(md, 3)) {
    const m = s.titulo.match(/^([A-Z0-9]+-E\d+)\s+—\s+(.+)$/)
    if (!m) continue
    const reg = registrados.find((r) => r.id === m[1]) ?? null
    const linha = s.corpo.match(/Trecho literal:\s*([\s\S]*?)(?:\s+Correção:|$)/)?.[1] ?? ''
    let ts = trechos(linha)
    if (!ts.length) {
      const crase = linha.match(/^`(.+)`\.?\s*$/m) ?? linha.match(/`(.+?)`\./)
      if (crase) ts = [crase[1]]
    }
    const alvo = reg ? texto(reg.execucao) : ''
    const conferidos = ts.map((t) => ({ texto: t, localizacao: alvo ? localizar(t, alvo) : ('nao-encontrada' as Localizacao) }))
    const noIntegral = !!reg && ts.some((t) => t.includes(reg.trecho) || reg.trecho.includes(t))
    out.push({
      id: m[1],
      titulo: m[2].trim(),
      trechos: conferidos,
      corpo: s.corpo,
      registrado: reg ? { trecho: reg.trecho, trechoNoIntegral: noIntegral } : null,
      divergencia: !reg ? 'achado não registrado antes' : noIntegral ? null : `o trecho registrado ("${reg.trecho}") não aparece no texto integral, que cita: ${ts.map((t) => `"${t}"`).join(' + ') || '(nenhum trecho)'}`
    })
  }
  return out
}

/** Lê a avaliação integral do pacote R3, confere e grava avaliacoes/<rodada>.externa-integral.json. */
export function integrarAvaliacao(rodada: string, arquivoNoPacote: string): { arquivo: string; r: ResultadoIntegral } {
  const { texto, sha256 } = lerDoPacote(arquivoNoPacote)
  const ext = JSON.parse(fs.readFileSync(path.join(DIR_AVALIACOES, `${rodada}.externa.json`), 'utf8')) as { notas: NotaRegistrada[]; errosTecnicos?: { id?: string; trecho: string; execucao: string }[] }
  if (!texto.includes(rodada)) throw new Error(`O texto integral não cita a rodada ${rodada}.`)
  const r = lerAvaliacaoIntegral({ rodada, md: texto, fonte: { arquivo: `server/estudos/lab/r3/pacote/${arquivoNoPacote}`, sha256 }, notas: ext.notas })
  const registrados = (ext.errosTecnicos ?? []).filter((e) => e.id).map((e) => ({ id: e.id!, trecho: e.trecho, execucao: e.execucao }))
  if (registrados.length) {
    r.errosTecnicos = lerErrosTecnicos(texto, registrados, (ex) => textoOriginal(rodada, ex))
    for (const e of r.errosTecnicos) {
      if (e.divergencia) r.divergencias.push(`${e.id}: ${e.divergencia}`)
      for (const t of e.trechos) if (t.localizacao !== 'exata') r.divergencias.push(`${e.id}: trecho do texto integral ${t.localizacao === 'nao-encontrada' ? 'NÃO encontrado' : `só encontrado com normalização (${t.localizacao})`} na resposta original: "${t.texto}"`)
    }
    const faltam = registrados.filter((x) => !r.errosTecnicos!.some((e) => e.id === x.id))
    for (const f of faltam) r.divergencias.push(`${f.id}: registrado antes e ausente no texto integral`)
  }
  for (const n of r.conferenciaEvidencias.naoExatas) r.divergencias.push(`${n.amostra} ${n.onde}: evidência ${n.localizacao === 'nao-encontrada' ? 'NÃO encontrada' : `só encontrada com normalização (${n.localizacao})`} na resposta original: "${n.trecho}"`)
  return { arquivo: gravarIntegral(r), r }
}
