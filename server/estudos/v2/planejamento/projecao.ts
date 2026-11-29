import { problemasDeCamposDaUnidade, type Unidade } from '../contrato'
import type { UnidadePlanejada } from './tipos'

/**
 * Projeção de uma unidade do planejamento (phase-designer.v1) na unidade do contrato curricular
 * (curriculum-architect.v1): remove os campos que o currículo não comporta (eles ficam no manifesto) e
 * adapta a única divergência conhecida entre os dois contratos, que estão congelados.
 *
 * Divergência: o Phase Designer diz que workshop integra conhecimento já ensinado, sem mecanismo novo, e manda
 * usar [] em lista sem conteúdo. Por isso um workshop pode vir com `conceitos` vazio. O contrato curricular exige
 * `conceitos` em toda unidade ("a ensinar ou consolidar"). Adaptação DETERMINÍSTICA, só para workshop com
 * `conceitos` vazio:
 * - os conceitos a consolidar são os NOMES, no inventário do mapa aprovado, dos conhecimentos que a própria
 *   unidade declara em `aplica` e depois em `retoma`;
 * - a ordem é a da declaração, sem repetição (por ID e por nome);
 * - IDs fora do inventário são ignorados. Nada é inventado e nenhum conhecimento novo entra;
 * - lista já preenchida nunca é tocada;
 * - sem conhecimento válido não há derivação, e a regra do contrato continua falhando.
 * Os IDs usados ficam em `derivacao` (proveniência, no manifesto). A expansão original não é alterada.
 */
export interface DerivacaoConceitos {
  campo: 'conceitos'
  regra: 'workshop-consolida-aplica-retoma'
  conhecimentos: string[]
}

export interface UnidadeProjetada {
  /** unidade no contrato curricular, ainda com os IDs locais da fase (id e preRequisitos) */
  unidade: Unidade
  derivacao: DerivacaoConceitos | null
}

export function projetarUnidade(u: UnidadePlanejada, inventario: readonly { id: string; nome?: string }[]): UnidadeProjetada {
  const { conhecimentos, requisitosDeOutrasFases: _r, marcos: _m, pratica: _p, ...base } = u
  const unidade = { ...(base as Unidade) }
  if (u.tipo !== 'workshop' || (u.conceitos?.length ?? 0) > 0) return { unidade, derivacao: null }
  const nomes = new Map(inventario.filter((k) => typeof k.nome === 'string' && k.nome.trim()).map((k) => [k.id, k.nome!.trim()]))
  const ids: string[] = []
  const conceitos: string[] = []
  for (const k of [...(conhecimentos?.aplica ?? []), ...(conhecimentos?.retoma ?? [])]) {
    const nome = nomes.get(k)
    if (!nome || ids.includes(k) || conceitos.includes(nome)) continue
    ids.push(k)
    conceitos.push(nome)
  }
  if (!ids.length) return { unidade, derivacao: null }
  return { unidade: { ...unidade, conceitos }, derivacao: { campo: 'conceitos', regra: 'workshop-consolida-aplica-retoma', conhecimentos: ids } }
}

/** Compatibilidade de uma unidade planejada com o contrato curricular, pela MESMA projeção usada na composição. */
export function incompatibilidadesComCurriculo(u: UnidadePlanejada, inventario: readonly { id: string; nome?: string }[], caminho: (string | number)[]): ReturnType<typeof problemasDeCamposDaUnidade> {
  return problemasDeCamposDaUnidade(projetarUnidade(u, inventario).unidade, caminho)
}
