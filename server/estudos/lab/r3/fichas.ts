import fs from 'fs'
import path from 'path'
import { gravar, lerRegistros } from '../registro'
import { resolverPonteiro, unidadesEmOrdem, type Curriculo, type Unidade } from './contrato'
import { DIR_PACOTE_R3A_AVALIACAO, lerDoPacote } from './pacote'
import { ACHADOS_ARQUITETO, ancoras, CRITERIOS_ARQUITETO, PESOS_ARQUITETO, pontuarArquiteto, type FichaArquiteto } from './rubrica'

/**
 * Fichas externas do arquiteto (R3A): conferência programática contra o contrato local e contra os
 * currículos ORIGINAIS da rodada (só leitura). Nada é corrigido: divergências viram registro.
 *
 * Confere: formato e rubrica; amostra e cenário pela chave do cego; notas inteiras 0–10, pesos e
 * total (Σ nota × peso / 10); cada evidência (JSON Pointer válido; trecho literal igual ao valor
 * apontado ou substring dele; ausência apontando um valor de fato vazio); matriz de cobertura
 * (requisito = texto da âncora sem Markdown, prioridade/status no enum, IDs existentes, trechos de
 * ensino e avaliação encontrados nas unidades citadas); oito achados obrigatórios; decisão coerente
 * com a meta e as eliminatórias; julgamento humano independente = false.
 */
export const META_R3 = 85
const STATUS = ['suficiente', 'parcial', 'ausente', 'incerto', 'nao-aplicavel', 'não aplicável']
const PRIORIDADES = ['essencial', 'opcional', 'nao-aplicavel', 'não aplicável']
/** Grafias aceitas em avaliador.tipo; 'ia' veio nas fichas externas e não estava no modelo local. */
export const TIPOS_AVALIADOR = ['humano', 'externa assistida por IA', 'ia']

const semMarkdown = (s: string): string => s.replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').trim()
const folhas = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(folhas) : v && typeof v === 'object' ? Object.values(v).flatMap(folhas) : [])

export interface ConferenciaEvidenciaFicha {
  onde: string
  tipo: string
  caminho: string
  situacao: 'igual' | 'substring' | 'ausencia-confirmada' | 'ausencia-nao-vazia' | 'nao-encontrado' | 'ponteiro-invalido'
  detalhe: string
}

export interface ConferenciaFicha {
  amostra: string
  arquivo: string
  sha256: string
  execucao: string
  cenario: string
  total: { declarado: number | null; calculado: number | null; confere: boolean }
  notas: Record<string, number | null>
  evidencias: ConferenciaEvidenciaFicha[]
  matriz: { itens: number; requisitosIguaisAsAncoras: boolean; ausentesNaMatriz: string[]; extrasNaMatriz: string[]; idsInexistentes: string[]; trechosNaoEncontrados: { requisito: string; unidade: string; trecho: string }[]; porStatus: Record<string, number>; contagemDeclarada: string | null; contagemConfere: boolean | null }
  achadosObrigatorios: { presentes: string[]; faltando: string[] }
  decisao: { aprovada: boolean | null; coerenteComMeta: boolean; eliminatorias: string[] }
  contagensDoCurriculo: { aulas: number; workshops: number; diagnosticos: number; unidades: number }
  diferencasDeContrato: string[]
  problemas: string[]
}

function conferirEvidencia(c: Curriculo, onde: string, e: { tipo: string; caminho: string; texto: string }): ConferenciaEvidenciaFicha {
  const base = { onde, tipo: e.tipo, caminho: e.caminho }
  const r = resolverPonteiro(c, e.caminho)
  if (!r.ok) return { ...base, situacao: 'ponteiro-invalido', detalhe: r.erro }
  if (e.tipo === 'ausencia') {
    const vazio = r.valor === '' || (Array.isArray(r.valor) && !r.valor.length) || r.valor == null
    return vazio ? { ...base, situacao: 'ausencia-confirmada', detalhe: `o valor apontado é ${JSON.stringify(r.valor)}` } : { ...base, situacao: 'ausencia-nao-vazia', detalhe: 'o valor apontado não está vazio (a ausência pode ser semântica; ler a justificativa)' }
  }
  if (typeof r.valor === 'string') {
    if (r.valor === e.texto) return { ...base, situacao: 'igual', detalhe: 'igual ao valor apontado' }
    if (e.texto && r.valor.includes(e.texto)) return { ...base, situacao: 'substring', detalhe: 'substring do valor apontado' }
  } else if (e.texto && folhas(r.valor).some((x) => x.includes(e.texto))) return { ...base, situacao: 'substring', detalhe: 'substring de um texto sob o ponteiro' }
  return { ...base, situacao: 'nao-encontrado', detalhe: 'o trecho não está no valor apontado' }
}

