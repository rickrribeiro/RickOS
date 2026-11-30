/**
 * Importação de coleção por CSV (puro: sem banco, sem IA). Lê o arquivo, interpreta cada linha no
 * domínio do Entretenimento e monta a PRÉVIA (prontas, para revisar, duplicadas, já existentes,
 * com erro). Nada aqui grava: a gravação é server/entretenimento/importacao.ts, após confirmação.
 * Formato e regras em docs/entretenimento.md ("Importação").
 */
import { STATUS_PESSOAL, TIPOS_OBRA, normalizarTitulo, type Franquia, type ObraInput, type ObraResumo, type Progresso, type StatusPessoal, type TipoObra, type UnidadeLivro } from './entretenimento'

// ── CSV ──────────────────────────────────────────────────────────────────────

/** Lê CSV/TSV (aspas no padrão RFC 4180; separador detectado no cabeçalho: tab, ";" ou ","). */
export function lerCsv(texto: string): string[][] {
  const t = texto.replace(/^﻿/, '').replace(/\r\n?/g, '\n')
  const primeira = t.split('\n', 1)[0] ?? ''
  const sep = primeira.includes('\t') ? '\t' : (primeira.split(';').length > primeira.split(',').length ? ';' : ',')
  const linhas: string[][] = []
  let linha: string[] = []
  let campo = ''
  let aspas = false
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]
    if (aspas) {
      if (ch === '"' && t[i + 1] === '"') (campo += '"'), i++
      else if (ch === '"') aspas = false
      else campo += ch
    } else if (ch === '"' && campo === '') aspas = true
    else if (ch === sep) linha.push(campo), (campo = '')
    else if (ch === '\n') linha.push(campo), linhas.push(linha), (linha = []), (campo = '')
    else campo += ch
  }
  if (campo !== '' || linha.length) linha.push(campo), linhas.push(linha)
  return linhas.filter((l) => l.some((c) => c.trim() !== ''))
}

const COLUNAS: Record<string, string[]> = {
  linha: ['linha'],
  titulo: ['titulo', 'título', 'nome', 'title'],
  tipo: ['tipo', 'type'],
  status: ['status', 'situacao', 'situação'],
  franquia: ['franquia', 'franchise'],
  temporada: ['temporada', 'season'],
  episodio: ['episodio', 'episódio', 'episode'],
  episodio_absoluto: ['episodio_absoluto', 'episódio_absoluto'],
  temporada_concluida: ['temporada_concluida', 'temporada_concluída'],
  capitulo: ['capitulo', 'capítulo', 'chapter'],
  pagina: ['pagina', 'página'],
  total_paginas: ['total_paginas', 'total_páginas'],
  percentual: ['percentual', '%'],
  unidade: ['unidade'],
  link: ['link', 'url'],
  titulos_alternativos: ['titulos_alternativos', 'títulos_alternativos'],
  ano: ['ano', 'year'],
  autor: ['autor', 'author'],
  nota: ['nota', 'avaliacao', 'avaliação'],
  favorito: ['favorito'],
  prioridade: ['prioridade'],
  interesse_continuacao: ['interesse_continuacao', 'continuacao', 'continuação'],
  monitorar: ['monitorar'],
  notas: ['notas', 'anotacoes', 'anotações'],
  revisar: ['revisar'],
  origem: ['origem']
}

const TIPOS: Record<string, TipoObra> = { anime: 'anime', serie: 'serie', série: 'serie', series: 'serie', filme: 'filme', movie: 'filme', manga: 'manga', mangá: 'manga', manhwa: 'manga', livro: 'livro', book: 'livro' }
const STATUS: Record<string, StatusPessoal> = {
  quero: 'quero', 'a ver': 'quero', 'quero assistir': 'quero', 'quero ler': 'quero', fila: 'quero',
  andamento: 'andamento', 'em andamento': 'andamento', vendo: 'andamento', lendo: 'andamento',
  pausado: 'pausado', concluido: 'concluido', concluído: 'concluido', terminei: 'concluido', abandonado: 'abandonado'
}
const sim = (v: string): boolean | null => (/^(sim|s|yes|y|true|1|x)$/i.test(v.trim()) ? true : /^(nao|não|n|no|false|0)$/i.test(v.trim()) ? false : null)
const inteiro = (v: string): number | null => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : null)

// ── Interpretação ────────────────────────────────────────────────────────────

