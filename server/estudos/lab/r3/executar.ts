import fs from 'fs'
import path from 'path'
import { executarPrompt, exigirNaoSobrescrever } from '../executar'
import type { Ambiente } from '../ambientes'
import { INSTRUCOES_BASE_PADRAO } from '../experimentos'
import { sinaisDeTruncamento } from '../envelope'
import { gravar, pastaExecucao, type RegistroExecucao } from '../registro'
import { curriculoEmMarkdown, mapeamentoEmMarkdown, mapearParaLessonAuthor } from './apresentar'
import { unidadesEmOrdem, validarCurriculo, validarEstrutura, validarRevisao, type Curriculo, type OperacaoR3, type Revisao, type ValidacaoSemantica } from './contrato'
import { montarPromptR3, type PromptR3 } from './montar'

/**
 * Execuções da R3. Arquiteto (R3A) e revisor (R3B, preparado). Cada execução grava: prompt efetivo,
 * schema, instruções-base, argumentos, eventos do CLI, resposta bruta, JSON extraído (os bytes da
 * resposta, sem reserializar), validação estrutural e semântica (validacao.json), apresentação
 * legível completa e, no arquiteto, o exemplo de mapeamento para o Lesson Author V1. Uma tentativa
 * por execução, sem retry silencioso; truncamento ou JSON inválido ficam registrados como falha.
 */
export interface VarianteR3 {
  id: string
  rotulo: string
  motor: 'codex' | 'claude-code'
  modelo: string
  effort: string
  ambiente: Ambiente
  instrucoesBase: string | null
  buscaWeb: 'desabilitada'
  investiga: string
  /** Comparador posterior: só roda com pedido explícito (--variante). */
  comparadorPosterior?: boolean
  /** Versão derivada do template (r3/derivados/<versao>); ausente = o template original do pacote. */
  promptVersao?: string
}

const custom = (id: string, rotulo: string, modelo: string, effort: string, investiga: string, extra: Partial<VarianteR3> = {}): VarianteR3 => ({
  id,
  rotulo,
  motor: 'codex',
  modelo,
  effort,
  ambiente: 'custom',
  instrucoesBase: INSTRUCOES_BASE_PADRAO,
  buscaWeb: 'desabilitada',
  investiga,
  ...extra
})

/** Curriculum Architect V1.1: versão derivada recebida do avaliador externo (r3/derivados/<VERSAO_V11>). */
export const VERSAO_V11 = 'curriculum-architect-v1.1'

export const VARIANTES_R3: Record<string, VarianteR3> = {
  'R3-codex-astra-custom': custom('R3-codex-astra-custom', 'Codex gpt-6.2-astra/medium · ambiente custom · sem busca', 'gpt-6.2-astra', 'medium', 'Curriculum Architect/Reviewer V1 com o candidato a Lesson Author'),
  'R3-codex-sol-custom': custom('R3-codex-sol-custom', 'Codex gpt-6.2-sol/medium · ambiente custom · sem busca', 'gpt-6.2-sol', 'medium', 'Curriculum Architect/Reviewer V1 com o candidato a Practice Designer'),
  'R3-codex-astra-custom-v11': custom('R3-codex-astra-custom-v11', 'Codex gpt-6.2-astra/medium · ambiente custom · sem busca · Curriculum Architect V1.1', 'gpt-6.2-astra', 'medium', 'V1 × V1.1: só o bloco de classificação/granularidade/rastreabilidade (e o frontmatter) muda', { promptVersao: VERSAO_V11 }),
  'R3-codex-sol-custom-v11': custom('R3-codex-sol-custom-v11', 'Codex gpt-6.2-sol/medium · ambiente custom · sem busca · Curriculum Architect V1.1', 'gpt-6.2-sol', 'medium', 'V1 × V1.1: só o bloco de classificação/granularidade/rastreabilidade (e o frontmatter) muda', { promptVersao: VERSAO_V11 }),
  'R3-codex-astra-high-custom': custom('R3-codex-astra-high-custom', 'Codex gpt-6.2-astra/high · ambiente custom · sem busca', 'gpt-6.2-astra', 'high', 'comparador posterior: medium não reproduz high; só com dúvida específica', { comparadorPosterior: true }),
  'R3-claude-opus-custom': {
    id: 'R3-claude-opus-custom',
    rotulo: 'Claude Code opus/medium · ambiente custom (sem ferramentas)',
    motor: 'claude-code',
    modelo: 'opus',
    effort: 'medium',
    ambiente: 'custom',
    instrucoesBase: INSTRUCOES_BASE_PADRAO,
    buscaWeb: 'desabilitada',
    investiga: 'comparador posterior: schema por --json-schema (mecanismo diferente do Codex; registrar a diferença antes de comparar)',
    comparadorPosterior: true
  }
}

