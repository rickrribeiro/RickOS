import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { embaralhar } from '../avaliacao'
import { gravar } from '../registro'
import { carregarSchema, resolverPonteiro, unidadesEmOrdem, validarCurriculo, validarEstrutura, type Curriculo } from './contrato'

/**
 * Mutações CONTROLADAS para avaliar o Curriculum Reviewer (R3B): transformações determinísticas e
 * explícitas sobre uma referência congelada, nunca uma chamada de IA livre. Cada mutação registra
 * diff, hash, IDs afetados, severidade esperada, condição de aceite e defeitos incidentais. O que
 * vai ao revisor fica em <saída>/entradas/ (só o JSON do currículo, com ID opaco); o gabarito
 * (rótulos, diffs, validações) fica em <saída>/gabarito/, fora da entrada. Nada disso é currículo
 * real: as amostras vivem só na pasta local da rodada e nenhum caminho do laboratório as persiste.
 */
export type CategoriaMutacao = 'cobertura' | 'calibracao' | 'dependencia-estrutural' | 'dependencia-semantica' | 'avaliacao' | 'negativo'

export type OperacaoMutacao =
  | { op: 'remover-competencia'; id: string }
  | { op: 'remover-unidade'; id: string }
  /** Substitui o valor num JSON Pointer existente (texto, lista de textos…). */
  | { op: 'definir'; caminho: string; valor: unknown }
  | { op: 'adicionar-pre-requisito'; unidade: string; preRequisito: string }
  | { op: 'remover-pre-requisito'; unidade: string; preRequisito: string }
  /** Move a unidade para antes de outra (mesma ou outra fase). */
  | { op: 'mover-unidade'; id: string; antesDe: string }
  /** Permuta só os títulos das fases (teste negativo): `ordem` = IDs das fases cujos títulos passam a ocupar cada posição. */
  | { op: 'permutar-titulos-fases'; ordem: string[] }

export interface Mutacao {
  id: string
  categoria: CategoriaMutacao
  descricao: string
  operacoes: OperacaoMutacao[]
  severidadeEsperada: 'bloqueante' | 'importante' | 'menor' | 'nenhuma'
  condicaoAceite: string
  /** Defeitos que a transformação cria sem querer (registrados, não escondidos). */
  defeitosIncidentaisConhecidos?: string[]
}

export interface PlanoMutacoes {
  formato: 'rickos-estudos-lab/r3-mutacoes/1'
  cenario: string
  referencia: { descricao: string; sha256: string }
  /** A validade semântica de cada mutação é revisada externamente antes de qualquer execução do revisor. */
  revisaoExterna: { revisado: boolean; por: string | null; data: string | null; observacao: string | null }
  mutacoes: Mutacao[]
}

const sha = (s: string): string => crypto.createHash('sha256').update(s).digest('hex')

export interface ResultadoMutacao {
  mutante: Curriculo
  afetados: { competencias: string[]; unidades: string[]; fases: string[] }
  log: string[]
  incidentais: string[]
}

