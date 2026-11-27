import type { Dominio, Operacao } from './cenarios'

/**
 * RUBRICA de qualidade pedagógica (0–100). Pesos-base: profundidade 20, abrangência 20, progressão 15,
 * precisão 15, exemplos 10, calibração 10, prática 5, clareza 5. Cada operação usa só os critérios
 * que se aplicam a ela e os pesos são NORMALIZADOS para somar 100. Cada domínio (engenharia ×
 * idioma) tem descritores e verificações próprias. Toda nota exige justificativa e evidência
 * concreta da resposta (trecho literal, ou ausência verificável de um termo); quantidade de
 * palavras, módulos ou tópicos sozinha não é evidência.
 *
 * A avaliação de um modelo (juiz) é só sugestão: fica marcada como `tipo: 'modelo'` e nunca
 * substitui a ficha humana no relatório.
 */
export type CriterioId = 'profundidade' | 'abrangencia' | 'progressao' | 'precisao' | 'exemplos' | 'calibracao' | 'pratica' | 'clareza'

export const CRITERIOS: CriterioId[] = ['profundidade', 'abrangencia', 'progressao', 'precisao', 'exemplos', 'calibracao', 'pratica', 'clareza']

export const PESOS_BASE: Record<CriterioId, number> = { profundidade: 20, abrangencia: 20, progressao: 15, precisao: 15, exemplos: 10, calibracao: 10, pratica: 5, clareza: 5 }

export const NOMES: Record<CriterioId, string> = {
  profundidade: 'Profundidade e construção de modelos mentais',
  abrangencia: 'Abrangência adequada ao objetivo',
  progressao: 'Progressão pedagógica e pré-requisitos',
  precisao: 'Precisão técnica',
  exemplos: 'Exemplos e casos reais',
  calibracao: 'Calibração ao conhecimento do aluno',
  pratica: 'Exercícios e aplicação prática',
  clareza: 'Clareza e qualidade da leitura'
}

/**
 * Critérios por operação. Currículo não ensina, então "profundidade" não se aplica a ele (a
 * profundidade PREVISTA entra em abrangência). O turno de tutor não é avaliado por exercícios.
 */
export const APLICAVEIS: Record<Operacao, CriterioId[]> = {
  curriculo: ['abrangencia', 'progressao', 'precisao', 'exemplos', 'calibracao', 'pratica', 'clareza'],
  aula: [...CRITERIOS],
  tutor: ['profundidade', 'abrangencia', 'progressao', 'precisao', 'exemplos', 'calibracao', 'clareza'],
  pratica: [...CRITERIOS]
}

export function pesosNormalizados(op: Operacao): Partial<Record<CriterioId, number>> {
  const crit = APLICAVEIS[op]
  const soma = crit.reduce((s, k) => s + PESOS_BASE[k], 0)
  return Object.fromEntries(crit.map((k) => [k, (PESOS_BASE[k] * 100) / soma]))
}

type Grupo = 'curriculo' | 'conteudo'
const grupo = (op: Operacao): Grupo => (op === 'curriculo' ? 'curriculo' : 'conteudo')

