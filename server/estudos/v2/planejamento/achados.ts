import type { Revisao } from '../contrato'
import type { Manifesto } from './compor'

/**
 * Associação DETERMINÍSTICA dos achados do Reviewer (currículo composto) aos artefatos do plano, pelo
 * manifesto de composição:
 * - unidade: `unidadesAfetadas` (IDs definitivos) → fase e ID local da expansão;
 * - conhecimento: os K que essas unidades ensinam, aplicam, retomam ou apresentam;
 * - mapa global: achado sem unidade resolvida, de categoria estrutural (calibração, cobertura,
 *   dependência, progressão, viabilidade, escolha reservada) ou que atravessa várias fases.
 * Serve para orientar a correção hierárquica (regenerar a fase, revisar o mapa) — não corrige nada.
 * Unidade que não está no manifesto (ex.: versão editada à mão depois) fica marcada como tal.
 */
export type { AchadoAssociado } from './tipos'
import type { AchadoAssociado } from './tipos'

/** categorias do curriculum-reviewer.v1 que dizem respeito ao desenho global (mapa); as demais são de unidade */
const ESTRUTURAIS = new Set(['calibracao', 'cobertura', 'dependencia', 'progressao', 'viabilidade', 'escolha_reservada'])

export function associarAchados(r: Revisao, m: Manifesto): AchadoAssociado[] {
  return r.achados.map((a) => {
    const unidades = a.unidadesAfetadas.map((u) => ({ unidade: u, fase: m.unidades[u]?.fase ?? null, idLocal: m.unidades[u]?.idLocal ?? null }))
    const fora = unidades.filter((u) => !u.fase).map((u) => u.unidade)
    const fases = [...new Set(unidades.map((u) => u.fase).filter((x): x is string => !!x))]
    const conhecimentos = [
      ...new Set(
        a.unidadesAfetadas.flatMap((u) => {
          const k = m.unidades[u]?.conhecimentos
          return k ? [...k.ensina, ...k.aplica, ...k.retoma, ...k.apresenta] : []
        })
      )
    ].sort()
    const mapa = !fases.length || fases.length > 1 || ESTRUTURAIS.has(a.categoria)
    return {
      id: a.id,
      categoria: a.categoria,
      severidade: a.severidade,
      unidades,
      fases,
      conhecimentos,
      mapa,
      foraDoManifesto: fora,
      encaminhamento: mapa ? 'revisar-mapa' : fora.length ? 'editar-unidade' : 'regenerar-fase'
    }
  })
}