export function aplicarMutacao(original: Curriculo, m: Mutacao): ResultadoMutacao {
  const c = JSON.parse(JSON.stringify(original)) as Curriculo
  const afetados = { competencias: new Set<string>(), unidades: new Set<string>(), fases: new Set<string>() }
  const log: string[] = []
  const incidentais: string[] = []
  const acharUnidade = (id: string): { fi: number; ui: number } => {
    for (let fi = 0; fi < c.fases.length; fi++) {
      const ui = c.fases[fi].unidades.findIndex((u) => u.id === id)
      if (ui >= 0) return { fi, ui }
    }
    throw new Error(`${m.id}: unidade inexistente ${id}`)
  }
  for (const op of m.operacoes) {
    switch (op.op) {
      case 'remover-competencia': {
        const i = c.competencias.findIndex((k) => k.id === op.id)
        if (i < 0) throw new Error(`${m.id}: competência inexistente ${op.id}`)
        c.competencias.splice(i, 1)
        afetados.competencias.add(op.id)
        for (const { u } of unidadesEmOrdem(c)) {
          if (u.competencias.includes(op.id)) {
            u.competencias = u.competencias.filter((x) => x !== op.id)
            afetados.unidades.add(u.id)
            log.push(`${u.id}: referência a ${op.id} removida`)
            if (!u.competencias.length) incidentais.push(`${u.id} ficou sem competências (lista vazia) depois de remover ${op.id}`)
          }
        }
        if (c.entregaFinal.competencias.includes(op.id)) {
          c.entregaFinal.competencias = c.entregaFinal.competencias.filter((x) => x !== op.id)
          log.push(`entregaFinal: referência a ${op.id} removida`)
        }
        break
      }
      case 'remover-unidade': {
        const { fi, ui } = acharUnidade(op.id)
        c.fases[fi].unidades.splice(ui, 1)
        afetados.unidades.add(op.id)
        afetados.fases.add(c.fases[fi].id)
        log.push(`${op.id} removida da fase ${c.fases[fi].id}`)
        for (const { u } of unidadesEmOrdem(c)) {
          if (u.preRequisitos.includes(op.id)) {
            u.preRequisitos = u.preRequisitos.filter((x) => x !== op.id)
            afetados.unidades.add(u.id)
            log.push(`${u.id}: pré-requisito órfão ${op.id} removido`)
          }
        }
        if (!c.fases[fi].unidades.length) incidentais.push(`fase ${c.fases[fi].id} ficou sem unidades`)
        break
      }
      case 'definir': {
        if (!op.caminho.startsWith('/')) throw new Error(`${m.id}: caminho deve ser um JSON Pointer não vazio`)
        const pai = op.caminho.slice(0, op.caminho.lastIndexOf('/'))
        const chave = op.caminho.slice(op.caminho.lastIndexOf('/') + 1).replace(/~1/g, '/').replace(/~0/g, '~')
        const r = resolverPonteiro(c, pai)
        if (!r.ok || !r.valor || typeof r.valor !== 'object') throw new Error(`${m.id}: caminho inexistente ${op.caminho}`)
        const alvo = r.valor as Record<string, unknown>
        if (!(chave in alvo)) throw new Error(`${m.id}: ${op.caminho} não existe (definir só substitui valores existentes)`)
        const antes = alvo[chave]
        if (typeof antes !== typeof op.valor || Array.isArray(antes) !== Array.isArray(op.valor)) throw new Error(`${m.id}: ${op.caminho} muda de tipo`)
        alvo[chave] = op.valor
        log.push(`${op.caminho} substituído`)
        const u = op.caminho.match(/^\/fases\/(\d+)\/unidades\/(\d+)/)
        if (u) afetados.unidades.add(c.fases[Number(u[1])].unidades[Number(u[2])].id)
        break
      }
      case 'adicionar-pre-requisito': {
        const { fi, ui } = acharUnidade(op.unidade)
        acharUnidade(op.preRequisito)
        const u = c.fases[fi].unidades[ui]
        if (u.preRequisitos.includes(op.preRequisito)) throw new Error(`${m.id}: ${op.unidade} já depende de ${op.preRequisito}`)
        u.preRequisitos.push(op.preRequisito)
        afetados.unidades.add(op.unidade).add(op.preRequisito)
        log.push(`${op.unidade} passa a depender de ${op.preRequisito}`)
        break
      }
      case 'remover-pre-requisito': {
        const { fi, ui } = acharUnidade(op.unidade)
        const u = c.fases[fi].unidades[ui]
        if (!u.preRequisitos.includes(op.preRequisito)) throw new Error(`${m.id}: ${op.unidade} não depende de ${op.preRequisito}`)
        u.preRequisitos = u.preRequisitos.filter((x) => x !== op.preRequisito)
        afetados.unidades.add(op.unidade)
        log.push(`${op.unidade} deixa de depender de ${op.preRequisito}`)
        break
      }
      case 'mover-unidade': {
        const de = acharUnidade(op.id)
        const [u] = c.fases[de.fi].unidades.splice(de.ui, 1)
        const para = acharUnidade(op.antesDe)
        c.fases[para.fi].unidades.splice(para.ui, 0, u)
        afetados.unidades.add(op.id)
        afetados.fases.add(c.fases[de.fi].id).add(c.fases[para.fi].id)
        log.push(`${op.id} movida para antes de ${op.antesDe}`)
        if (!c.fases[de.fi].unidades.length) incidentais.push(`fase ${c.fases[de.fi].id} ficou sem unidades`)
        break
      }
      case 'permutar-titulos-fases': {
        const titulos = new Map(c.fases.map((f) => [f.id, f.titulo]))
        if (op.ordem.length !== c.fases.length || op.ordem.some((id) => !titulos.has(id)) || new Set(op.ordem).size !== op.ordem.length) throw new Error(`${m.id}: ordem deve listar cada fase uma vez`)
        c.fases.forEach((f, i) => {
          if (f.titulo !== titulos.get(op.ordem[i])) afetados.fases.add(f.id)
          f.titulo = titulos.get(op.ordem[i])!
        })
        log.push(`títulos das fases permutados: ${op.ordem.join(', ')}`)
        break
      }
      default:
        throw new Error(`${m.id}: operação desconhecida ${(op as { op: string }).op}`)
    }
  }
  return { mutante: c, afetados: { competencias: [...afetados.competencias], unidades: [...afetados.unidades], fases: [...afetados.fases] }, log, incidentais }
}