export interface PlanoR3 {
  descricao: string
  operacao: OperacaoR3
  cenarios: string[]
  variantes: string[]
  /** Planos que aguardam a avaliação externa da R3A: recusam rodar sem as escolhas explícitas. */
  aguardaSelecao: string | null
  /** Pares cenário → variante (uma geração por cenário), em vez do produto cenários × variantes. */
  combinacoes?: { cenario: string; variante: string; objetivo: string }[]
}

/**
 * Candidatos provisórios (mensagem de 2026-11-28, "Simplificação dos benchmarks e transição para
 * integração"): escolhas EXPERIMENTAIS para os próximos experimentos, não configuração de produção.
 * Lesson Author e Practice Designer vêm das rodadas R2 (prompts V1 do pacote anterior).
 */
export const CANDIDATOS_PROVISORIOS = [
  { responsabilidade: 'Curriculum Architect', prompt: 'V1.1', motor: 'Codex sol custom medium', variante: 'R3-codex-sol-custom-v11', alternativa: 'astra custom medium (R3-codex-astra-custom-v11), sobretudo em objetivos de escopo curto' },
  { responsabilidade: 'Lesson Author', prompt: 'V1', motor: 'Codex astra custom medium', variante: null, alternativa: null },
  { responsabilidade: 'Practice Designer', prompt: 'V1', motor: 'Codex sol custom medium', variante: null, alternativa: null },
  { responsabilidade: 'Curriculum Reviewer', prompt: 'V1', motor: 'Codex sol custom medium', variante: 'R3-codex-sol-custom', alternativa: 'astra custom medium como comparador' }
] as const

/** Decisão registrada da avaliação externa da R3A (2026-11-28); a R3A2 ainda não roda. */
export const FINALISTAS_R3A = { variantes: ['R3-codex-astra-custom', 'R3-codex-sol-custom'], liderControleCurtoTerraform: 'R3-codex-astra-custom' } as const