/** Trechos "U03: a; b | U05: c" → pares unidade/trecho conferidos nas folhas de texto da unidade. */
function conferirTrechosDeUnidade(texto: string, porId: Map<string, Unidade>): { unidade: string; trecho: string }[] {
  const falhas: { unidade: string; trecho: string }[] = []
  for (const parte of texto.split(' | ')) {
    const m = parte.match(/^(U\d+):\s*([\s\S]*)$/)
    if (!m) {
      if (parte.trim()) falhas.push({ unidade: '(sem ID)', trecho: parte.trim() })
      continue
    }
    const u = porId.get(m[1])
    const textos = u ? folhas(u) : []
    for (const t of m[2].split('; ').map((x) => x.trim()).filter(Boolean)) if (!textos.some((x) => x.includes(t))) falhas.push({ unidade: m[1], trecho: t })
  }
  return falhas
}

export function conferirFichaArquiteto(f: FichaArquiteto & { avaliador: { tipo: string | null } }, curriculo: Curriculo, ctx: { arquivo: string; sha256: string; execucao: string; cenario: string }): ConferenciaFicha {
  const P: string[] = []
  const dif: string[] = []
  if (f.formato !== 'rickos-estudos-lab/r3-ficha-arquiteto/1') P.push(`formato ${f.formato}`)
  if (f.rubrica !== 'r3-arquiteto/1') P.push(`rubrica ${f.rubrica}`)
  if (f.cenario !== ctx.cenario) P.push(`cenário ${f.cenario} ≠ ${ctx.cenario} (chave do cego)`)
  if (!TIPOS_AVALIADOR.includes(f.avaliador?.tipo ?? '')) P.push(`avaliador.tipo fora do enum: ${f.avaliador?.tipo}`)
  if (f.avaliador?.tipo === 'ia') dif.push("avaliador.tipo = 'ia': grafia que o modelo local não listava (null | 'humano' | 'externa assistida por IA'); aceita como sinônimo de 'externa assistida por IA', sem alterar a ficha")
  if (f.julgamentoHumanoIndependente !== false) P.push('julgamentoHumanoIndependente deveria ser false')

  const notas: Record<string, number | null> = {}
  const evidencias: ConferenciaEvidenciaFicha[] = []
  for (const k of CRITERIOS_ARQUITETO) {
    const n = f.notas?.[k]
    if (!n) {
      P.push(`critério ${k} ausente`)
      continue
    }
    notas[k] = n.nota
    if (n.nota == null || !Number.isInteger(n.nota) || n.nota < 0 || n.nota > 10) P.push(`${k}: nota inválida ${n.nota}`)
    if (!n.justificativa?.trim()) P.push(`${k}: sem justificativa`)
    if (!n.evidencias?.length) P.push(`${k}: sem evidência`)
    ;(n.evidencias ?? []).forEach((e, i) => evidencias.push(conferirEvidencia(curriculo, `notas.${k}.evidencias.${i}`, e)))
  }
  const extras = Object.keys(f.notas ?? {}).filter((k) => !CRITERIOS_ARQUITETO.includes(k as never))
  if (extras.length) P.push(`critérios desconhecidos: ${extras.join(', ')}`)
  let calculado: number | null = null
  try {
    calculado = pontuarArquiteto(f)
  } catch (e) {
    P.push((e as Error).message)
  }
  const confere = calculado != null && f.total != null && Math.abs(calculado - f.total) < 1e-9
  if (!confere) P.push(`total declarado ${f.total} × calculado ${calculado} (pesos ${CRITERIOS_ARQUITETO.map((k) => PESOS_ARQUITETO[k]).join('/')})`)
  for (const e of evidencias) if (e.situacao === 'nao-encontrado' || e.situacao === 'ponteiro-invalido') P.push(`${e.onde}: ${e.situacao} em ${e.caminho}`)

  // Matriz de cobertura
  const ord = unidadesEmOrdem(curriculo)
  const porId = new Map(ord.map((x) => [x.u.id, x.u]))
  // Cenário cuja âncora é um parágrafo (escopo curto): a matriz tem uma linha com o parágrafo integral
  const an = ancoras(ctx.cenario)
  const anc = (an.itens.length ? an.itens : an.notas).map(semMarkdown)
  const reqs = (f.matrizCobertura ?? []).map((m) => semMarkdown(m.requisito))
  const ausentesNaMatriz = anc.filter((a) => !reqs.includes(a))
  const extrasNaMatriz = reqs.filter((r) => !anc.includes(r))
  const idsInexistentes: string[] = []
  const trechosNaoEncontrados: ConferenciaFicha['matriz']['trechosNaoEncontrados'] = []
  const porStatus: Record<string, number> = {}
  for (const m of f.matrizCobertura ?? []) {
    porStatus[m.status ?? 'null'] = (porStatus[m.status ?? 'null'] ?? 0) + 1
    if (!STATUS.includes(m.status ?? '')) P.push(`matriz: status inválido ${m.status}`)
    if (!PRIORIDADES.includes(m.prioridade ?? '')) P.push(`matriz: prioridade inválida ${m.prioridade}`)
    for (const id of m.ids ?? []) if (!porId.has(id)) idsInexistentes.push(id)
    for (const campo of ['evidenciaEnsino', 'evidenciaAvaliacao'] as const) for (const x of conferirTrechosDeUnidade(m[campo] ?? '', porId)) trechosNaoEncontrados.push({ requisito: m.requisito.slice(0, 60), ...x })
  }
  if (ausentesNaMatriz.length) P.push(`matriz: ${ausentesNaMatriz.length} âncora(s) sem linha`)
  if (extrasNaMatriz.length) P.push(`matriz: ${extrasNaMatriz.length} requisito(s) fora das âncoras (podem ser ajustes justificados do avaliador)`)
  if (idsInexistentes.length) P.push(`matriz: IDs inexistentes ${[...new Set(idsInexistentes)].join(', ')}`)
  if (trechosNaoEncontrados.length) P.push(`matriz: ${trechosNaoEncontrados.length} trecho(s) de ensino/avaliação não encontrados na unidade citada`)
  const cobTexto = f.achadosObrigatorios?.coberturaIndependente ?? ''
  const mc = cobTexto.match(/(\d+)\s+suficientes?,\s*(\d+)\s+parcia/)
  const contagemConfere = mc ? Number(mc[1]) === (porStatus.suficiente ?? 0) && Number(mc[2]) === (porStatus.parcial ?? 0) : null
  if (contagemConfere === false) P.push(`achado coberturaIndependente declara "${mc![0]}", a matriz tem ${porStatus.suficiente ?? 0} suficientes e ${porStatus.parcial ?? 0} parciais`)

  const presentes = Object.keys(ACHADOS_ARQUITETO).filter((k) => (f.achadosObrigatorios as Record<string, string>)?.[k]?.trim())
  const faltando = Object.keys(ACHADOS_ARQUITETO).filter((k) => !presentes.includes(k))
  if (faltando.length) P.push(`achados obrigatórios faltando: ${faltando.join(', ')}`)
  const elim = f.decisao?.eliminatorias ?? []
  const esperadoAprovada = f.total != null && f.total >= META_R3 && !elim.length
  const coerente = f.decisao?.aprovada === esperadoAprovada
  if (!coerente) P.push(`decisao.aprovada = ${f.decisao?.aprovada}, esperado ${esperadoAprovada} (meta ${META_R3}, eliminatórias ${elim.length})`)
  if (f.decisao?.aprovada) dif.push('decisao.aprovada = true significa "atinge a meta pedagógica preliminar"; não é aprovação humana nem prontidão para produção')
  if ((f.achadosTecnicos ?? []).some((a) => a.material)) P.push('há achado técnico material')

  const us = ord.map((x) => x.u)
  return {
    amostra: f.amostra,
    arquivo: ctx.arquivo,
    sha256: ctx.sha256,
    execucao: ctx.execucao,
    cenario: ctx.cenario,
    total: { declarado: f.total, calculado, confere },
    notas,
    evidencias,
    matriz: { itens: f.matrizCobertura?.length ?? 0, requisitosIguaisAsAncoras: !ausentesNaMatriz.length && !extrasNaMatriz.length, ausentesNaMatriz, extrasNaMatriz, idsInexistentes: [...new Set(idsInexistentes)], trechosNaoEncontrados, porStatus, contagemDeclarada: mc?.[0] ?? null, contagemConfere },
    achadosObrigatorios: { presentes, faltando },
    decisao: { aprovada: f.decisao?.aprovada ?? null, coerenteComMeta: coerente, eliminatorias: elim },
    contagensDoCurriculo: { aulas: us.filter((u) => u.tipo === 'aula').length, workshops: us.filter((u) => u.tipo === 'workshop').length, diagnosticos: us.filter((u) => u.tipo === 'diagnostico').length, unidades: us.length },
    diferencasDeContrato: dif,
    problemas: P
  }
}

