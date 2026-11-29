import fs from 'fs'
import path from 'path'
import { carregarCenario, DIR_CENARIOS, type CenarioCarregado, type ModuloCurriculo, type Operacao } from './cenarios'

/**
 * Contexto ESTRUTURADO dos prompts V1 (rodada R2): ./cenarios/<base>.contexto-<rodada>.json.
 *
 * Separa o que o estudante DECLAROU (com citação e fonte), o que foi OBSERVADO (evidências) e o que
 * é HIPÓTESE (com a base), e marca o que o roteiro registrou sem ser declaração do estudante. Os
 * dados ausentes ficam ausentes: viram um marcador explícito `[ausente: …]`, nunca um valor inventado.
 * O fixture da R1 (./cenarios/<base>.json) não muda.
 */
export interface Declarado {
  campo: string
  /** null = o estudante não declarou nada neste campo (a fonte diz isso). */
  texto: string | null
  citacao: string | null
  fonte: string
}

export interface ContextoV1 {
  formato: 'rickos-estudos-lab/contexto/1'
  id: string
  cenarioBase: string
  versao: number
  descricao: string
  origem: string
  configuracao: { idiomaExplicacao: string; tipoEstudo: string; idiomaAlvo: string | null }
  pedidoOriginal: { texto: string; fonte: string }
  perfil: {
    declarados: Declarado[]
    evidencias: { texto: string; fonte: string }[]
    hipoteses: { texto: string; base: string }[]
  }
  objetivoFinal: { texto: string; fonte: string }
  posicaoCurricular: {
    roteiro: string
    partes: { titulo: string; modulos: string[] }[]
    workshops: string[]
    posicao: string
    anteriores: ModuloCurriculo[]
    proximo: ModuloCurriculo | null
    dependencias: string
    limitesDoEscopo: string[]
    registradoPeloRoteiro: { nota: string; destino?: string; decisoesEmAberto?: string[]; demonstracaoFinal?: string }
  }
  especificacaoModulo: ModuloCurriculo
  estadoAprendizagem: { fonte: string; fatos: string[]; competenciasDemonstradas: string[]; duvidas: string[]; erros: string[] }
  pedidoEstudante: { aula: string | null; pratica: string | null }
  fontesDisponiveis: { titulo: string; versao?: string; evidencia?: string }[]
  notasAutorais: string | null
  cartoesExistentes: { frente: string; verso: string; categoria?: string }[]
  diferencasEmRelacaoAR1: string[]
}

export const ausente = (motivo: string): string => `[ausente: ${motivo}]`

export function listarContextos(): string[] {
  return fs
    .readdirSync(DIR_CENARIOS)
    .filter((f) => /\.contexto-[a-z0-9-]+\.json$/.test(f))
    .map((f) => f.replace(/\.json$/, ''))
    .sort()
}

/** `id` do contexto (ex.: terraform-r2) → arquivo <base>.contexto-<sufixo>.json. */
export function arquivoDoContexto(id: string): string {
  const m = id.match(/^([a-z0-9-]+?)-(r\d+[a-z0-9-]*)$/)
  if (!m) throw new Error(`Id de contexto inválido: ${id} (esperado <cenário>-r<n>, ex.: terraform-r2)`)
  return path.join(DIR_CENARIOS, `${m[1]}.contexto-${m[2]}.json`)
}

export function carregarContexto(id: string): { contexto: ContextoV1; cenario: CenarioCarregado } {
  const arq = arquivoDoContexto(id)
  if (!fs.existsSync(arq)) throw new Error(`Contexto inexistente: ${path.basename(arq)}`)
  const contexto = JSON.parse(fs.readFileSync(arq, 'utf8')) as ContextoV1
  const cenario = carregarCenario(contexto.cenarioBase)
  const erros = validarContexto(contexto, cenario)
  if (erros.length) throw new Error(`Contexto ${id} inválido:\n- ${erros.join('\n- ')}`)
  return { contexto, cenario }
}

const txt = (s: unknown): s is string => typeof s === 'string' && s.trim().length > 0

/**
 * Estrutura + coerência com o cenário base: o módulo de referência é o MESMO da R1, as citações
 * existem no texto de origem e nenhum campo declarado repete as instruções do app que contaminaram
 * o roteiro congelado.
 */