export interface LinhaImportada {
  /** Índice da linha de dados (1 = primeira depois do cabeçalho). */
  n: number
  /** Linha da planilha de origem (coluna "linha"), quando houver. */
  origemLinha: string | null
  origem: string | null
  input: ObraInput | null
  franquia: string | null
  revisar: string | null
  erros: string[]
}

/** Edição feita na prévia (só os campos que a tela deixa corrigir). */
export interface EdicaoLinha {
  titulo?: string
  tipo?: TipoObra
  status?: StatusPessoal
  franquia?: string | null
}

export function interpretar(texto: string, edicoes: Record<number, EdicaoLinha> = {}): { colunas: string[]; linhas: LinhaImportada[]; semTitulo: boolean } {
  const [cab = [], ...dados] = lerCsv(texto)
  const idx: Record<string, number> = {}
  cab.forEach((h, i) => {
    const k = h.trim().toLowerCase()
    for (const [campo, nomes] of Object.entries(COLUNAS)) if (nomes.includes(k) && idx[campo] == null) idx[campo] = i
  })
  const linhas = dados.map((row, i): LinhaImportada => {
    const n = i + 1
    const v = (campo: string): string => (idx[campo] != null ? (row[idx[campo]] ?? '').trim() : '')
    const ed = edicoes[n] ?? {}
    const erros: string[] = []
    const titulo = (ed.titulo ?? v('titulo')).trim()
    const tipo = ed.tipo ?? TIPOS[v('tipo').toLowerCase()] ?? null
    const status = ed.status ?? STATUS[v('status').toLowerCase()] ?? (v('status') ? null : 'quero')
    if (!titulo) erros.push('sem_titulo')
    if (!tipo) erros.push('tipo')
    if (!status) erros.push('status')
    const franquia = ed.franquia !== undefined ? ed.franquia?.trim() || null : v('franquia') || null
    if (erros.length || !tipo || !status) return { n, origemLinha: v('linha') || null, origem: v('origem') || null, input: null, franquia, revisar: v('revisar') || null, erros }
    // progresso só com o que a linha informa (nada inventado); "quero" não tem progresso
    const p: Partial<Progresso> = {}
    if (inteiro(v('temporada')) != null) p.temporada = inteiro(v('temporada'))
    if (inteiro(v('episodio')) != null) p.episodio = inteiro(v('episodio'))
    if (inteiro(v('episodio_absoluto')) != null) p.episodioAbsoluto = inteiro(v('episodio_absoluto'))
    if (sim(v('temporada_concluida'))) p.temporadaConcluida = true
    if (v('capitulo')) p.capitulo = v('capitulo') // rótulo preservado ("12.5", "Extra 3")
    if (inteiro(v('pagina')) != null) p.pagina = inteiro(v('pagina'))
    if (inteiro(v('total_paginas')) != null) p.totalPaginas = inteiro(v('total_paginas'))
    if (v('percentual') && Number.isFinite(Number(v('percentual').replace(',', '.')))) p.percentual = Number(v('percentual').replace(',', '.'))
    if (['pagina', 'capitulo', 'percentual'].includes(v('unidade'))) p.unidade = v('unidade') as UnidadeLivro
    const input: ObraInput = {
      tipo,
      titulo,
      status,
      titulosAlternativos: v('titulos_alternativos').split(';').map((s) => s.trim()).filter((s) => s && normalizarTitulo(s) !== normalizarTitulo(titulo)),
      ano: inteiro(v('ano')),
      autor: v('autor') || null,
      nota: inteiro(v('nota')),
      favorito: sim(v('favorito')) ?? false,
      prioridade: inteiro(v('prioridade')) ?? 0,
      interesseContinuacao: sim(v('interesse_continuacao')) ?? false,
      monitorar: sim(v('monitorar')) ?? true,
      linkContinuar: v('link') || null,
      notas: v('notas') || null,
      progresso: status !== 'quero' && Object.keys(p).length ? p : undefined
    }
    return { n, origemLinha: v('linha') || null, origem: v('origem') || null, input, franquia, revisar: v('revisar') || null, erros }
  })
  return { colunas: cab, linhas, semTitulo: idx.titulo == null }
}

// ── Prévia ───────────────────────────────────────────────────────────────────

