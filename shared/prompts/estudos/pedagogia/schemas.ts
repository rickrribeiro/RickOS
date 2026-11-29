/**
 * Contratos de saída (JSON Schema "estrito": todos os campos obrigatórios, sem campos extras;
 * opcional = tipo que aceita null). Um único schema por operação; as seções do pacote C usam
 * os mesmos sub-schemas na regeneração individual. Passados ao Codex via `--output-schema`.
 */
type Schema = Record<string, unknown>

const str = (description?: string): Schema => ({ type: 'string', ...(description ? { description } : {}) })
const strOrNull = (description?: string): Schema => ({ type: ['string', 'null'], ...(description ? { description } : {}) })
const num = (): Schema => ({ type: ['number', 'null'] })
const bool = (): Schema => ({ type: 'boolean' })
const arr = (items: Schema, description?: string): Schema => ({ type: 'array', items, ...(description ? { description } : {}) })
export function obj(props: Record<string, Schema>, description?: string): Schema {
  return { type: 'object', properties: props, required: Object.keys(props), additionalProperties: false, ...(description ? { description } : {}) }
}

// ── A. Masterclass ──
/** Calibração: destino ≠ o que faço hoje na habilidade ≠ adjacentes. Reusado na recalibração. */
export const PONTO_DE_PARTIDA = obj({
  destino: str('o nível ou resultado que quero alcançar'),
  autonomiaAtual: str('o que consigo fazer HOJE, sozinho, na habilidade específica do tópico'),
  adjacentes: arr(str(), 'conhecimentos vizinhos que servem para analogias e exemplos, sem pular fundamentos'),
  fonte: { type: 'string', enum: ['campo', 'pedido', 'hipotese'], description: 'de onde veio a autonomia atual' },
  hipotese: strOrNull('se eu não informei: a hipótese de partida adotada; senão null'),
  perguntaPratica: strOrNull('se eu não informei: pergunta prática curta que confirma a hipótese antes de pular fundamentos; senão null'),
  exigeParaAcompanhar: arr(str(), 'o que a primeira aula supõe que eu já saiba FAZER na habilidade específica')
})
export const MODULO = obj({
  titulo: str(),
  perguntaCentral: str('pergunta central específica do módulo'),
  conceitos: arr(str()),
  relacoes: str('como os conceitos se relacionam'),
  exemplo: str('exemplo ligado à minha situação'),
  atividade: str(),
  perguntaDiagnostica: str(),
  criterioAvanco: str('critério observável para avançar'),
  opcional: bool(),
  minutos: num(),
  prerequisitos: arr(str())
})
export const ABERTURA = obj({
  titulo: str(),
  situacao: str('a situação concreta, em 1–2 frases'),
  aula: str('a primeira aula começando de verdade, em Markdown: ensina antes de perguntar (ver instrução A)'),
  primeiroPasso: str('o que posso fazer hoje'),
  pergunta: str('a pergunta que fecha a abertura e aproveita o que ela acabou de explicar')
})
export const SCHEMA_MASTERCLASS = obj({
  perguntas: arr(str(), 'até duas perguntas curtas, só se a resposta mudar profundamente a trilha; senão []'),
  suposicoes: arr(str()),
  situacao: str('situação em que vou usar o que aprender'),
  jaSei: str('o que eu disse que já sei, com as minhas palavras'),
  pontoDePartida: PONTO_DE_PARTIDA,
  restricoes: arr(str(), 'restrições que declarei (plataforma, escala, prazo, tecnologia…); [] se nenhuma'),
  preferenciasEnsino: arr(str(), 'como pedi para ser ensinado; [] se não disse'),
  decisoesEmAberto: arr(str(), 'decisões que deixei em aberto e que a trilha NÃO deve tomar por mim'),
  fundamentos: arr(str()),
  demonstracaoFinal: str(),
  partes: arr(obj({ titulo: str(), porque: str(), modulos: arr(MODULO) })),
  ordemJustificativa: str(),
  aprofundamentosOpcionais: arr(str()),
  workshops: arr(obj({ titulo: str(), entrega: str(), experimento: str() })),
  coberturaReversa: str('teste de trás para frente a partir da entrega final'),
  aberturaPrimeiraAula: ABERTURA,
  aConferir: arr(str(), 'fatos que dependem de versão/preço/disponibilidade sem fonte acessível')
})