/** Chave do cego da R3A (local, fora do git): letra → execução. */
export function lerChaveR3(rodada: string): Record<string, { execucao: string; variante: string; cenario: string }> {
  const regs = lerRegistros(rodada)
  if (!regs.length) throw new Error(`Rodada ${rodada} sem execuções.`)
  const arq = path.join(path.dirname(path.dirname(regs[0].pasta)), 'chave-cego-r3.json')
  return (JSON.parse(fs.readFileSync(arq, 'utf8')) as { amostras: Record<string, { execucao: string; variante: string; cenario: string }> }).amostras
}

export function curriculoDaExecucao(rodada: string, execucao: string): { texto: string; pasta: string } {
  const r = lerRegistros(rodada).find((x) => x.reg.id === execucao)
  if (!r) throw new Error(`Execução ${execucao} não encontrada em ${rodada}.`)
  return { texto: fs.readFileSync(path.join(r.pasta, 'curriculo.json'), 'utf8'), pasta: r.pasta }
}

/**
 * Importa as fichas externas (do espelho do pacote) para avaliacoes/r3/<rodada>/ (bytes preservados,
 * pelo gravar()) e grava a conferência em avaliacoes/<rodada>.fichas-conferencia.json.
 */
export function importarFichasR3A(rodada: string, dirAvaliacoes = path.join(__dirname, '..', 'avaliacoes')): { conferencias: ConferenciaFicha[]; arquivo: string } {
  const chave = lerChaveR3(rodada)
  const conferencias: ConferenciaFicha[] = []
  for (const letra of Object.keys(chave).sort()) {
    const arq = `fichas/ficha-${letra}.json`
    const { texto, sha256 } = lerDoPacote(arq, DIR_PACOTE_R3A_AVALIACAO)
    const f = JSON.parse(texto) as FichaArquiteto & { avaliador: { tipo: string | null } }
    if (f.amostra !== letra) throw new Error(`${arq}: amostra ${f.amostra} ≠ ${letra}`)
    const k = chave[letra]
    const c = JSON.parse(curriculoDaExecucao(rodada, k.execucao).texto) as Curriculo
    conferencias.push(conferirFichaArquiteto(f, c, { arquivo: `server/estudos/lab/r3/pacote-r3a-avaliacao/${arq}`, sha256, execucao: k.execucao, cenario: k.cenario }))
    gravar(path.join(dirAvaliacoes, 'r3', rodada), `ficha-${letra}.json`, texto)
    if (fs.readFileSync(path.join(dirAvaliacoes, 'r3', rodada, `ficha-${letra}.json`), 'utf8') !== texto) throw new Error(`ficha-${letra}: a redação alterou a ficha`)
  }
  const nome = `${rodada}.fichas-conferencia.json`
  gravar(dirAvaliacoes, nome, { formato: 'rickos-estudos-lab/r3-fichas-conferencia/1', rodada, geradoEm: new Date().toISOString(), nota: 'Conferência programática das fichas externas contra o contrato local e os currículos originais. Nada foi corrigido nas fichas.', conferencias })
  return { conferencias, arquivo: path.join(dirAvaliacoes, nome) }
}