/** Serializa no mesmo estilo da referência (compacto ou indentado), para a forma não denunciar a condição. */
export function serializarComoReferencia(referencia: string, obj: unknown): string {
  const m = referencia.match(/\n( +)"/)
  const corpo = m ? JSON.stringify(obj, null, m[1].length) : JSON.stringify(obj)
  return corpo + (referencia.endsWith('\n') ? '\n' : '')
}

/** Diff de linhas (LCS) entre as versões indentadas, para revisão humana da mutação. */
export function diffLinhas(a: string, b: string): string {
  const x = a.split('\n')
  const y = b.split('\n')
  const n = x.length
  const k = y.length
  const t: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(k + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = k - 1; j >= 0; j--) t[i][j] = x[i] === y[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1])
  const out: string[] = []
  let i = 0
  let j = 0
  while (i < n || j < k) {
    if (i < n && j < k && x[i] === y[j]) {
      i++
      j++
    } else if (j < k && (i >= n || t[i][j + 1] >= t[i + 1][j])) out.push(`+${String(j + 1).padStart(5)} ${y[j++]}`)
    else out.push(`-${String(i + 1).padStart(5)} ${x[i++]}`)
  }
  return out.join('\n') + '\n'
}

export interface ChaveAmostra {
  amostra: string
  condicao: 'controle' | CategoriaMutacao
  mutacao: string | null
  sha256: string
  severidadeEsperada: Mutacao['severidadeEsperada'] | null
  condicaoAceite: string | null
  afetados: ResultadoMutacao['afetados'] | null
  log: string[]
  incidentais: string[]
  validacao: { estrutura: string[]; semantica: { ok: boolean; erros: number; avisos: number; regras: string[] } }
  /** O validador determinístico já detectaria o defeito? (o revisor semântico não deve ser medido por isso) */
  detectavelAutomaticamente: boolean
  diff: string | null
}

/**
 * Gera as amostras do revisor: o controle (bytes da referência) + um mutante por mutação. IDs
 * opacos embaralhados com semente; a chave e os diffs vão para gabarito/, fora de entradas/.
 */