export function validarContexto(x: ContextoV1, c: CenarioCarregado): string[] {
  const e: string[] = []
  if (x.formato !== 'rickos-estudos-lab/contexto/1') e.push('formato deve ser rickos-estudos-lab/contexto/1')
  if (!txt(x.configuracao?.idiomaExplicacao) || !txt(x.configuracao?.tipoEstudo)) e.push('configuracao.idiomaExplicacao e tipoEstudo são obrigatórios')
  if (c.dominio === 'idioma' && !txt(x.configuracao?.idiomaAlvo)) e.push('cenário de idioma exige configuracao.idiomaAlvo')
  const ref = c.curriculo.partes[c.moduloReferencia.parte].modulos[c.moduloReferencia.modulo]
  if (x.especificacaoModulo?.titulo !== ref.titulo) e.push(`especificacaoModulo deve ser o módulo de referência do cenário ("${ref.titulo}")`)
  for (const k of ['perguntaCentral', 'conceitos', 'criterioAvanco'] as const) {
    if (JSON.stringify(x.especificacaoModulo?.[k]) !== JSON.stringify(ref[k])) e.push(`especificacaoModulo.${k} difere do roteiro congelado`)
  }
  const origens = [c.pedido, c.topico.startText ?? '']
  for (const d of x.perfil?.declarados ?? []) {
    if (!txt(d.campo) || !txt(d.fonte)) e.push('declarado sem campo ou fonte')
    if (d.citacao && !origens.some((o) => o.includes(d.citacao!))) e.push(`citação não encontrada no pedido nem no ponto de partida: "${d.citacao.slice(0, 60)}"`)
    if (d.texto && !d.citacao) e.push(`declarado sem citação: ${d.campo}`)
  }
  for (const h of x.perfil?.hipoteses ?? []) if (!txt(h.texto) || !txt(h.base)) e.push('hipótese sem texto ou base')
  for (const v of x.perfil?.evidencias ?? []) if (!txt(v.texto) || !txt(v.fonte)) e.push('evidência sem texto ou fonte')
  const declaradoTexto = JSON.stringify(x.perfil?.declarados ?? [])
  const roteiro = c.curriculo as unknown as { restricoes?: string[]; preferenciasEnsino?: string[] }
  for (const contaminado of [...(roteiro.restricoes ?? []), ...(roteiro.preferenciasEnsino ?? [])]) {
    if (declaradoTexto.includes(contaminado)) e.push(`campo declarado contém texto do roteiro contaminado: "${contaminado.slice(0, 60)}"`)
  }
  if (!txt(x.objetivoFinal?.texto) || !txt(x.objetivoFinal?.fonte)) e.push('objetivoFinal.texto e fonte são obrigatórios')
  if (!txt(x.posicaoCurricular?.posicao)) e.push('posicaoCurricular.posicao obrigatória')
  if (!txt(x.estadoAprendizagem?.fonte)) e.push('estadoAprendizagem.fonte obrigatória')
  if (!Array.isArray(x.diferencasEmRelacaoAR1) || !x.diferencasEmRelacaoAR1.length) e.push('diferencasEmRelacaoAR1 deve listar as diferenças de contexto')
  return e
}

const lista = (l: string[] | undefined, vazio: string): string => (l?.length ? l.map((s) => `- ${s}`).join('\n') : vazio)

export function textoModulo(m: ModuloCurriculo): string {
  return [
    `Título: ${m.titulo}`,
    m.perguntaCentral ? `Pergunta central: ${m.perguntaCentral}` : '',
    m.conceitos?.length ? `Conceitos:\n${lista(m.conceitos, '')}` : '',
    m.relacoes ? `Relações entre os conceitos: ${m.relacoes}` : '',
    m.exemplo ? `Exemplo previsto no roteiro: ${m.exemplo}` : '',
    m.atividade ? `Atividade prevista no roteiro: ${m.atividade}` : '',
    typeof m.perguntaDiagnostica === 'string' && m.perguntaDiagnostica ? `Pergunta diagnóstica: ${m.perguntaDiagnostica}` : '',
    m.criterioAvanco ? `Critério de domínio: ${m.criterioAvanco}` : '',
    m.prerequisitos ? `Pré-requisitos (números dos módulos): ${m.prerequisitos.length ? m.prerequisitos.join(', ') : 'nenhum'}` : ''
  ]
    .filter(Boolean)
    .join('\n')
}

function perfilEmTexto(x: ContextoV1): string {
  const porCampo = new Map<string, Declarado[]>()
  for (const d of x.perfil.declarados) porCampo.set(d.campo, [...(porCampo.get(d.campo) ?? []), d])
  const decl = [...porCampo.entries()]
    .map(([campo, ds]) => {
      const itens = ds.map((d) => (d.texto ? `  - ${d.texto} Citação: "${d.citacao}" (fonte: ${d.fonte}).` : `  - ${ausente(d.fonte)}`))
      return `- ${campo}:\n${itens.join('\n')}`
    })
    .join('\n')
  return [
    `Pedido original do estudante (fonte: ${x.pedidoOriginal.fonte}):\n"""\n${x.pedidoOriginal.texto.trim()}\n"""`,
    `Dados declarados pelo estudante:\n${decl}`,
    `Evidências de aprendizagem observadas:\n${x.perfil.evidencias.length ? x.perfil.evidencias.map((v) => `- ${v.texto} (fonte: ${v.fonte})`).join('\n') : ausente('nenhuma evidência de aprendizagem registrada')}`,
    `Hipóteses não confirmadas (não são fatos sobre o estudante):\n${x.perfil.hipoteses.length ? x.perfil.hipoteses.map((h) => `- ${h.texto} Base: ${h.base}`).join('\n') : ausente('nenhuma hipótese registrada')}`
  ].join('\n\n')
}