export const PLANOS_R3: Record<string, PlanoR3> = {
  r3a: {
    descricao: 'R3A: Curriculum Architect V1 em Terraform e mandarim, Codex astra custom medium e sol custom medium (4 chamadas). Busca desabilitada, instruções-base neutras, ferramentas opcionais desligadas.',
    operacao: 'curriculum-architect',
    cenarios: ['terraform', 'mandarim'],
    variantes: ['R3-codex-astra-custom', 'R3-codex-sol-custom'],
    aguardaSelecao: null
  },
  r3a2: {
    descricao: 'R3A2 (PREPARADA, NÃO EXECUTAR AINDA): backend-jogos e sistemas-distribuidos com os finalistas da avaliação da R3A (R3-codex-astra-custom e R3-codex-sol-custom, medium), e o controle escopo-curto-controle com o líder provisório (astra). Aguarda a avaliação da R3B e a decisão sobre o experimento V1.1.',
    operacao: 'curriculum-architect',
    cenarios: ['backend-jogos', 'sistemas-distribuidos', 'escopo-curto-controle'],
    variantes: [],
    aguardaSelecao: 'avaliação da R3B e decisão sobre o Curriculum Architect V1.1 (finalistas já definidos: astra e sol; líder provisório do controle curto: astra)'
  },
  'r3-v11': {
    descricao: 'V1 × V1.1 do Curriculum Architect em Terraform (mesmo fixture da R3A, schema original): astra e sol custom medium, cada um com V1 (controle contemporâneo) e V1.1 derivado. 4 chamadas, busca desabilitada. Exige a versão derivada importada em r3/derivados/.',
    operacao: 'curriculum-architect',
    cenarios: ['terraform'],
    variantes: ['R3-codex-astra-custom', 'R3-codex-astra-custom-v11', 'R3-codex-sol-custom', 'R3-codex-sol-custom-v11'],
    aguardaSelecao: null
  },
  'r3-viabilidade': {
    descricao: 'Última bateria isolada do Curriculum Architect (V1.1): uma geração por cenário com o motor candidato — mandarim × sol, escopo curto × astra, backend de jogos × sol. Fixtures originais, schema original, ambiente custom, busca desabilitada, sem rubricas/âncoras nem quotas. Sem controles V1 e sem comparação de motores (3 chamadas).',
    operacao: 'curriculum-architect',
    cenarios: ['mandarim', 'escopo-curto-controle', 'backend-jogos'],
    variantes: [],
    aguardaSelecao: null,
    combinacoes: [
      { cenario: 'mandarim', variante: 'R3-codex-sol-custom-v11', objetivo: 'generalização para idiomas: unidades comunicativas ensinam repertório antes de exigir aplicação; pronúncia, escuta, fala, leitura, escrita, reciclagem e calibração por habilidade preservadas' },
      { cenario: 'escopo-curto-controle', variante: 'R3-codex-astra-custom-v11', objetivo: 'proporcionalidade: atender ao objetivo restrito de count/for_each sem expandir para uma formação completa' },
      { cenario: 'backend-jogos', variante: 'R3-codex-sol-custom-v11', objetivo: 'preparar decisões arquiteturais próprias: fundamentos, mecanismos, alternativas, trade-offs, experimentação e conexão com o projeto, sem escolher antecipadamente stack, arquitetura, protocolo, infraestrutura ou estratégia de multiplayer' }
    ]
  },
  r3b: {
    descricao: 'R3B (PREPARADA): Curriculum Reviewer V1 sobre a referência congelada e mutantes determinísticos (comece por Terraform: controle, cobertura e calibração, com os dois motores custom medium = 6 chamadas). Exige --amostras <pasta gerada por r3 mutar>.',
    operacao: 'curriculum-reviewer',
    cenarios: ['terraform', 'mandarim'],
    variantes: ['R3-codex-astra-custom', 'R3-codex-sol-custom'],
    aguardaSelecao: 'referência congelada por domínio e plano de mutações revisado externamente'
  }
}

export function varianteR3(id: string): VarianteR3 {
  const v = VARIANTES_R3[id]
  if (!v) throw new Error(`Variante R3 desconhecida: ${id}. Disponíveis: ${Object.keys(VARIANTES_R3).join(', ')}`)
  return v
}

const QUARENTA_E_CINCO_MIN = 45 * 60_000

export interface ResultadoContrato {
  json: { valido: boolean; erro: string | null }
  estrutura: { ok: boolean; erros: string[] }
  semantica: ValidacaoSemantica | null
  truncamento: { fimDoTurno: boolean | null; ultimoCaractere: string; observacao: string }
}

