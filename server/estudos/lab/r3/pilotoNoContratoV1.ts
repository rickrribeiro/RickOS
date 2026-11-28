import fs from 'fs'
import path from 'path'
import { validarExpansao } from '../../v2/planejamento/expansao'
import { TRATAMENTOS } from '../../v2/planejamento/mapa'
import type { ConhecimentoMapa, ContratoDaFase, ExpansaoFase, NaturezaEvidencia, Autonomia } from '../../v2/planejamento/tipos'

/**
 * Demonstração (sem IA): como o contrato phase-designer.v1 PROPOSTO representaria a saída do piloto da
 * fase HCL. Lê o piloto (nunca o altera) e grava uma CÓPIA convertida, com regras determinísticas:
 *
 * - `conhecimentos.aplica`: vem da própria cobertura declarada pelo designer (`aplicado` → aplica nas
 *   unidades declaradas); um K aplicado deixa de constar em `retoma` da mesma unidade;
 * - `base` de K26/K27 (tratamento aplicar): K26 ← o que U28 retoma (K12, K13, K14, K15, K17); K27 ← K10–K26,
 *   conforme a observação do próprio inventário ("Integra K10–K26");
 * - `entregas`: unidades que ensinam (aprofundar) ou aplicam (aplicar) cada K, a partir dos vínculos;
 * - `pratica`: ILUSTRATIVA, por palavras da atividade (o piloto não tinha o campo);
 * - `coberturaDaFase` sai (é derivada).
 *
 *   npx tsx server/estudos/lab/r3/pilotoNoContratoV1.ts --piloto <dir do piloto> --saida <dir>
 */
interface UnidadePiloto {
  id: string
  atividade: string
  conhecimentos: { ensina: string[]; retoma: string[]; apresenta: string[] }
  [k: string]: unknown
}

const BASES: Record<string, string[]> = {
  K26: ['K12', 'K13', 'K14', 'K15', 'K17'],
  K27: ['K10', 'K11', 'K12', 'K13', 'K14', 'K15', 'K16', 'K17', 'K18', 'K19', 'K20', 'K21', 'K22', 'K23', 'K24', 'K25', 'K26']
}

export function praticaIlustrativa(atividade: string): { autonomia: Autonomia; evidencia: NaturezaEvidencia } {
  const t = atividade.toLowerCase()
  const autonomia: Autonomia = /independente/.test(t) ? 'independente' : /guiada|demonstra/.test(t) ? 'guiada' : 'assistida'
  const evidencia: NaturezaEvidencia = /console real|execução real|execução local|executar|exercitar em execução/.test(t) ? 'execucao-real' : /simula/.test(t) ? 'simulacao' : /analis|revis|ler /.test(t) ? 'analise' : /explic|justific/.test(t) ? 'explicacao' : 'producao'
  return { autonomia, evidencia }
}