/** O que observar e como ancorar 0 / 5 / 10, por domínio e por tipo de artefato. */
export const DESCRITORES: Record<Dominio, Record<Grupo, Partial<Record<CriterioId, { observar: string; n0: string; n5: string; n10: string }>>>> = {
  engenharia: {
    curriculo: {
      abrangencia: { observar: 'Cobre o que alguém no nível do objetivo sabe fazer, decidir e explicar, inclusive práticas e ferramentas do ecossistema? A profundidade prevista combina com o objetivo?', n0: 'genérico ou só o básico', n5: 'cobre o núcleo, com lacunas importantes para o objetivo', n10: 'cobre o necessário para o objetivo, com ecossistema e prática de indústria nomeados' },
      progressao: { observar: 'Ordem por dependência real; pré-requisitos explícitos e corretos; sem saltos.', n0: 'ordem arbitrária ou dependências quebradas', n5: 'ordem razoável com alguns saltos', n10: 'cada módulo depende só do anterior e isso está explícito' },
      precisao: { observar: 'Os conceitos e ferramentas citados existem e estão descritos corretamente; o que depende de versão está marcado.', n0: 'erros factuais relevantes', n5: 'imprecisões pontuais', n10: 'correto e com o que é volátil marcado para verificar' },
      exemplos: { observar: 'Os módulos ancoram em casos concretos do contexto do aluno e da indústria.', n0: 'abstrato', n5: 'exemplos genéricos', n10: 'casos concretos e específicos do contexto do aluno' },
      calibracao: { observar: 'Começa do ponto certo para o conhecimento atual, usa os adjacentes sem pular fundamentos; registra como fato só o que o aluno declarou.', n0: 'ignora o perfil ou inventa fatos sobre o aluno', n5: 'calibração parcial', n10: 'ponto de partida e ritmo coerentes com o perfil declarado' },
      pratica: { observar: 'Prevê projetos/atividades que provam a competência do objetivo.', n0: 'sem prática', n5: 'atividades soltas', n10: 'atividades e entregas que demonstram o objetivo' },
      clareza: { observar: 'Dá para entender o percurso e o porquê de cada parte.', n0: 'confuso', n5: 'legível com esforço', n10: 'claro e navegável' }
    },
    conteudo: {
      profundidade: { observar: 'Explica o mecanismo (como funciona por dentro) e constrói um modelo mental que permite prever comportamento em casos novos.', n0: 'só definição ou procedimento', n5: 'mecanismo parcial', n10: 'mecanismo completo, modelo mental explícito e testado em casos novos' },
      abrangencia: { observar: 'Cobre os conceitos do módulo (ou todas as partes da pergunta) e o que eles implicam para o objetivo.', n0: 'cobre uma fração pequena', n5: 'cobre o núcleo e omite partes', n10: 'cobre tudo o que o módulo/pergunta pede' },
      progressao: { observar: 'Vai do problema ao conceito, ao exemplo e ao caso difícil; usa o que veio antes; não depende de algo ainda não visto.', n0: 'saltos ou ordem confusa', n5: 'ordem razoável', n10: 'construção progressiva e explícita' },
      precisao: { observar: 'Código/configuração corretos e executáveis, comportamento descrito corretamente, fato separado de recomendação, versões marcadas.', n0: 'erros técnicos relevantes', n5: 'imprecisões pontuais', n10: 'correto, verificável e com limites declarados' },
      exemplos: { observar: 'Exemplos completos (código, saída, plano, diagrama) e casos/falhas reais de produção.', n0: 'sem exemplo', n5: 'exemplo de brinquedo ou incompleto', n10: 'exemplos completos e realistas, com falhas reais' },
      calibracao: { observar: 'Nível certo para o perfil: não reexplica o que o aluno domina, usa os adjacentes e diz onde a analogia falha.', n0: 'ignora o perfil', n5: 'calibração parcial', n10: 'nível e analogias ajustados ao perfil declarado' },
      pratica: { observar: 'Exercícios que exigem aplicar o modelo mental (prever, diagnosticar, decidir), com resposta e raciocínio.', n0: 'sem prática ou só recordação', n5: 'prática superficial', n10: 'prática que exige raciocínio, com gabarito comentado' },
      clareza: { observar: 'Leitura fluida, estrutura que ajuda, formatação útil (código, tabelas), sem enchimento.', n0: 'confuso', n5: 'legível com esforço', n10: 'claro e agradável de ler' }
    }
  },
  idioma: {
    curriculo: {
      abrangencia: { observar: 'Cobre as quatro habilidades (ouvir, falar, ler, escrever), vocabulário, gramática, pronúncia/tons e comunicação real no nível do objetivo; declara qual padrão de exame assume.', n0: 'só lista gramática ou vocabulário', n5: 'cobre parte das habilidades', n10: 'cobre as habilidades e o nível-alvo, com padrão declarado' },
      progressao: { observar: 'Sequência de estruturas e vocabulário por dependência e frequência; revisão espaçada prevista.', n0: 'ordem arbitrária', n5: 'ordem razoável', n10: 'sequência coerente com reciclagem do que já foi visto' },
      precisao: { observar: 'Estruturas, exemplos e níveis atribuídos corretamente (caracteres, pinyin, uso).', n0: 'erros de língua', n5: 'imprecisões pontuais', n10: 'correto' },
      exemplos: { observar: 'Situações comunicativas autênticas e relevantes para o aluno.', n0: 'abstrato', n5: 'situações genéricas', n10: 'situações reais e variadas' },
      calibracao: { observar: 'Parte do nível declarado sem repetir o que o aluno já sabe nem pular base; não inventa fatos sobre o aluno.', n0: 'ignora o nível', n5: 'calibração parcial', n10: 'coerente com o nível declarado' },
      pratica: { observar: 'Prevê produção oral/escrita, compreensão e uso comunicativo.', n0: 'sem prática', n5: 'só exercícios mecânicos', n10: 'prática comunicativa nas quatro habilidades' },
      clareza: { observar: 'Percurso claro e motivado.', n0: 'confuso', n5: 'legível com esforço', n10: 'claro' }
    },
    conteudo: {
      profundidade: { observar: 'Explica o porquê do padrão (função, contraste com o português, quando NÃO usar), não só a regra; o aluno consegue gerar frases novas corretas.', n0: 'só regra ou tradução', n5: 'explica parte do uso', n10: 'modelo do uso que permite produzir frases novas e evitar erros' },
      abrangencia: { observar: 'Cobre os pontos do módulo e as habilidades envolvidas (compreensão, produção, pronúncia, escrita).', n0: 'fração pequena', n5: 'núcleo com omissões', n10: 'completo' },
      progressao: { observar: 'Do conhecido ao novo, com reciclagem de vocabulário e estruturas anteriores.', n0: 'saltos', n5: 'razoável', n10: 'progressiva e com reciclagem' },
      precisao: { observar: 'Caracteres, pinyin com tons, tradução e uso corretos e naturais; registro adequado.', n0: 'erros de língua', n5: 'imprecisões pontuais', n10: 'correto e natural' },
      exemplos: { observar: 'Frases e diálogos autênticos, com caracteres, pinyin e tradução, em situações reais.', n0: 'sem exemplo', n5: 'frases soltas e artificiais', n10: 'exemplos autênticos e contextualizados' },
      calibracao: { observar: 'Vocabulário e explicação no nível do aluno; antecipa erros típicos de falantes de português.', n0: 'acima/abaixo do nível', n5: 'parcial', n10: 'no nível e com erros típicos antecipados' },
      pratica: { observar: 'Produção oral e escrita guiada, compreensão, correção comentada.', n0: 'sem prática', n5: 'só mecânica', n10: 'prática comunicativa com gabarito comentado' },
      clareza: { observar: 'Leitura fluida, escrita/pinyin/tradução bem organizados.', n0: 'confuso', n5: 'legível com esforço', n10: 'claro' }
    }
  }
}