/** Valida a resposta bruta: JSON, schema e semântica (arquiteto: o currículo; revisor: a revisão contra o currículo revisado). */
export function validarResposta(op: OperacaoR3, bruta: string, schema: Record<string, unknown>, eventos: string | null, curriculoRevisado?: Curriculo): ResultadoContrato {
  const t = bruta.trim()
  const trunc = sinaisDeTruncamento(t, eventos)
  const truncamento = {
    fimDoTurno: trunc.fimDoTurno,
    ultimoCaractere: t.slice(-1),
    observacao: trunc.fimDoTurno === false ? 'sem turn.completed nos eventos: possível interrupção/truncamento' : t.endsWith('}') ? 'termina em "}"' : 'não termina em "}": possível truncamento'
  }
  let j: unknown
  try {
    j = JSON.parse(t)
  } catch (e) {
    return { json: { valido: false, erro: (e as Error).message }, estrutura: { ok: false, erros: ['JSON inválido: estrutura não avaliada'] }, semantica: null, truncamento }
  }
  const erros = validarEstrutura(j, schema)
  let semantica: ValidacaoSemantica | null = null
  // A semântica roda mesmo com erro estrutural quando os campos-base existem (para registrar tudo); o relatório separa as duas.
  try {
    semantica = op === 'curriculum-architect' ? validarCurriculo(j as Curriculo) : curriculoRevisado ? validarRevisao(j as Revisao, curriculoRevisado) : null
  } catch (e) {
    semantica = { ok: false, erros: 1, avisos: 0, problemas: [{ nivel: 'erro', regra: 'semantica-nao-avaliavel', caminho: '', mensagem: (e as Error).message }], contagens: {} }
  }
  return { json: { valido: true, erro: null }, estrutura: { ok: !erros.length, erros }, semantica, truncamento }
}

function variaveisRegistradas(m: PromptR3): object {
  return {
    template: m.template,
    fixture: m.fixture,
    schema: { arquivo: m.schema.arquivo, sha256: m.schema.sha256 },
    serializacao: 'texto literal; null → "nulo"; lista vazia → "[ausente: nenhum item fornecido]"; objeto/lista → JSON com chaves em ordem alfabética, indentação 2 (ver montar.ts)',
    escapes: m.escapes,
    observacoes: m.observacoes,
    // curriculo_proposto não é repetido aqui: fica em prompt.md (e a hash, em execucao.json)
    valores: Object.fromEntries(Object.entries(m.variaveis).filter(([k]) => k !== 'curriculo_proposto'))
  }
}

export interface PedidoR3 {
  rodada: string
  cenario: string
  variante: VarianteR3
  seco?: boolean
  sobrescrever?: boolean
  /** Revisor: amostra opaca (id + texto JSON congelado). */
  amostra?: { id: string; texto: string } | null
}