export function converterPiloto(fase: { faseId: string; unidades: UnidadePiloto[]; coberturaDaFase: { conhecimento: string; unidades: string[]; tratamento: string }[]; propostasDeRevisaoDoMapa: ExpansaoFase['propostasDeRevisaoDoMapa']; pendencias: string[] }, contratoPiloto: { id: string; titulo: string; resultado: string; escopo: string; limites: string; recursos?: string; entrega: Record<string, unknown>[]; recebe: Record<string, unknown>[]; reservadoParaDepois: { conhecimento: string; fase: string; motivo: string }[]; competencias: { id: string; descricao: string }[] }, inventario: { id: string; nome: string }[]): { expansao: ExpansaoFase; contrato: ContratoDaFase } {
  const aplicadoEm = new Map<string, Set<string>>()
  for (const c of fase.coberturaDaFase) if (c.tratamento === 'aplicado') for (const u of c.unidades) aplicadoEm.set(u, new Set([...(aplicadoEm.get(u) ?? []), c.conhecimento]))
  const conh = (k: Record<string, unknown>): ConhecimentoMapa => ({ id: String(k.id), nome: String(k.nome), descricao: String(k.descricao ?? ''), familia: '', natureza: (k.natureza as ConhecimentoMapa['natureza']) ?? 'conceito', competencias: (k.competencias as string[]) ?? [], fase: String(k.fase), tratamento: k.tratamento as ConhecimentoMapa['tratamento'], prioridade: (k.prioridade as ConhecimentoMapa['prioridade']) ?? 'essencial', base: BASES[String(k.id)] ?? [], observacao: String(k.observacao ?? '') })
  const contrato: ContratoDaFase = {
    id: contratoPiloto.id,
    titulo: contratoPiloto.titulo,
    resultado: contratoPiloto.resultado,
    escopo: contratoPiloto.escopo,
    limites: contratoPiloto.limites,
    recursos: contratoPiloto.recursos ?? '',
    dependeDe: [],
    tratamentos: TRATAMENTOS,
    competencias: contratoPiloto.competencias.map((c) => ({ id: c.id, descricao: c.descricao, prioridade: 'essencial', evidenciaDominio: '' })),
    entrega: contratoPiloto.entrega.map(conh),
    recebe: contratoPiloto.recebe.map(conh),
    reservadoParaDepois: contratoPiloto.reservadoParaDepois.map((r) => ({ ...r, nome: inventario.find((k) => k.id === r.conhecimento)?.nome ?? '' })),
    marcosPraticos: [],
    cenarioCumulativo: { descricao: '', incrementoDestaFase: '' }
  }
  const unidades = fase.unidades.map((u) => {
    const aplica = [...(aplicadoEm.get(u.id) ?? [])]
    return { ...u, conhecimentos: { ensina: u.conhecimentos.ensina, retoma: u.conhecimentos.retoma.filter((k) => !aplica.includes(k)), apresenta: u.conhecimentos.apresenta, aplica }, marcos: [], pratica: praticaIlustrativa(u.atividade) }
  }) as unknown as ExpansaoFase['unidades']
  const entregas = contrato.entrega
    .filter((k) => k.tratamento !== 'apresentar')
    .map((k) => ({ conhecimento: k.id, unidades: unidades.filter((u) => (k.tratamento === 'aprofundar' ? u.conhecimentos.ensina : u.conhecimentos.aplica).includes(k.id)).map((u) => u.id), garante: `[conversão] ${k.descricao}` }))
    .filter((e) => e.unidades.length)
  return { contrato, expansao: { faseId: fase.faseId, unidades, entregas, naoCobertos: [], propostasDeRevisaoDoMapa: fase.propostasDeRevisaoDoMapa, pendencias: fase.pendencias } }
}

if (require.main === module) {
  const arg = (n: string): string => {
    const i = process.argv.indexOf(n)
    return path.resolve(i >= 0 ? process.argv[i + 1] : '')
  }
  const piloto = arg('--piloto')
  const saida = arg('--saida')
  const ler = (f: string): never => JSON.parse(fs.readFileSync(path.join(piloto, f), 'utf8')) as never
  const mapa = ler('entrada/mapa-provisorio.json') as { inventario: { id: string; nome: string }[] }
  const { expansao, contrato } = converterPiloto(ler('execucao/fase.json'), ler('entrada/contrato-fase-hcl.json'), mapa.inventario)
  const v = validarExpansao(expansao, contrato, mapa.inventario)
  fs.mkdirSync(saida, { recursive: true })
  fs.writeFileSync(path.join(saida, 'fase-no-contrato-v1.json'), JSON.stringify(expansao, null, 2) + '\n')
  fs.writeFileSync(path.join(saida, 'contrato-fase-v1.json'), JSON.stringify(contrato, null, 2) + '\n')
  fs.writeFileSync(path.join(saida, 'validacao-v1.json'), JSON.stringify(v, null, 2) + '\n')
  const k = (id: string): string => JSON.stringify(v.cobertura.aplicacao.find((x) => x.conhecimento === id) ?? null)
  console.log(JSON.stringify({ ok: v.ok, erros: v.problemas.filter((p) => p.nivel === 'erro'), avisos: v.problemas.filter((p) => p.nivel === 'aviso').map((p) => p.mensagem), K26: k('K26'), K27: k('K27'), naoCobertos: v.cobertura.naoCobertos, dependenciasNaoSatisfeitas: v.cobertura.dependenciasNaoSatisfeitas }, null, 2))
}
