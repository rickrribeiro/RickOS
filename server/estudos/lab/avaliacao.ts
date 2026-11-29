import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { blocoEstudante, blocoModulo, carregarCenario, type Operacao } from './cenarios'
import { lerFrontmatter, DIR_PROMPTS } from './prompts'
import { gravar, lerRegistros, lerResposta, pastaRodada, type RegistroExecucao } from './registro'
import { APLICAVEIS, eliminada, fichaEmBranco, IDS_ACHADOS, pontuar, pontuarEspecializada, rubricaEmTexto, rubricaPraticaEmTexto, validarFicha, type Ficha } from './rubrica'

/**
 * Avaliação CEGA: as respostas de cada cenário/operação viram amostras A, B, C… (ordem embaralhada
 * com semente), sem motor, modelo ou variante; nomes de motores citados no texto são mascarados.
 * A chave fica em cego/chave.json (não abrir antes de avaliar). Fichas humanas e do juiz ficam
 * separadas: cego/<grupo>/ficha-<X>.json (humano) e cego/<grupo>/juiz/ficha-<X>.json (modelo).
 */
export const MASCARA = /\b(codex|claude(?: code)?|chatgpt|openai|anthropic|gpt-?[0-9][\w.-]*|gemini|opus|sonnet|haiku|astra|sol(?=\/))\b/gi

export function mascarar(s: string): string {
  return s.replace(MASCARA, '[oculto]').replace(/^<!--[\s\S]*?-->\n*/, '')
}