function curricularEmTexto(x: ContextoV1): string {
  const p = x.posicaoCurricular
  const r = p.registradoPeloRoteiro
  return [
    `Roteiro: ${p.roteiro}`,
    `Posição: ${p.posicao}`,
    `Estrutura do roteiro:\n${p.partes.map((pt) => `- ${pt.titulo}\n${pt.modulos.map((m) => `  - ${m}`).join('\n')}`).join('\n')}${p.workshops.length ? `\n- Workshops\n${p.workshops.map((w) => `  - ${w}`).join('\n')}` : ''}`,
    `Módulos anteriores (especificação; estudo e domínio conforme o estado de aprendizagem, não presumidos):\n${p.anteriores.length ? p.anteriores.map((m) => textoModulo(m)).join('\n\n') : 'nenhum (este é o primeiro módulo)'}`,
    `Próximo módulo:\n${p.proximo ? textoModulo(p.proximo) : 'nenhum (este é o último módulo)'}`,
    `Dependências: ${p.dependencias}`,
    `Limites do escopo desta aula:\n${lista(p.limitesDoEscopo, ausente('nenhum limite registrado'))}`,
    `Registrado pelo roteiro (${r.nota}):\n${[
      r.destino ? `- Destino: ${r.destino}` : '',
      r.decisoesEmAberto?.length ? `- Decisões deixadas em aberto:\n${r.decisoesEmAberto.map((d) => `  - ${d}`).join('\n')}` : '',
      r.demonstracaoFinal ? `- Demonstração final: ${r.demonstracaoFinal}` : ''
    ]
      .filter(Boolean)
      .join('\n')}`
  ].join('\n\n')
}

function estadoEmTexto(x: ContextoV1): string {
  const s = x.estadoAprendizagem
  return [
    `Fonte: ${s.fonte}`,
    `Fatos registrados:\n${lista(s.fatos, ausente('nenhum fato registrado'))}`,
    `Competências demonstradas:\n${lista(s.competenciasDemonstradas, ausente('nenhuma competência demonstrada registrada'))}`,
    `Dúvidas registradas:\n${lista(s.duvidas, ausente('nenhuma dúvida registrada'))}`,
    `Erros registrados:\n${lista(s.erros, ausente('nenhum erro registrado'))}`
  ].join('\n\n')
}

/**
 * Valores das variáveis dos prompts V1. Toda variável tem valor: o que falta vira `[ausente: …]`.
 * `aulaReferencia` só existe para a prática (R2C) e vem de um arquivo congelado escolhido pelo usuário.
 */
export function variaveisV1(x: ContextoV1, op: Operacao, extras: { aulaReferencia?: string | null } = {}): Record<string, string> {
  const pedido = op === 'pratica' ? x.pedidoEstudante.pratica : op === 'aula' ? x.pedidoEstudante.aula : null
  const v: Record<string, string> = {
    idioma_explicacao: x.configuracao.idiomaExplicacao,
    tipo_estudo: x.configuracao.tipoEstudo,
    idioma_alvo: x.configuracao.idiomaAlvo ?? 'nulo',
    perfil_estudante: perfilEmTexto(x),
    objetivo_formacao: `${x.objetivoFinal.texto}\n(fonte: ${x.objetivoFinal.fonte})`,
    contexto_curricular: curricularEmTexto(x),
    especificacao_aula: textoModulo(x.especificacaoModulo),
    especificacao_modulo: textoModulo(x.especificacaoModulo),
    estado_aprendizagem: estadoEmTexto(x),
    pedido_estudante: pedido?.trim() ? pedido.trim() : ausente(`nenhum pedido específico do estudante para ${op === 'pratica' ? 'esta prática' : 'esta aula'}`),
    fontes_disponiveis: x.fontesDisponiveis.length
      ? x.fontesDisponiveis.map((f) => `- ${f.titulo}${f.versao ? ` (versão ${f.versao})` : ''}${f.evidencia ? ` — evidência: ${f.evidencia}` : ''}`).join('\n')
      : ausente('nenhuma fonte fornecida ou verificada e nenhuma evidência de execução'),
    notas_autorais: x.notasAutorais?.trim() ? x.notasAutorais.trim() : ausente('nenhuma nota autoral do estudante para este módulo'),
    cartoes_existentes: x.cartoesExistentes.length
      ? x.cartoesExistentes.map((k) => `- ${k.categoria ? `[${k.categoria}] ` : ''}Frente: ${k.frente} | Verso: ${k.verso}`).join('\n')
      : ausente('nenhum cartão existente neste tópico'),
    aula_referencia: extras.aulaReferencia?.trim() ? extras.aulaReferencia.trim() : ''
  }
  return v
}
