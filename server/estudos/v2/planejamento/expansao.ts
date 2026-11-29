import { incompatibilidadesComCurriculo } from './projecao'
import type { ContratoDaFase, ExpansaoFase, Problema, UnidadePlanejada } from './tipos'

/**
 * Validação determinística de uma fase expandida (phase-designer.v1, proposto) e cobertura DERIVADA dos
 * vínculos das unidades. A saída do designer não declara cobertura: vínculos são a única fonte de
 * verdade. A cobertura é curricular (o que o currículo prevê), nunca aprendizagem demonstrada.
 *
 * Responsabilidades de uma unidade sobre o inventário:
 * - ensina: ensino explícito (só conhecimentos desta fase);
 * - retoma: revisita algo previsto antes (ensinado/aplicado em unidade anterior desta fase, ou recebido);
 * - apresenta: antecipação contextual, sem ensinar nem exigir domínio;
 * - aplica: exercício. Para um conhecimento de tratamento `aplicar`, a primeira aplicação basta, desde que
 *   a base dele já esteja prevista (não se exige ensinar a capacidade integradora como mecanismo isolado).
 *   Para um conhecimento de tratamento `aprofundar`, aplicar exige ensino anterior ou na mesma unidade.
 */
export type { CoberturaDerivada } from './tipos'
import type { CoberturaDerivada } from './tipos'

export interface ValidacaoExpansao {
  ok: boolean
  problemas: Problema[]
  cobertura: CoberturaDerivada
}

const NOTA = 'Cobertura curricular derivada dos vínculos das unidades: o que o currículo prevê ensinar, aplicar ou apresentar. Não é aprendizagem demonstrada.'