/** pronta | revisar (a planilha pede revisão) | existente (já está no rickOS) | repetida (duas vezes no arquivo) | erro. */
export type EstadoLinha = 'pronta' | 'revisar' | 'existente' | 'repetida' | 'erro'
/** importar = criar; ignorar; atualizar = completar só campos vazios da obra existente (nunca sobrescreve). */
export type AcaoLinha = 'importar' | 'ignorar' | 'atualizar'

export interface LinhaPrevia extends LinhaImportada {
  estado: EstadoLinha
  acao: AcaoLinha
  /** Obra já existente com o mesmo título (ou título alternativo) e tipo. */
  existente: { id: number; titulo: string } | null
  /** Primeira linha do arquivo com a mesma obra (quando repetida). */
  repeteLinha: number | null
}

export interface PreviaImportacao {
  linhas: LinhaPrevia[]
  /** Franquias citadas que ainda não existem (serão criadas). */
  franquiasNovas: string[]
  /** Franquias citadas que já existem (as obras entram nelas). */
  franquiasExistentes: string[]
  porTipo: Record<string, number>
  porStatus: Record<string, number>
  semTitulo: boolean
}

/** Chave de identidade: título normalizado + tipo (anime e mangá do mesmo nome são obras diferentes). */
export const chaveObra = (titulo: string, tipo: TipoObra): string => `${normalizarTitulo(titulo)}|${tipo}`

export function montarPrevia(texto: string, existentes: Pick<ObraResumo, 'id' | 'titulo' | 'titulosAlternativos' | 'tipo'>[], franquias: Pick<Franquia, 'titulo'>[], edicoes: Record<number, EdicaoLinha> = {}, acoes: Record<number, AcaoLinha> = {}): PreviaImportacao {
  const { linhas, semTitulo } = interpretar(texto, edicoes)
  const porChave = new Map<string, { id: number; titulo: string }>()
  for (const o of existentes) for (const t of [o.titulo, ...o.titulosAlternativos]) if (!porChave.has(chaveObra(t, o.tipo))) porChave.set(chaveObra(t, o.tipo), { id: o.id, titulo: o.titulo })
  const vistas = new Map<string, number>()
  const nomesFranquia = new Set(franquias.map((f) => normalizarTitulo(f.titulo)))
  const novas = new Map<string, string>()
  const existentesF = new Set<string>()
  const porTipo: Record<string, number> = {}
  const porStatus: Record<string, number> = {}
  const previa = linhas.map((l): LinhaPrevia => {
    let estado: EstadoLinha = 'pronta'
    let existente: LinhaPrevia['existente'] = null
    let repeteLinha: number | null = null
    if (!l.input) estado = 'erro'
    else {
      const chaves = [l.input.titulo, ...(l.input.titulosAlternativos ?? [])].map((t) => chaveObra(t, l.input!.tipo))
      existente = chaves.map((k) => porChave.get(k)).find(Boolean) ?? null
      const ja = chaves.map((k) => vistas.get(k)).find((x) => x != null)
      if (existente) estado = 'existente'
      else if (ja != null) (estado = 'repetida'), (repeteLinha = ja)
      else if (l.revisar) estado = 'revisar'
      for (const k of chaves) if (!vistas.has(k)) vistas.set(k, l.n)
    }
    const padrao: AcaoLinha = estado === 'pronta' || estado === 'revisar' ? 'importar' : 'ignorar'
    let acao = acoes[l.n] ?? padrao
    if (estado === 'erro') acao = 'ignorar'
    if (acao === 'atualizar' && !existente) acao = padrao
    if (acao !== 'ignorar' && l.input) {
      porTipo[l.input.tipo] = (porTipo[l.input.tipo] ?? 0) + 1
      porStatus[l.input.status ?? 'quero'] = (porStatus[l.input.status ?? 'quero'] ?? 0) + 1
      if (l.franquia && l.input.tipo !== 'livro') {
        const k = normalizarTitulo(l.franquia)
        if (nomesFranquia.has(k)) existentesF.add(l.franquia)
        else if (!novas.has(k)) novas.set(k, l.franquia)
      }
    }
    return { ...l, estado, acao, existente, repeteLinha }
  })
  return { linhas: previa, franquiasNovas: [...novas.values()], franquiasExistentes: [...existentesF], porTipo, porStatus, semTitulo }
}

export const TIPOS_IMPORTACAO = TIPOS_OBRA
export const STATUS_IMPORTACAO = STATUS_PESSOAL
