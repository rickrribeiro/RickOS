import { definirChamada, ex } from '../definicao'
import { ALT_CODEX, MEM_FAST } from '../padroes'
import { REGRAS_SEGURANCA_MEMORIA } from './regras'

/**
 * Memória Pessoal → briefing de um estudo guiado ("Ampliar com IA"). Escolhe, entre memórias já
 * filtradas pela política `estudos.briefing`, as pertinentes ao estudo e as distribui pelos campos
 * do formulário. Só propõe: o usuário seleciona, edita ou rejeita cada sugestão. Nenhuma chamada
 * pedagógica recebe memória; o que for aprovado vira texto do perfil do estudo.
 * Usado em: server/memory/studyBriefing.ts (`ampliarBriefing`).
 */
export const memoriaBriefingEstudo = definirChamada<{
  /** Nome, tipo, idioma-alvo, pedido e objetivo do estudo. */
  estudo: string
  /** Uma memória por linha: `[id] (categoria · tipo · confiabilidade · atualizada) título: conteúdo`. */
  memorias: string
  /** Máximo de sugestões (vai no system prompt). */
  max: number
}>({
  id: 'memoria.briefingEstudo',
  modulo: 'memoria',
  tipo: 'executa',
  motor: 'claude-code',
  modelo: MEM_FAST,
  effort: null,
  alternativas: ALT_CODEX,
  arquivo: 'memoria/briefingEstudo.ts',
  usadoEm: 'server/memory/studyBriefing.ts (ampliarBriefing)',
  sistema: `Você ajuda a preencher o briefing de um ESTUDO que o usuário vai fazer, usando só memórias pessoais já registradas.
${REGRAS_SEGURANCA_MEMORIA}
- Escolha apenas memórias PERTINENTES a este estudo. Para um idioma, só o que importa para aprender esse idioma (idiomas que fala, contato com a língua, viagens ou uso real, preferências de aprendizagem); nada de carreira técnica.
- Para um assunto técnico, considere tecnologias, práticas e experiências próximas (ex.: para Terraform: nuvem, Kubernetes, Ansible, CI/CD, infraestrutura, observabilidade, uso anterior de Terraform).
- Cada sugestão cita os ids das memórias de origem. Sem memória que sustente, não sugira. Zero sugestões é válido.
- Classe: "declarado" (o usuário disse que sabe/conhece), "experiencia" (fez isso no trabalho ou em projetos), "hipotese" (dedução, não confirmada).
- Experiência NÃO é domínio: ter trabalhado com infraestrutura não significa saber Terraform. Escreva o texto deixando isso claro quando couber. Nunca afirme domínio demonstrado.
- Campos: "conhecimentoEspecifico" (o que já sabe DO PRÓPRIO assunto), "conhecimentosAdjacentes" (conhecimentos relacionados), "experiencias" (experiências relevantes), "restricoes" (restrições e preferências de aprendizagem), "objetivosRelacionados" (objetivos já registrados ligados a este estudo).
- Se duas memórias se contradizem ou uma parece desatualizada para este uso, preencha "confirmar" com uma pergunta curta ao usuário.
- Texto curto (até 200 caracteres), em português, na primeira pessoa do usuário quando natural. Máximo {{max}} sugestões.
Formato: {"sugestoes":[{"campo":"conhecimentosAdjacentes","texto":"...","classe":"declarado|experiencia|hipotese","memorias":[12],"confirmar":null}]}`,
  template: `<estudo>\n{{estudo}}\n</estudo>

<memorias>\n{{memorias}}\n</memorias>`,
  preparar: (p) => ({ estudo: String(p.estudo), memorias: String(p.memorias || '(nenhuma)'), max: String(p.max) }),
  exemplo: { estudo: `Nome: ${ex('assunto')}\nObjetivo: ${ex('objetivo')}`, memorias: `[${ex('id')}] (${ex('categoria')} · EXPERIENCE · stated · ${ex('AAAA-MM')}) ${ex('título')}: ${ex('conteúdo')}`, max: 12 }
})