export function validarExpansao(s: ExpansaoFase, c: ContratoDaFase, inventario: { id: string; prioridade?: string; nome?: string }[], marcosDoMapa: { id: string; fase: string }[] = [], ultimaFase = false): ValidacaoExpansao {
  const P: Problema[] = []
  const add = (nivel: Problema['nivel'], regra: string, onde: string, mensagem: string): void => void P.push({ nivel, regra, onde, mensagem })
  const deps: CoberturaDerivada['dependenciasNaoSatisfeitas'] = []
  const dep = (unidade: string, conhecimento: string, motivo: string, regra: string): void => {
    deps.push({ unidade, conhecimento, motivo })
    add('erro', regra, `/unidades/${unidade}`, `${unidade}: ${motivo}`)
  }

  if (s.faseId !== c.id) add('erro', 'fase-errada', '/faseId', `faseId ${s.faseId} ≠ ${c.id}`)
  const daFase = new Map(c.entrega.map((k) => [k.id, k]))
  const recebidos = new Set(c.recebe.map((k) => k.id))
  const existe = new Set(inventario.map((k) => k.id))
  const reservado = new Map(c.reservadoParaDepois.map((r) => [r.conhecimento, r.fase]))
  const compsFase = new Set(c.competencias.map((k) => k.id))
  const prioridadeDe = new Map(inventario.map((k) => [k.id, k.prioridade ?? 'essencial']))
  const marcos = new Map(c.marcosPraticos.map((m) => [m.id, m]))
  const faseDoMarco = new Map(marcosDoMapa.map((m) => [m.id, m.fase]))
  const realizacao = new Map<string, string[]>()

  const pos = new Map<string, number>()
  s.unidades.forEach((u, i) => {
    if (pos.has(u.id)) add('erro', 'id-duplicado', `/unidades/${i}`, `ID de unidade repetido: ${u.id}`)
    else pos.set(u.id, i)
  })

  const ensinadoAte = new Set<string>()
  const aplicadoAte = new Set<string>()
  const porK = { ensino: new Map<string, string[]>(), aplicacao: new Map<string, string[]>(), apresentacao: new Map<string, string[]>(), retomada: new Map<string, string[]>() }
  const marca = (m: Map<string, string[]>, k: string, u: string): void => void m.set(k, [...(m.get(k) ?? []), u])
  const aulaEnsinou = new Set<string>()

  s.unidades.forEach((u: UnidadePlanejada, i) => {
    const onde = `/unidades/${i}`
    const v = u.conhecimentos
    // compatibilidade com o contrato curricular, pela mesma projeção da composição (falha aqui, não só ao compor)
    for (const x of incompatibilidadesComCurriculo(u, inventario, ['unidades', i])) add(x.nivel, x.regra, x.caminho, `${x.mensagem} (contrato curricular)`)
    for (const r of u.preRequisitos) {
      if (!pos.has(r)) add('erro', 'pre-requisito-inexistente', onde, `${u.id} depende de ${r}, inexistente nesta fase`)
      else if (pos.get(r)! >= i) add('erro', 'pre-requisito-posterior', onde, `${u.id} depende de ${r}, que não é anterior`)
      else if (u.prioridade === 'essencial' && s.unidades[pos.get(r)!].prioridade === 'opcional') add('erro', 'essencial-depende-de-opcional', onde, `${u.id} (essencial) depende de ${r} (opcional)`)
    }
    for (const k of u.competencias) if (!compsFase.has(k)) add('aviso', 'competencia-fora-da-fase', onde, `${u.id} usa ${k}, que não é competência desta fase`)
    for (const k of [...v.ensina, ...v.retoma, ...v.apresenta, ...v.aplica, ...u.requisitosDeOutrasFases]) if (!existe.has(k)) add('erro', 'conhecimento-inexistente', onde, `${u.id} referencia conhecimento inexistente ${k}`)

    // combinações incoerentes na mesma unidade
    const inter = (a: string[], b: string[]): string[] => a.filter((x) => b.includes(x))
    for (const k of inter(v.ensina, v.retoma)) add('erro', 'ensina-e-retoma', onde, `${u.id} ensina e retoma ${k} ao mesmo tempo`)
    for (const k of inter(v.apresenta, [...v.ensina, ...v.retoma, ...v.aplica])) add('erro', 'apresenta-e-trata', onde, `${u.id} apresenta ${k} e também o ensina, retoma ou aplica`)

    for (const k of v.ensina) {
      if (!daFase.has(k)) {
        const motivo = reservado.has(k) ? `reservado à fase ${reservado.get(k)}` : recebidos.has(k) ? 'recebido de fase anterior' : 'de outra fase'
        add('erro', 'ensina-fora-da-fase', onde, `${u.id} ensina ${k}, ${motivo}`)
        continue
      }
      if (u.tipo !== 'aula' && daFase.get(k)!.prioridade === 'essencial' && !aulaEnsinou.has(k)) add('erro', 'workshop-introduz-essencial', onde, `${u.id} (${u.tipo}) introduz ${k}, essencial, sem aula anterior que o ensine`)
      if (u.tipo === 'aula') aulaEnsinou.add(k)
      marca(porK.ensino, k, u.id)
    }

    const recebidoDeclarado = (k: string, papel: string): void => {
      if (recebidos.has(k) && !u.requisitosDeOutrasFases.includes(k)) dep(u.id, k, `${papel} ${k}, recebido de outra fase, sem declará-lo em requisitosDeOutrasFases`, 'requisito-nao-declarado')
    }
    for (const k of v.retoma) {
      if (reservado.has(k)) add('erro', 'retoma-reservado', onde, `${u.id} retoma ${k}, reservado à fase ${reservado.get(k)}`)
      else if (recebidos.has(k)) recebidoDeclarado(k, 'retoma')
      else if (!ensinadoAte.has(k) && !aplicadoAte.has(k)) dep(u.id, k, `retoma ${k} sem unidade anterior que o ensine ou aplique`, 'retoma-sem-previsao')
      marca(porK.retomada, k, u.id)
    }

    for (const k of v.aplica) {
      const kf = daFase.get(k)
      if (recebidos.has(k)) recebidoDeclarado(k, 'aplica')
      else if (!kf) add('erro', 'aplica-fora-da-fase', onde, `${u.id} aplica ${k}, que não é desta fase nem recebido`)
      else if (kf.tratamento === 'aplicar') {
        for (const b of kf.base) {
          const disponivel = ensinadoAte.has(b) || aplicadoAte.has(b) || v.ensina.includes(b) || (recebidos.has(b) && u.requisitosDeOutrasFases.includes(b)) || (recebidos.has(b) && s.unidades.slice(0, i).some((x) => x.requisitosDeOutrasFases.includes(b)))
          if (!disponivel) dep(u.id, k, `aplica ${k} antes da base ${b} estar prevista`, 'base-nao-prevista')
        }
      } else if (kf.tratamento === 'aprofundar' && !ensinadoAte.has(k) && !v.ensina.includes(k)) dep(u.id, k, `aplica ${k} (aprofundar) sem ensino anterior ou nesta unidade`, 'aplica-sem-ensino')
      else if (kf.tratamento === 'apresentar') add('aviso', 'aplica-apresentado', onde, `${u.id} aplica ${k}, cujo tratamento esperado é apenas apresentar`)
      marca(porK.aplicacao, k, u.id)
    }

    for (const k of v.apresenta) marca(porK.apresentacao, k, u.id)
    // marcos práticos realizados (previsão): IDs do contrato desta fase, com os conhecimentos já previstos
    const disponivelAqui = (k: string): boolean => ensinadoAte.has(k) || aplicadoAte.has(k) || v.ensina.includes(k) || v.aplica.includes(k) || (recebidos.has(k) && (u.requisitosDeOutrasFases.includes(k) || s.unidades.slice(0, i).some((x) => x.requisitosDeOutrasFases.includes(k))))
    for (const id of u.marcos ?? []) {
      const m = marcos.get(id)
      if (!m) {
        add('erro', faseDoMarco.has(id) ? 'marco-de-outra-fase' : 'marco-inexistente', onde, `${u.id} realiza ${id}, ${faseDoMarco.has(id) ? `marco da fase ${faseDoMarco.get(id)}` : 'inexistente no mapa'}`)
        continue
      }
      for (const k of m.integra) if (!disponivelAqui(k)) dep(u.id, k, `realiza ${id}, que integra ${k}, ainda não previsto`, 'marco-sem-base')
      realizacao.set(id, [...(realizacao.get(id) ?? []), u.id])
    }
    // prioridade: o essencial não depende do dispensável
    if (u.prioridade === 'essencial') for (const k of u.requisitosDeOutrasFases) if (prioridadeDe.has(k) && prioridadeDe.get(k) !== 'essencial') add('erro', 'essencial-requer-dispensavel', onde, `${u.id} é essencial, mas requer ${k} (${prioridadeDe.get(k)}): reveja a prioridade ou a dependência`)
    for (const k of u.requisitosDeOutrasFases) if (!recebidos.has(k)) dep(u.id, k, `requisito de outra fase ${k} não consta do que a fase recebe`, 'requisito-nao-recebido')
    if (![...v.ensina, ...v.retoma, ...v.apresenta, ...v.aplica].length) add('aviso', 'unidade-sem-conhecimento', onde, `${u.id} não se vincula a nenhum conhecimento`)

    for (const k of v.ensina) ensinadoAte.add(k)
    for (const k of v.aplica) aplicadoAte.add(k)
  })

  // cobertura derivada, por tratamento esperado
  const naoCobertos: CoberturaDerivada['naoCobertos'] = []
  const declarados = new Map(s.naoCobertos.map((n) => [n.conhecimento, n.justificativa]))
  for (const n of s.naoCobertos) if (!daFase.has(n.conhecimento)) add('erro', 'nao-coberto-fora-da-fase', '/naoCobertos', `${n.conhecimento} declarado não coberto, mas não é desta fase`)
  for (const k of c.entrega) {
    const ensinado = (porK.ensino.get(k.id) ?? []).some((id) => s.unidades[pos.get(id)!]?.tipo === 'aula')
    const coberto = k.tratamento === 'aprofundar' ? ensinado : k.tratamento === 'aplicar' ? porK.aplicacao.has(k.id) : porK.ensino.has(k.id) || porK.apresentacao.has(k.id) || porK.aplicacao.has(k.id)
    if (coberto) {
      if (declarados.has(k.id)) add('aviso', 'nao-coberto-contraditorio', '/naoCobertos', `${k.id} declarado não coberto, mas há vínculos que o cobrem`)
      continue
    }
    naoCobertos.push({ conhecimento: k.id, prioridade: k.prioridade, tratamento: k.tratamento, declarado: declarados.has(k.id), justificativa: declarados.get(k.id) ?? null })
    const msg = `${k.id} (${k.tratamento}, ${k.prioridade}) sem ${k.tratamento === 'aprofundar' ? 'aula que o ensine' : k.tratamento === 'aplicar' ? 'unidade que o aplique' : 'unidade que o apresente'}${declarados.has(k.id) ? ' (declarado, com justificativa)' : ''}`
    add(k.prioridade === 'essencial' ? 'erro' : 'aviso', 'conhecimento-nao-coberto', '/unidades', msg)
  }

  // contrato de entrega a fases posteriores
  const vistos = new Set<string>()
  for (const e of s.entregas) {
    if (vistos.has(e.conhecimento)) add('erro', 'entrega-duplicada', '/entregas', `entrega repetida para ${e.conhecimento}`)
    vistos.add(e.conhecimento)
    const k = daFase.get(e.conhecimento)
    if (!k) {
      add('erro', 'entrega-fora-da-fase', '/entregas', `entrega de ${e.conhecimento}, que não é desta fase`)
      continue
    }
    if (!e.unidades.length) add('erro', 'entrega-vazia', '/entregas', `entrega de ${e.conhecimento} sem unidades`)
    for (const id of e.unidades) {
      const u = pos.has(id) ? s.unidades[pos.get(id)!] : null
      if (!u) add('erro', 'entrega-unidade-inexistente', '/entregas', `entrega de ${e.conhecimento} cita ${id}, inexistente`)
      else if (!u.conhecimentos.ensina.includes(e.conhecimento) && !u.conhecimentos.aplica.includes(e.conhecimento)) add('erro', 'entrega-sem-vinculo', '/entregas', `entrega de ${e.conhecimento} cita ${id}, que não o ensina nem aplica`)
    }
    if (k.tratamento === 'aprofundar' && !e.unidades.some((id) => s.unidades[pos.get(id) ?? -1]?.conhecimentos.ensina.includes(e.conhecimento))) add('erro', 'entrega-sem-ensino', '/entregas', `entrega de ${e.conhecimento} (aprofundar) sem unidade que o ensine`)
    if (k.tratamento === 'aplicar' && !e.unidades.some((id) => s.unidades[pos.get(id) ?? -1]?.conhecimentos.aplica.includes(e.conhecimento))) add('erro', 'entrega-sem-aplicacao', '/entregas', `entrega de ${e.conhecimento} (aplicar) sem unidade que o aplique`)
    if (k.prioridade === 'essencial') for (const id of e.unidades) if (s.unidades[pos.get(id) ?? -1]?.prioridade === 'opcional') add('erro', 'entrega-essencial-opcional', '/entregas', `entrega de ${e.conhecimento} (essencial) cita ${id}, unidade opcional`)
    // a base de um conhecimento a aplicar precisa estar ligada às unidades de entrega por pré-requisitos
    if (k.tratamento === 'aplicar')
      for (const id of e.unidades) {
        if (!pos.has(id)) continue
        const fecho = new Set<string>([id])
        const pilha = [id]
        while (pilha.length) for (const r of s.unidades[pos.get(pilha.pop()!)!]?.preRequisitos ?? []) if (pos.has(r) && !fecho.has(r)) fecho.add(r), pilha.push(r)
        for (const b of k.base) {
          if (!daFase.has(b)) continue
          const liga = [...fecho].some((x) => {
            const ux = s.unidades[pos.get(x)!]
            return ux.conhecimentos.ensina.includes(b) || ux.conhecimentos.aplica.includes(b)
          })
          if (!liga) add('erro', 'entrega-base-sem-dependencia', '/entregas', `entrega de ${e.conhecimento} cita ${id}, cujos pré-requisitos não chegam a nenhuma unidade que preveja a base ${b}`)
        }
      }
  }
  // o contrato de entrega serve às fases POSTERIORES (é o que o Phase Designer é instruído a preencher): na última
  // fase não há quem o exija, então a ausência não é problema. Quem consome sem entrega é barrado na composição.
  if (!ultimaFase)
    for (const k of c.entrega)
      if (k.tratamento !== 'apresentar' && !vistos.has(k.id) && !naoCobertos.some((n) => n.conhecimento === k.id)) add(k.prioridade === 'essencial' ? 'erro' : 'aviso', 'entrega-ausente', '/entregas', `${k.id} coberto sem contrato de entrega para fases posteriores`)

  for (const m of c.marcosPraticos)
    if (!realizacao.has(m.id)) {
      const proposta = s.propostasDeRevisaoDoMapa.some((x) => `${x.descricao} ${x.justificativa}`.includes(m.id))
      add(proposta ? 'aviso' : 'erro', 'marco-nao-realizado', '/unidades', `marco ${m.id} sem unidade que o realize${proposta ? ' (há proposta de revisão do mapa)' : ''}`)
    }

  const lista = (m: Map<string, string[]>): { conhecimento: string; unidades: string[] }[] => [...m].map(([conhecimento, unidades]) => ({ conhecimento, unidades }))
  return {
    ok: !P.some((p) => p.nivel === 'erro'),
    problemas: P,
    cobertura: { nota: NOTA, ensino: lista(porK.ensino), aplicacao: lista(porK.aplicacao), apresentacao: lista(porK.apresentacao), retomada: lista(porK.retomada), marcos: [...realizacao].map(([marco, unidades]) => ({ marco, unidades })), naoCobertos, dependenciasNaoSatisfeitas: deps }
  }
}
