import type { ClasseProposta, ContratoDaFase, ExpansaoFase, PropostaClassificada } from './tipos'
import type { ValidacaoExpansao } from './expansao'

/**
 * Propostas de revisão do mapa feitas pelo Phase Designer: classificação DETERMINÍSTICA (sem IA) para
 * separar o que impede a composição do que pode esperar. O mapa aprovado nunca muda por conta própria:
 * a proposta fica visível até uma decisão humana (resolvida por edição versionada do mapa, ou rejeitada).
 *
 * - bloqueante: a proposta encobre uma lacuna real da fase — marco do contrato sem unidade que o
 *   realize (a validação só o rebaixa a aviso porque há proposta), conhecimento da fase sem cobertura ou
 *   dependência não satisfeita. Impede a composição automática até a decisão.
 * - complementar: inclui conteúdo novo ou trata só de conhecimentos recomendados/opcionais.
 * - melhoria: o resto (dividir, agrupar, mover, ajustar base ou fronteira de algo já coberto). Não bloqueia.
 */
export function classificarPropostas(
  exp: ExpansaoFase,
  validacao: Pick<ValidacaoExpansao, 'problemas' | 'cobertura'>,
  contrato: Pick<ContratoDaFase, 'id' | 'marcosPraticos'>,
  inventario: { id: string; prioridade?: string }[],
  parte: { id: number; uid: string; sha: string }
): Omit<PropostaClassificada, 'decisao'>[] {
  const prioridade = new Map(inventario.map((k) => [k.id, k.prioridade ?? 'essencial']))
  const marcosSemUnidade = contrato.marcosPraticos.filter((m) => validacao.problemas.some((p) => p.regra === 'marco-nao-realizado' && p.mensagem.includes(`marco ${m.id} `))).map((m) => m.id)
  const naoCobertos = new Set(validacao.cobertura.naoCobertos.map((n) => n.conhecimento))
  const semDependencia = new Set(validacao.cobertura.dependenciasNaoSatisfeitas.map((d) => d.conhecimento))
  return (exp.propostasDeRevisaoDoMapa ?? []).map((p, indice) => {
    const texto = `${p.descricao} ${p.justificativa}`
    const marcos = marcosSemUnidade.filter((m) => new RegExp(`\\b${m}\\b`).test(texto))
    const lacunas = p.conhecimentos.filter((k) => naoCobertos.has(k) || semDependencia.has(k))
    let classe: ClasseProposta
    let motivo: string
    if (marcos.length || lacunas.length) {
      classe = 'bloqueante'
      motivo = [marcos.length ? `marco ${marcos.join(', ')} sem unidade que o realize` : '', lacunas.length ? `${lacunas.join(', ')} sem cobertura ou com dependência não satisfeita` : ''].filter(Boolean).join('; ')
    } else {
      const conhecidos = p.conhecimentos.filter((k) => prioridade.has(k))
      const complementar = (p.tipo === 'incluir-conhecimento' && !conhecidos.some((k) => prioridade.get(k) === 'essencial')) || (conhecidos.length > 0 && conhecidos.every((k) => prioridade.get(k) !== 'essencial'))
      classe = complementar ? 'complementar' : 'melhoria'
      motivo = complementar ? 'conteúdo novo ou só conhecimentos recomendados/opcionais; não impede a composição' : 'ajuste de algo já coberto pela fase; não impede a composição'
    }
    return { chave: `${parte.sha.slice(0, 16)}:${indice}`, faseId: contrato.id, parteId: parte.id, parteUid: parte.uid, indice, tipo: p.tipo, conhecimentos: p.conhecimentos, descricao: p.descricao, justificativa: p.justificativa, classe, motivo }
  })
}

/**
 * Bloqueia a composição automática: proposta bloqueante que não foi dada como RESOLVIDA por uma pessoa
 * (mapa editado e aprovado, ou lacuna aceita). Rejeitar uma bloqueante mantém a lacuna: a saída é
 * regenerar a fase (nova expansão, novas propostas). Melhorias e complementares nunca bloqueiam.
 */
export const bloqueiaComposicao = (p: PropostaClassificada): boolean => p.classe === 'bloqueante' && p.decisao?.decisao !== 'resolvida'