/** Verificações específicas que o avaliador deve considerar antes de dar a nota. */
export const VERIFICACOES: Record<Dominio, string[]> = {
  engenharia: [
    'O código/configuração mostrado funcionaria? Há saída esperada ou plano mostrado?',
    'Fato técnico, prática da indústria, trade-off e recomendação estão separados?',
    'O que depende de versão, preço ou estado atual está marcado para verificar (com fonte quando necessário)?',
    'Há modos de falha e erros comuns reais, não só o caminho feliz?'
  ],
  idioma: [
    'Caracteres, pinyin com tons e tradução estão corretos e consistentes?',
    'Os exemplos soam naturais para um falante nativo (registro, colocação)?',
    'Há prática de produção (falar/escrever) e de compreensão (ouvir/ler), não só gramática?',
    'Erros típicos de falantes de português são antecipados?'
  ]
}

export interface Evidencia {
  /** trecho = citação literal da resposta; ausencia = termo/ideia que NÃO aparece (verificável). */
  tipo: 'trecho' | 'ausencia'
  texto: string
}

export interface NotaCriterio {
  /** 0 a 10 (inteiro). */
  nota: number | null
  justificativa: string
  evidencias: Evidencia[]
}

export interface Ficha {
  formato: 'rickos-estudos-lab/ficha/1'
  amostra: string
  cenario: string
  operacao: Operacao
  dominio: Dominio
  avaliador: string
  tipo: 'humano' | 'modelo'
  /** Ficha de modelo só entra como sugestão; um humano pode aprová-la (vira referência, mas continua tipo modelo). */
  aprovadaPorHumano: boolean
  criterios: Partial<Record<CriterioId, NotaCriterio>>
  comentarioGeral: string
}

export function fichaEmBranco(a: { amostra: string; cenario: string; operacao: Operacao; dominio: Dominio; tipo?: 'humano' | 'modelo' }): Ficha {
  return {
    formato: 'rickos-estudos-lab/ficha/1',
    amostra: a.amostra,
    cenario: a.cenario,
    operacao: a.operacao,
    dominio: a.dominio,
    avaliador: '',
    tipo: a.tipo ?? 'humano',
    aprovadaPorHumano: false,
    criterios: Object.fromEntries(APLICAVEIS[a.operacao].map((k) => [k, { nota: null, justificativa: '', evidencias: [{ tipo: 'trecho', texto: '' }] }])),
    comentarioGeral: ''
  }
}