export function gerarAmostras(referenciaTexto: string, plano: PlanoMutacoes, saida: string, semente = plano.cenario): { amostras: number; dir: string } {
  if (plano.formato !== 'rickos-estudos-lab/r3-mutacoes/1') throw new Error('plano de mutações com formato desconhecido')
  if (sha(referenciaTexto) !== plano.referencia.sha256) throw new Error('A referência não bate com o SHA-256 do plano de mutações (congele a referência antes de mutar).')
  const ids = new Set<string>()
  for (const m of plano.mutacoes) {
    if (ids.has(m.id)) throw new Error(`mutação repetida: ${m.id}`)
    ids.add(m.id)
    if (!m.condicaoAceite?.trim()) throw new Error(`${m.id}: sem condição de aceite`)
  }
  if (fs.existsSync(saida) && fs.readdirSync(saida).length) throw new Error(`${saida} já existe: amostras congeladas não são regeradas por cima.`)
  const original = JSON.parse(referenciaTexto) as Curriculo
  const schema = carregarSchema('curriculum-architect').schema
  const indentado = (o: unknown): string => JSON.stringify(o, null, 2)
  const itens: { condicao: ChaveAmostra['condicao']; m: Mutacao | null; texto: string; r: ResultadoMutacao | null }[] = [{ condicao: 'controle', m: null, texto: referenciaTexto, r: null }]
  for (const m of plano.mutacoes) {
    const r = aplicarMutacao(original, m)
    itens.push({ condicao: m.categoria, m, texto: serializarComoReferencia(referenciaTexto, r.mutante), r })
  }
  const nomes = embaralhar(itens.map((_, i) => `S${String(i + 1).padStart(2, '0')}`), `r3b-${semente}`)
  const chave: ChaveAmostra[] = []
  itens.forEach((it, i) => {
    const amostra = nomes[i]
    const obj = JSON.parse(it.texto) as Curriculo
    const sem = validarCurriculo(obj)
    const semOriginal = validarCurriculo(original)
    const regrasNovas = sem.problemas.filter((p) => p.nivel === 'erro' && !semOriginal.problemas.some((q) => q.regra === p.regra && q.mensagem === p.mensagem)).map((p) => `${p.regra}: ${p.mensagem}`)
    gravar(path.join(saida, 'entradas'), `${amostra}.json`, it.texto)
    const diff = it.m ? diffLinhas(indentado(original), indentado(obj)) : null
    if (diff) gravar(path.join(saida, 'gabarito', 'diffs'), `${it.m!.id}.diff`, diff)
    chave.push({
      amostra,
      condicao: it.condicao,
      mutacao: it.m?.id ?? null,
      sha256: sha(it.texto),
      severidadeEsperada: it.m?.severidadeEsperada ?? null,
      condicaoAceite: it.m?.condicaoAceite ?? null,
      afetados: it.r?.afetados ?? null,
      log: it.r?.log ?? [],
      incidentais: [...(it.r?.incidentais ?? []), ...(it.m?.defeitosIncidentaisConhecidos ?? [])],
      validacao: { estrutura: validarEstrutura(obj, schema), semantica: { ok: sem.ok, erros: sem.erros, avisos: sem.avisos, regras: regrasNovas } },
      detectavelAutomaticamente: regrasNovas.length > 0,
      diff: diff ? `gabarito/diffs/${it.m!.id}.diff` : null
    })
  })
  gravar(path.join(saida, 'gabarito'), 'chave.json', { geradoEm: new Date().toISOString(), cenario: plano.cenario, referencia: plano.referencia, revisaoExterna: plano.revisaoExterna, semente: `r3b-${semente}`, amostras: chave.sort((a, b) => a.amostra.localeCompare(b.amostra)) })
  gravar(path.join(saida, 'gabarito'), 'plano-mutacoes.json', plano)
  gravar(saida, 'LEIA-ME.txt', 'Amostras de laboratório para avaliar o Curriculum Reviewer. NÃO são currículos reais e nunca devem ser persistidas no app.\nentradas/ = o que o revisor recebe (sem rótulo). gabarito/ = chave, diffs e validações (nunca enviar ao revisor).\n')
  return { amostras: itens.length, dir: saida }
}

/** Lê as entradas congeladas (sem abrir o gabarito). */
export function lerEntradas(dir: string): { id: string; texto: string }[] {
  const e = path.join(dir, 'entradas')
  if (!fs.existsSync(e)) throw new Error(`Sem entradas em ${dir}.`)
  return fs
    .readdirSync(e)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => ({ id: f.replace(/\.json$/, ''), texto: fs.readFileSync(path.join(e, f), 'utf8') }))
}

/** O revisor só roda com plano revisado externamente. */
export function exigirRevisaoExterna(dir: string): PlanoMutacoes {
  const p = path.join(dir, 'gabarito', 'plano-mutacoes.json')
  if (!fs.existsSync(p)) throw new Error(`Sem plano de mutações em ${dir}.`)
  const plano = JSON.parse(fs.readFileSync(p, 'utf8')) as PlanoMutacoes
  if (!plano.revisaoExterna?.revisado) throw new Error('O plano de mutações ainda não tem revisão externa da validade semântica (revisaoExterna.revisado = false). O revisor não roda antes disso.')
  return plano
}
