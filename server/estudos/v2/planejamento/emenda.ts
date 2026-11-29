import { contratoDaFase, ehUltimaFase, marcosDoMapa } from './mapa'
import { validarExpansao } from './expansao'
import type { EmendaFase, ExpansaoFase, MapaPlanner, Problema } from './tipos'

/**
 * Emenda versionada de fase (sem IA). Aplica um ajuste aprovado sobre uma versão EXATA da expansão e devolve
 * a expansão resultante, que vira uma parte NOVA (origem `edicao`, `basedOnUid` = base): a parte-base continua
 * imutável e arquivada. Forma restrita, para não virar edição curricular genérica:
 * - só INSERE workshops, em posição declarada (`depoisDe`) e antes das atividades declaradas (`antesDe`);
 *   posição é ordem de apresentação, não pré-requisito formal;
 * - o workshop não ensina nem apresenta conhecimento: aplica e retoma o que a fase ensina ou recebe;
 * - não altera unidades existentes, entregas, conhecimentos ensinados nem o contrato da fase;
 * - `vinculos`: vínculo formal de ordem de estudo, explícito, de uma unidade desta fase com uma unidade de fase
 *   ANTERIOR (a composição o resolve para IDs globais). Não muda o contrato nem bloqueia ninguém no runtime;
 * - a expansão resultante passa pela MESMA validação da fase, contra o contrato atual, sem erro novo;
 * - a emenda fica registrada na própria expansão (`emendas`) e, na composição, no manifesto.
 */
export function aplicarEmenda(m: MapaPlanner, base: ExpansaoFase, e: EmendaFase): { expansao: ExpansaoFase | null; problemas: Problema[] } {
  const P: Problema[] = []
  const erro = (regra: string, onde: string, mensagem: string): void => void P.push({ nivel: 'erro', regra, onde, mensagem })
  const posFase = new Map(m.fases.map((f, i) => [f.id, i]))
  if (!posFase.has(e.faseId)) erro('fase-inexistente', '/faseId', `fase inexistente no mapa: ${e.faseId}`)
  if (base.faseId !== e.faseId) erro('fase-divergente', '/faseId', `a emenda é da ${e.faseId}, a expansão é da ${base.faseId}`)
  if (!e.id?.trim()) erro('id-vazio', '/id', 'emenda sem ID')
  if ((base.emendas ?? []).some((x) => x.id === e.id)) erro('emenda-ja-aplicada', '/id', `a emenda ${e.id} já está nesta expansão`)
  if (!e.achados?.length || !e.motivo?.trim()) erro('sem-motivo', '/', 'a emenda precisa declarar os achados e o motivo')
  if (!(e.insercoes?.length || e.vinculos?.length)) erro('emenda-vazia', '/', 'a emenda não insere unidade nem declara vínculo')
  if (P.length) return { expansao: null, problemas: P }

  const unidades = [...base.unidades]
  const existentes = new Set(base.unidades.map((u) => u.id))
  e.insercoes.forEach((ins, i) => {
    const onde = `/insercoes/${i}`
    const u = ins.unidade
    if (u.tipo !== 'workshop') erro('insercao-nao-workshop', onde, `${u.id}: a emenda só insere workshops`)
    if (u.conhecimentos.ensina.length || u.conhecimentos.apresenta.length) erro('insercao-ensina', onde, `${u.id}: workshop inserido não ensina nem apresenta conhecimento novo`)
    if (unidades.some((x) => x.id === u.id)) erro('id-local-repetido', onde, `${u.id} já existe na fase`)
    const pos = unidades.findIndex((x) => x.id === ins.depoisDe)
    if (pos < 0) return erro('posicao-inexistente', onde, `depoisDe ${ins.depoisDe} não existe na fase`)
    for (const a of ins.antesDe) {
      if (!existentes.has(a)) erro('posicao-inexistente', onde, `antesDe ${a} não é unidade original da fase`)
      else if (unidades.findIndex((x) => x.id === a) <= pos) erro('posicao-incoerente', onde, `${u.id} entraria depois de ${a}, que deveria vir depois dele`)
    }
    unidades.splice(pos + 1, 0, u)
  })
  e.vinculos.forEach((v, i) => {
    const onde = `/vinculos/${i}`
    if (!unidades.some((x) => x.id === v.unidade)) erro('vinculo-unidade-inexistente', onde, `${v.unidade} não existe na ${e.faseId}`)
    if ((posFase.get(v.requer.fase) ?? Infinity) >= (posFase.get(e.faseId) ?? -1)) erro('vinculo-nao-anterior', onde, `${v.requer.fase} não é anterior à ${e.faseId}`)
    if (!v.motivo?.trim()) erro('sem-motivo', onde, 'vínculo sem motivo')
  })
  if (P.length) return { expansao: null, problemas: P }

  const expansao: ExpansaoFase = { ...base, unidades, emendas: [...(base.emendas ?? []), e] }
  const validar = (x: ExpansaoFase): Problema[] => validarExpansao(x, contratoDaFase(m, e.faseId), m.inventario, marcosDoMapa(m), ehUltimaFase(m, e.faseId)).problemas
  // compara sem o caminho: a inserção desloca os índices das unidades seguintes
  const chave = (p: Problema): string => `${p.nivel}|${p.regra}|${p.mensagem}`
  const antes = new Set(validar(base).map(chave))
  const novos = validar(expansao).filter((p) => !antes.has(chave(p)))
  for (const p of novos) P.push({ ...p, onde: `/expansao${p.onde}` })
  return { expansao: P.some((p) => p.nivel === 'erro') ? null : expansao, problemas: P }
}