/** Embaralhamento determinístico (mulberry32). */
export function embaralhar<T>(itens: T[], semente: string): T[] {
  let a = parseInt(crypto.createHash('sha1').update(semente).digest('hex').slice(0, 8), 16)
  const rnd = (): number => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const out = [...itens]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

export interface Chave {
  semente: string
  geradoEm: string
  grupos: Record<string, Record<string, { execucao: string; variante: string; rotulo: string }>>
}

const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

export function pastaCega(rodada: string): string {
  return path.join(pastaRodada(rodada), 'cego')
}

/** Gera (ou completa) o pacote cego. Fichas já preenchidas nunca são sobrescritas. */
export function gerarPacoteCego(rodada: string, semente = rodada): { grupos: number; amostras: number } {
  const regs = lerRegistros(rodada).filter((r) => r.reg.status === 'ok' || r.reg.status === 'importada')
  const dir = pastaCega(rodada)
  const chaveArq = path.join(dir, 'chave.json')
  const chave: Chave = fs.existsSync(chaveArq) ? JSON.parse(fs.readFileSync(chaveArq, 'utf8')) : { semente, geradoEm: new Date().toISOString(), grupos: {} }
  const porGrupo = new Map<string, { pasta: string; reg: RegistroExecucao }[]>()
  for (const r of regs) {
    const g = `${r.reg.cenario}__${r.reg.operacao}`
    porGrupo.set(g, [...(porGrupo.get(g) ?? []), r])
  }
  let amostras = 0
  for (const [g, lista] of porGrupo) {
    const ja = chave.grupos[g] ?? {}
    const conhecidas = new Set(Object.values(ja).map((x) => x.execucao))
    const novas = embaralhar(lista.filter((r) => !conhecidas.has(r.reg.id)), `${chave.semente}:${g}`)
    let i = Object.keys(ja).length
    for (const r of novas) ja[LETRAS[i++] ?? `Z${i}`] = { execucao: r.reg.id, variante: r.reg.variante.id, rotulo: r.reg.variante.rotulo }
    chave.grupos[g] = ja
    const gdir = path.join(dir, g)
    const c = carregarCenario(lista[0].reg.cenario)
    for (const [letra, x] of Object.entries(ja)) {
      const r = lista.find((y) => y.reg.id === x.execucao)
      if (!r) continue
      gravar(gdir, `amostra-${letra}.md`, mascarar(lerResposta(r.pasta)))
      const ficha = path.join(gdir, `ficha-${letra}.json`)
      if (!fs.existsSync(ficha)) gravar(gdir, `ficha-${letra}.json`, fichaEmBranco({ amostra: letra, cenario: c.id, operacao: r.reg.operacao as Operacao, dominio: c.dominio, especializada: r.reg.operacao === 'pratica' }))
      amostras++
    }
    const op = lista[0].reg.operacao as Operacao
    const especial = op === 'pratica' ? `\n\n## Rubrica especializada de prática (campo \`especializada\` da ficha)\n\n${rubricaPraticaEmTexto()}` : ''
    gravar(gdir, 'RUBRICA.md', `# Rubrica — ${g}\n\n## Rubrica original (campo \`criterios\`)\n\n${rubricaEmTexto(c.dominio, op)}${especial}\n\nPreencha \`ficha-<X>.json\` (avaliador, notas 0–10, justificativa, evidências, achados${especial ? ' e a rubrica especializada' : ''}) e rode \`npm run estudos:lab -- relatorio --rodada ${rodada}\`.\n`)
  }
  gravar(dir, 'chave.json', chave)
  gravar(dir, 'LEIA-ME.md', '# Pacote de avaliação cega\n\nAvalie as amostras de cada pasta SEM abrir `chave.json`. Cada `amostra-X.md` tem a resposta com nomes de motores mascarados. Preencha `ficha-X.json` seguindo `RUBRICA.md`. As fichas do juiz automático (sugestões de um modelo) ficam em `juiz/` e não substituem as suas.\n')
  return { grupos: porGrupo.size, amostras }
}

export interface FichaLida {
  grupo: string
  letra: string
  arquivo: string
  ficha: Ficha
  erros: string[]
  total: number | null
  /** Total da rubrica especializada de prática (null = ausente, incompleta ou ficha inválida). */
  totalEspecializada: number | null
  /** Erro técnico material registrado: reprovada qualquer que seja o total. */
  eliminada: boolean
}

export function lerFichas(rodada: string): FichaLida[] {
  const dir = pastaCega(rodada)
  if (!fs.existsSync(dir)) return []
  const out: FichaLida[] = []
  for (const g of fs.readdirSync(dir).filter((d) => fs.statSync(path.join(dir, d)).isDirectory())) {
    for (const sub of ['', 'juiz']) {
      const d = path.join(dir, g, sub)
      if (!fs.existsSync(d)) continue
      for (const f of fs.readdirSync(d).filter((x) => /^ficha-[A-Z]+\d*\.json$/.test(x))) {
        const letra = f.replace(/^ficha-|\.json$/g, '')
        const ficha = JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')) as Ficha
        const amostra = fs.existsSync(path.join(dir, g, `amostra-${letra}.md`)) ? fs.readFileSync(path.join(dir, g, `amostra-${letra}.md`), 'utf8') : ''
        const vazia = APLICAVEIS[ficha.operacao]?.every((k) => ficha.criterios?.[k]?.nota == null)
        const erros = vazia ? ['ficha não preenchida'] : validarFicha(ficha, amostra)
        out.push({ grupo: g, letra, arquivo: path.relative(pastaRodada(rodada), path.join(d, f)), ficha, erros, total: erros.length ? null : pontuar(ficha).total, totalEspecializada: !erros.length && ficha.especializada ? pontuarEspecializada(ficha.especializada) : null, eliminada: eliminada(ficha.achados) })
      }
    }
  }
  return out
}

/** Prompt do juiz para uma amostra cega (o juiz nunca vê a chave). */
export function promptDoJuiz(rodada: string, grupo: string, letra: string): { prompt: string; schema: Record<string, unknown>; amostra: string } {
  const [cenarioId, operacao] = grupo.split('__') as [string, Operacao]
  const c = carregarCenario(cenarioId)
  const amostra = fs.readFileSync(path.join(pastaCega(rodada), grupo, `amostra-${letra}.md`), 'utf8')
  const { corpo } = lerFrontmatter(fs.readFileSync(path.join(DIR_PROMPTS, 'avaliacao', 'juiz-v1.md'), 'utf8'))
  const tarefas: Record<Operacao, string> = {
    curriculo: 'Projetar o currículo para o objetivo do estudante.',
    aula: 'Ensinar o módulo de referência (abertura/aula do módulo).',
    tutor: `Responder à mensagem do estudante durante a aula: "${c.turnoTutor.mensagem}"`,
    pratica: 'Produzir a prática/material do módulo de referência.'
  }
  const vars: Record<string, string> = {
    rubrica: rubricaEmTexto(c.dominio, operacao),
    dados_estudante: blocoEstudante(c),
    modulo_referencia: operacao === 'curriculo' ? '(não se aplica: avaliação de currículo)' : blocoModulo(c),
    tarefa: tarefas[operacao],
    amostra
  }
  const prompt = corpo.replace(/\{\{(\w+)\}\}/g, (_, k: string) => vars[k] ?? '').trim() + '\n'
  const crit = APLICAVEIS[operacao]
  const ev = { type: 'object', additionalProperties: false, required: ['tipo', 'texto'], properties: { tipo: { type: 'string', enum: ['trecho', 'ausencia'] }, texto: { type: 'string' } } }
  const nota = { type: 'object', additionalProperties: false, required: ['nota', 'justificativa', 'evidencias'], properties: { nota: { type: 'integer', minimum: 0, maximum: 10 }, justificativa: { type: 'string' }, evidencias: { type: 'array', items: ev } } }
  const erro = {
    type: 'object',
    additionalProperties: false,
    required: ['descricao', 'trecho', 'correcao', 'verificacao', 'material', 'propagacao'],
    properties: { descricao: { type: 'string' }, trecho: { type: 'string' }, correcao: { type: 'string' }, verificacao: { type: 'string' }, material: { type: 'boolean' }, propagacao: { type: 'array', items: { type: 'string' } } }
  }
  const obs = { type: 'object', additionalProperties: false, required: ['avaliacao', 'evidencias'], properties: { avaliacao: { type: 'string' }, evidencias: { type: 'array', items: ev } } }
  const achados = {
    type: 'object',
    additionalProperties: false,
    required: ['errosTecnicos', 'observacoes'],
    properties: { errosTecnicos: { type: 'array', items: erro }, observacoes: { type: 'object', additionalProperties: false, required: IDS_ACHADOS, properties: Object.fromEntries(IDS_ACHADOS.map((k) => [k, obs])) } }
  }
  const schema = {
    type: 'object',
    additionalProperties: false,
    required: ['criterios', 'achados', 'comentarioGeral'],
    properties: { criterios: { type: 'object', additionalProperties: false, required: crit, properties: Object.fromEntries(crit.map((k) => [k, nota])) }, achados, comentarioGeral: { type: 'string' } }
  }
  return { prompt, schema, amostra }
}