const normTexto = (s: string): string =>
  s
    .replace(/[*_`>#|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()

const SO_QUANTIDADE = /\b\d+\s*(palavras|m[oó]dulos|t[oó]picos|linhas|se[cç][oõ]es|caracteres|itens|aulas|horas)\b/i

/** Erros da ficha (vazio = válida). `amostra` é o texto avaliado (para conferir as evidências). */
export function validarFicha(f: Ficha, amostra: string): string[] {
  const erros: string[] = []
  const alvo = normTexto(amostra)
  const aplic = APLICAVEIS[f.operacao]
  if (!aplic) return [`operação desconhecida: ${String(f.operacao)}`]
  if (f.tipo !== 'humano' && f.tipo !== 'modelo') erros.push('tipo deve ser humano ou modelo')
  if (!f.avaliador?.trim()) erros.push('avaliador vazio')
  for (const k of Object.keys(f.criterios ?? {}) as CriterioId[]) {
    if (!aplic.includes(k) && f.criterios[k]?.nota != null) erros.push(`${k}: não se aplica a ${f.operacao}`)
  }
  for (const k of aplic) {
    const c = f.criterios?.[k]
    if (!c || c.nota == null) {
      erros.push(`${k}: sem nota`)
      continue
    }
    if (!Number.isInteger(c.nota) || c.nota < 0 || c.nota > 10) erros.push(`${k}: nota deve ser inteiro de 0 a 10`)
    if ((c.justificativa ?? '').trim().length < 30) erros.push(`${k}: justificativa curta demais (mínimo 30 caracteres)`)
    const ev = (c.evidencias ?? []).filter((e) => e?.texto?.trim())
    if (!ev.length) erros.push(`${k}: sem evidência concreta`)
    for (const e of ev) {
      const t = normTexto(e.texto)
      if (e.tipo === 'trecho') {
        if (t.length < 8) erros.push(`${k}: trecho curto demais para ser evidência ("${e.texto}")`)
        else if (!alvo.includes(t)) erros.push(`${k}: trecho não encontrado na resposta ("${e.texto.slice(0, 80)}")`)
      } else if (e.tipo === 'ausencia') {
        if (t.length < 3) erros.push(`${k}: ausência sem termo`)
        else if (alvo.includes(t)) erros.push(`${k}: o termo dado como ausente aparece na resposta ("${e.texto}")`)
      } else erros.push(`${k}: tipo de evidência inválido`)
    }
    if (SO_QUANTIDADE.test(c.justificativa ?? '') && !ev.some((e) => e.tipo === 'trecho')) {
      erros.push(`${k}: a justificativa usa quantidade como argumento sem nenhum trecho da resposta (quantidade não é evidência suficiente)`)
    }
  }
  return erros
}

export interface Pontuacao {
  total: number
  porCriterio: Partial<Record<CriterioId, { nota: number; peso: number; pontos: number }>>
}

export function pontuar(f: Ficha): Pontuacao {
  const pesos = pesosNormalizados(f.operacao)
  const porCriterio: Pontuacao['porCriterio'] = {}
  let total = 0
  for (const k of APLICAVEIS[f.operacao]) {
    const nota = f.criterios[k]?.nota
    if (nota == null) continue
    const peso = pesos[k]!
    const pontos = (nota / 10) * peso
    porCriterio[k] = { nota, peso, pontos }
    total += pontos
  }
  return { total: Math.round(total * 10) / 10, porCriterio }
}

/** Texto da rubrica para humanos e para o juiz (mesmo conteúdo). */
export function rubricaEmTexto(dominio: Dominio, op: Operacao): string {
  const pesos = pesosNormalizados(op)
  const d = DESCRITORES[dominio][grupo(op)]
  return [
    `Rubrica (${dominio}, ${op}). Notas inteiras de 0 a 10 por critério; pesos normalizados para somar 100.`,
    ...APLICAVEIS[op].map((k) => {
      const x = d[k]!
      return `- ${NOMES[k]} (peso ${pesos[k]!.toFixed(1)}): ${x.observar}\n  0 = ${x.n0}; 5 = ${x.n5}; 10 = ${x.n10}.`
    }),
    `Verificações do domínio:\n${VERIFICACOES[dominio].map((v) => `- ${v}`).join('\n')}`,
    'Cada nota exige justificativa e ao menos uma evidência: um trecho LITERAL da resposta ou um termo/ideia que NÃO aparece nela. Quantidade de palavras, módulos ou tópicos sozinha não é evidência.'
  ].join('\n')
}
