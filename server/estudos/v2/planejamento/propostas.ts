import type { ClasseProposta, ContratoDaFase, ExpansaoFase, PropostaClassificada } from './tipos'
import type { ValidacaoExpansao } from './expansao'

/**
 * Propostas de revisão do mapa feitas pelo Phase Designer: classificação DETERMINÍSTICA (sem IA) para
 * separar o que impede a composição do que pode esperar. O mapa aprovado nunca muda por conta própria:
 * a proposta fica visível até uma decisão humana (resolvida por edição versionada do mapa, ou rejeitada).
 *
 * - bloqueante (lacuna): a proposta encobre uma lacuna real da fase — marco do contrato sem unidade que o
 *   realize (a validação só o rebaixa a aviso porque há proposta), conhecimento da fase sem cobertura ou
 *   dependência não satisfeita. Impede a composição até ser dada como resolvida.
 * - bloqueante (triagem): cita conhecimento que NÃO está no inventário (ou nenhum). Sem ID não há
 *   prioridade conhecida, então uma lacuna essencial nunca passa por complementar só por não ter ID.
 *   Impede a composição até uma decisão humana (resolvida ou rejeitada).
 * - complementar: só conhecimentos do inventário, todos recomendados/opcionais.
 * - melhoria: conhecimentos do inventário com algum essencial, sem lacuna (dividir, agrupar, mover, ajustar
 *   base ou fronteira de algo já coberto). Não bloqueia.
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
    const novos = p.conhecimentos.filter((k) => !prioridade.has(k))
    let classe: ClasseProposta
    let bloqueio: PropostaClassificada['bloqueio'] = null
    let motivo: string
    if (marcos.length || lacunas.length) {
      classe = 'bloqueante'
      bloqueio = 'lacuna'
      motivo = [marcos.length ? `marco ${marcos.join(', ')} sem unidade que o realize` : '', lacunas.length ? `${lacunas.join(', ')} sem cobertura ou com dependência não satisfeita` : ''].filter(Boolean).join('; ')
    } else if (!p.conhecimentos.length || novos.length) {
      classe = 'bloqueante'
      bloqueio = 'triagem'
      motivo = `${novos.length ? `conhecimento fora do inventário (${novos.join(', ')})` : 'conhecimento sem ID no inventário'}: prioridade desconhecida, pode ser lacuna essencial — triagem humana`
    } else if (p.conhecimentos.every((k) => prioridade.get(k) !== 'essencial')) {
      classe = 'complementar'
      motivo = 'só conhecimentos recomendados/opcionais do inventário; não impede a composição'
    } else {
      classe = 'melhoria'
      motivo = 'ajuste de algo já coberto pela fase; não impede a composição'
    }
    return { chave: `${parte.sha.slice(0, 16)}:${indice}`, faseId: contrato.id, parteId: parte.id, parteUid: parte.uid, indice, tipo: p.tipo, conhecimentos: p.conhecimentos, descricao: p.descricao, justificativa: p.justificativa, classe, bloqueio, motivo }
  })
}

/**
 * Bloqueia a composição automática:
 * - lacuna sem "resolvida" (mapa editado e aprovado, ou lacuna aceita). Rejeitar mantém a lacuna: a saída é
 *   regenerar a fase;
 * - triagem sem decisão (resolvida ou rejeitada: rejeitar um conhecimento novo não deixa lacuna na fase).
 * Melhorias e complementares nunca bloqueiam.
 */
export const bloqueiaComposicao = (p: PropostaClassificada): boolean =>
  p.classe === 'bloqueante' && (p.bloqueio === 'triagem' ? !p.decisao : p.decisao?.decisao !== 'resolvida')