/** Itens (linhas "- …") ou parágrafos de uma seção `## Título` de um Markdown, literalmente. */
export function itensDaSecao(md: string, titulo: string): string[] {
  const i = md.split('\n').findIndex((l) => l.trim() === `## ${titulo}`)
  if (i < 0) return []
  const resto = md.split('\n').slice(i + 1)
  const fim = resto.findIndex((l) => /^## /.test(l))
  return (fim < 0 ? resto : resto.slice(0, fim)).filter((l) => l.trim()).map((l) => l.replace(/^- /, '').trim())
}

/**
 * Resumo versionado da avaliação externa da R3A (avaliacoes/<rodada>.externa.json): notas e
 * decisões tiradas das fichas e do texto integral (as decisões são citadas literalmente da seção
 * "Decisões"), a conferência e as divergências. Avaliação externa assistida por IA, sem aprovação
 * humana independente.
 */
export function registrarAvaliacaoR3A(rodada: string, conferencias: ConferenciaFicha[], extras: { divergencias: string[]; errata: string[] }, dirAvaliacoes = path.join(__dirname, '..', 'avaliacoes')): string {
  const { texto: md, sha256 } = lerDoPacote('avaliacao-r3a.md', DIR_PACOTE_R3A_AVALIACAO)
  const fichas = Object.fromEntries(conferencias.map((c) => [c.amostra, JSON.parse(lerDoPacote(`fichas/ficha-${c.amostra}.json`, DIR_PACOTE_R3A_AVALIACAO).texto) as FichaArquiteto]))
  const nome = `${rodada}.externa.json`
  gravar(dirAvaliacoes, nome, {
    formato: 'rickos-estudos-lab/avaliacao-externa-r3/1',
    rodada,
    avaliador: 'ChatGPT (avaliação externa assistida por IA, recebida em 2026-11-28)',
    tipoAvaliacao: 'externa assistida por IA',
    aprovacaoHumanaIndependente: false,
    cegamento: 'parcial: amostras por letra, acompanhadas do pacote identificado',
    rubrica: 'r3-arquiteto/1',
    meta: META_R3,
    regra: 'Erro técnico material, contradição com restrição essencial, dependência inviável ou lacuna essencial que inviabiliza o objetivo reprovam a proposta independentemente da média. Atingir a meta não é aprovação humana nem prontidão para produção.',
    fonte: { avaliacaoIntegral: { arquivo: 'server/estudos/lab/r3/pacote-r3a-avaliacao/avaliacao-r3a.md', sha256 }, fichas: conferencias.map((c) => ({ amostra: c.amostra, arquivo: c.arquivo, sha256: c.sha256, copia: `server/estudos/lab/avaliacoes/r3/${rodada}/ficha-${c.amostra}.json` })) },
    notas: conferencias.map((c) => ({
      amostra: c.amostra,
      execucao: c.execucao,
      cenario: c.cenario,
      total: c.total.declarado,
      criterios: c.notas,
      cobertura: c.matriz.porStatus,
      situacao: fichas[c.amostra].decisao.aprovada ? `atinge a meta pedagógica preliminar (${META_R3}); não é aprovação humana nem prontidão para produção` : `abaixo da meta pedagógica preliminar (${META_R3})`,
      motivo: fichas[c.amostra].decisao.motivo,
      eliminatorias: fichas[c.amostra].decisao.eliminatorias,
      achadosTecnicos: fichas[c.amostra].achadosTecnicos
    })),
    semErroMaterial: { amostras: conferencias.filter((c) => !fichas[c.amostra].achadosTecnicos.some((a) => a.material)).map((c) => c.amostra), nota: 'Nenhum erro técnico material confirmado. Lacunas pedagógicas e de integração (handoff) não são automaticamente erros factuais.' },
    conferencia: {
      arquivo: `server/estudos/lab/avaliacoes/${rodada}.fichas-conferencia.json`,
      resumo: conferencias.map((c) => `${c.amostra}: total ${c.total.confere ? 'confere' : 'DIVERGE'}; ${c.evidencias.length} evidências (${c.evidencias.filter((e) => e.situacao === 'igual' || e.situacao === 'substring' || e.situacao === 'ausencia-confirmada').length} conferidas); matriz ${c.matriz.itens} itens, requisitos ${c.matriz.requisitosIguaisAsAncoras ? '= âncoras' : '≠ âncoras'}, ${c.matriz.idsInexistentes.length} ID(s) inexistente(s), ${c.matriz.trechosNaoEncontrados.length} trecho(s) não encontrado(s); ${c.problemas.length} problema(s)`),
      diferencasDeContrato: [...new Set(conferencias.flatMap((c) => c.diferencasDeContrato))]
    },
    achadoTransversal: 'Unidades classificadas como workshop introduzem conhecimentos essenciais ainda não ensinados; o handoff atual (Lesson Author V1) só gera unidades do tipo aula. Registrado como problema de taxonomia e granularidade a investigar (hipótese V1.1), sem correção automática dos currículos originais.',
    divergencias: extras.divergencias,
    errataDoLaboratorio: extras.errata,
    decisoes: itensDaSecao(md, 'Decisões'),
    verificacaoDocumental: itensDaSecao(md, 'Verificação documental pontual')
  })
  return path.join(dirAvaliacoes, nome)
}