export async function executarR3(op: OperacaoR3, o: PedidoR3): Promise<{ pasta: string; reg: RegistroExecucao; contrato: ResultadoContrato | null }> {
  const v = o.variante
  if (op === 'curriculum-reviewer' && !o.amostra) throw new Error('O revisor exige uma amostra congelada (--amostras).')
  if (op === 'curriculum-architect' && o.amostra) throw new Error('O arquiteto não recebe currículo.')
  const m = montarPromptR3(op, o.cenario, op === 'curriculum-reviewer' ? { curriculoProposto: o.amostra!.texto } : { versao: v.promptVersao })
  const pasta = pastaExecucao(o.rodada, o.cenario, op, o.amostra ? `${v.id}--${o.amostra.id}` : v.id)
  exigirNaoSobrescrever(pasta, o.sobrescrever)
  fs.rmSync(pasta, { recursive: true, force: true })
  fs.mkdirSync(pasta, { recursive: true })
  gravar(pasta, 'variaveis.json', variaveisRegistradas(m))
  const b = await executarPrompt({
    pasta,
    motor: v.motor,
    modelo: v.modelo,
    effort: v.effort,
    ambiente: v.ambiente,
    instrucoesBase: v.instrucoesBase,
    entrada: m.prompt,
    schema: m.schema.schema,
    timeoutMs: QUARENTA_E_CINCO_MIN,
    seco: o.seco,
    buscaWeb: v.buscaWeb
  })
  const arquivos = [...b.arquivos, 'variaveis.json']
  let contrato: ResultadoContrato | null = null
  let status: RegistroExecucao['status'] = b.status
  let erro = b.erro
  if (b.status !== 'seco') {
    gravar(pasta, 'resposta-bruta.txt', b.bruta)
    arquivos.push('resposta-bruta.txt')
    const ev = path.join(pasta, 'eventos-codex.jsonl')
    const eventos = fs.existsSync(ev) ? fs.readFileSync(ev, 'utf8') : null
    const revisado = o.amostra ? (JSON.parse(o.amostra.texto) as Curriculo) : undefined
    contrato = validarResposta(op, b.bruta, m.schema.schema, eventos, revisado)
    gravar(pasta, 'validacao.json', { geradoEm: new Date().toISOString(), nota: 'Validação determinística: não mede qualidade pedagógica. Cobertura estrutural ≠ cobertura ensinada.', ...contrato })
    arquivos.push('validacao.json')
    if (contrato.json.valido) {
      // JSON extraído = os bytes da resposta (sem reserializar), para que o congelamento preserve exatamente o que o motor produziu
      gravar(pasta, op === 'curriculum-architect' ? 'curriculo.json' : 'revisao.json', b.bruta.trim() + '\n')
      arquivos.push(op === 'curriculum-architect' ? 'curriculo.json' : 'revisao.json')
      if (op === 'curriculum-architect' && contrato.estrutura.ok) {
        const c = JSON.parse(b.bruta) as Curriculo
        gravar(pasta, 'curriculo.md', `<!-- ${o.cenario} · curriculum-architect · ${v.id}: apresentação legível completa (o JSON está em curriculo.json) -->\n\n${curriculoEmMarkdown(c)}`)
        arquivos.push('curriculo.md')
        const aula = unidadesEmOrdem(c).find((x) => x.u.tipo === 'aula' && x.u.prioridade === 'essencial') ?? unidadesEmOrdem(c).find((x) => x.u.tipo === 'aula')
        if (aula) {
          const map = mapearParaLessonAuthor(c, aula.u.id)
          gravar(pasta, 'mapeamento-lesson-author.json', map)
          gravar(pasta, 'mapeamento-lesson-author.md', mapeamentoEmMarkdown(map) + '\n')
          arquivos.push('mapeamento-lesson-author.json', 'mapeamento-lesson-author.md')
        }
      }
    }
    if (status === 'ok' && (!contrato.json.valido || !contrato.estrutura.ok)) {
      status = 'erro'
      erro = !contrato.json.valido ? `falha de contrato: JSON inválido (${contrato.json.erro})` : `falha de contrato: ${contrato.estrutura.erros.length} erro(s) de schema`
    }
  }
  const reg: RegistroExecucao = {
    formato: 'rickos-estudos-lab/1',
    id: path.basename(pasta),
    rodada: o.rodada,
    criadaEm: new Date().toISOString(),
    cenario: o.cenario,
    operacao: op,
    origem: 'motor',
    variante: { id: v.id, rotulo: v.rotulo, motor: v.motor, modeloPedido: v.modelo, effortPedido: v.effort, ambiente: v.ambiente, instrucoesBase: v.instrucoesBase, prompt: `externo: ${m.template.arquivo} (${m.template.id} ${m.template.version})`, contrato: m.schema.arquivo },
    efetivo: b.efetivo,
    metricas: b.metricas,
    status,
    erro,
    experimental: { formato: 'v1', template: m.template.arquivo, templateSha256: m.template.sha256, contexto: m.fixture.arquivo, escapes: m.escapes, contratoNoPrompt: false, aulaReferencia: null, observacoes: m.observacoes },
    r3: {
      fixture: m.fixture,
      schema: { arquivo: m.schema.arquivo, sha256: m.schema.sha256 },
      amostra: o.amostra ? { id: o.amostra.id, sha256: (await import('../prompts')).sha256(o.amostra.texto) } : null,
      contrato: contrato
        ? { json: contrato.json, estrutura: { ok: contrato.estrutura.ok, erros: contrato.estrutura.erros.length }, semantica: contrato.semantica ? { ok: contrato.semantica.ok, erros: contrato.semantica.erros, avisos: contrato.semantica.avisos } : null, fimDoTurno: contrato.truncamento.fimDoTurno }
        : { json: { valido: false, erro: 'não executado (seco)' }, estrutura: { ok: false, erros: 0 }, semantica: null, fimDoTurno: null }
    },
    arquivos: [...new Set([...arquivos, 'execucao.json'])].sort()
  }
  gravar(pasta, 'execucao.json', reg)
  return { pasta, reg, contrato }
}