// ── F. Recalibrar o início da trilha ──
export const SCHEMA_RECALIBRAR = obj({
  diagnostico: str('o que ficou avançado para mim e por quê, em 2 a 4 frases'),
  pontoDePartida: PONTO_DE_PARTIDA,
  entrada: obj({ titulo: str('título da nova parte de entrada'), porque: str(), modulos: arr(MODULO) }, 'nova sequência inicial, que entra ANTES do roteiro atual'),
  ajustes: arr(
    obj({ id: { type: 'integer', description: 'ID de um item que existe no mapa' }, acao: { type: 'string', enum: ['manter', 'adiar', 'remover'] }, motivo: str() }),
    'itens existentes: manter (marco avançado que ainda faz sentido), adiar (vai para depois) ou remover (só item vazio, sem nota, aula nem progresso)'
  ),
  abertura: ABERTURA
})

// ── B. Aula conversacional ──
export const SCHEMA_AULA = obj({
  resposta: str('o turno do tutor em Markdown'),
  tipo: { type: 'string', enum: ['explicacao', 'pergunta', 'feedback', 'lateral', 'encerramento'] },
  minhaResposta: {
    anyOf: [obj({ entendi: str(), corrigir: str(), proximaTentativa: str() }), { type: 'null' }]
  },
  hipoteses: arr(str(), 'o que ainda é hipótese'),
  perguntaAberta: strOrNull('pergunta que deixei para responder'),
  pontoDeRetorno: strOrNull('onde retomar depois de uma pergunta lateral'),
  fraseDeRetomada: strOrNull(),
  recalibrar: strOrNull('se eu disse que ficou avançado demais ou que me falta base: o que mudar no início da trilha; senão null')
})

// ── C. Seções do material do nó (mesmos blocos no pacote e na regeneração) ──
export const SECOES = ['explicacao', 'resumo', 'exercicios', 'socraticas', 'revisaoAtiva', 'revisaoEditorial', 'subtopicos', 'cartoes'] as const
export type Secao = (typeof SECOES)[number]

const VAZIO = strOrNull('se a seção ficou vazia, justificativa curta; senão null')
export const SCHEMA_EDITORIAL_ITEM = obj({
  trecho: str('menor trecho EXATO da minha nota que ancora a proposta'),
  motivo: str('uma frase'),
  tipo: { type: 'string', enum: ['acrescimo', 'ajuste', 'pergunta', 'ressalva', 'erro-factual'] },
  sugestao: str('o menor acréscimo/ajuste; para pergunta, a pergunta'),
  substituicao: strOrNull('texto que substitui o trecho (null = só acrescentar depois do trecho)')
})
export const SCHEMA_SUBTOPICO_ITEM = obj({
  parentId: { type: ['integer', 'null'], description: 'ID do pai existente (null = raiz)' },
  posicao: { type: ['integer', 'null'] },
  titulo: str(),
  motivo: str('capacidade comprometida sem ele'),
  conexaoObjetivo: str(),
  tipo: { type: 'string', enum: ['pre-requisito', 'aprofundamento'] },
  prerequisito: strOrNull()
})
export const SCHEMAS_SECAO: Record<Secao, Schema> = {
  explicacao: obj({ conteudo: str(), vazio: VAZIO }),
  resumo: obj({ conteudo: str(), vazio: VAZIO }),
  exercicios: obj({ itens: arr(obj({ enunciado: str(), pista: strOrNull(), solucao: str(), criterios: strOrNull() })), vazio: VAZIO }),
  socraticas: obj({ itens: arr(obj({ pergunta: str(), referencia: strOrNull() })), vazio: VAZIO }),
  revisaoAtiva: obj({ itens: arr(obj({ pedido: str(), referencia: str() })), vazio: VAZIO }),
  revisaoEditorial: obj({ itens: arr(SCHEMA_EDITORIAL_ITEM), vazio: VAZIO }),
  subtopicos: obj({ itens: arr(SCHEMA_SUBTOPICO_ITEM), vazio: VAZIO }),
  cartoes: obj({ itens: arr(obj({ front: str(), back: str(), exemplo: strOrNull(), leitura: strOrNull() })), vazio: VAZIO })
}
export const SCHEMA_PACOTE = obj(Object.fromEntries(SECOES.map((s) => [s, SCHEMAS_SECAO[s]])) as Record<string, Schema>)
export const SCHEMA_SECAO = (s: Secao): Schema => obj({ [s]: SCHEMAS_SECAO[s] })
export const SCHEMA_EDITORIAL = obj({ revisaoEditorial: SCHEMAS_SECAO.revisaoEditorial })
export const SCHEMA_SUBTOPICOS = obj({ subtopicos: SCHEMAS_SECAO.subtopicos })
