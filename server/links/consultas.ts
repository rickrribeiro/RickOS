/**
 * L8 — contratos de consulta DETERMINÍSTICOS sobre os Links, para o Jarvis (ou outro consumidor) usar quando ele tiver
 * ferramentas. Hoje o Jarvis só envia um pedido livre ao Claude CLI, sem chamadas de ferramenta; por isso estes
 * contratos ficam disponíveis no canal `links:consulta` e a integração conversacional fica para uma fase do Jarvis.
 * Saída compacta e sem notas: título, domínio, URL redigida, finalidade e o essencial de cada consulta.
 */
import { tt } from '../i18n'
import type { FiltrosLinks, LimiaresRadar, LinkV2 } from '../../shared/links/tipos'
import { listarColecoes } from './colecoes'
import { all, ler, listar, listarCategorias, listarTags } from './repo'
import { listarFila, paraHoje, radar } from './rotina'
import { listarSessoes } from './sessoes'

export interface LinkCompacto {
  id: number
  titulo: string
  dominio: string | null
  url: string
  finalidade: string
  resumo: string | null
}
const compacto = (l: LinkV2): LinkCompacto => ({ id: l.id, titulo: l.title, dominio: l.domain, url: l.urlExibicao, finalidade: l.purpose, resumo: l.resumo?.summary ?? null })

export type Consulta =
  | { tipo: 'buscar'; texto?: string; categoria?: string; tag?: string; projeto?: string; limite?: number }
  | { tipo: 'recorrentes'; hoje: string }
  | { tipo: 'fila' }
  | { tipo: 'esquecidos'; hoje: string; limiares?: Partial<LimiaresRadar> }
  | { tipo: 'colecoes' }
  | { tipo: 'sessoes' }

export async function consultar(c: Consulta): Promise<unknown> {
  switch (c?.tipo) {
    case 'buscar': {
      const f: FiltrosLinks = { termo: c.texto }
      if (c.categoria) f.categoriaId = (await listarCategorias()).find((x) => x.name.toLowerCase() === c.categoria!.toLowerCase())?.id ?? -1
      if (c.tag) f.tagIds = [(await listarTags()).find((x) => x.name.toLowerCase() === c.tag!.toLowerCase())?.id ?? -1]
      if (c.projeto) f.projetoId = (await ler((db) => all<{ id: number }>(db, 'SELECT id FROM projects WHERE lower(name) = lower(?)', [c.projeto!])))[0]?.id ?? -1
      return (await listar(f, 'recentes', Math.min(c.limite ?? 20, 100))).itens.map(compacto)
    }
    case 'recorrentes':
      return (await paraHoje(c.hoje)).map((i) => ({ ...compacto(i.link), pendente: i.pendente, proxima: i.proxima }))
    case 'fila':
      return (await listarFila()).map((l) => ({ ...compacto(l), intencao: l.consumeIntent, estado: l.consumeState }))
    case 'esquecidos':
      return (await radar(c.hoje, c.limiares)).filter((g) => g.regra !== 'recorrencia').map((g) => ({ regra: g.regra, total: g.total, itens: g.itens.slice(0, 10).map(compacto) }))
    case 'colecoes':
      return (await listarColecoes()).map((x) => ({ id: x.id, nome: x.name, descricao: x.description, links: x.count, favorita: x.favorite }))
    case 'sessoes':
      return (await listarSessoes()).map((s) => ({ id: s.id, nome: s.name, nota: s.note, capturadaEm: s.capturedAt, itens: s.itens }))
    default:
      throw new Error(tt('links.erro.dadosInvalidos'))
  }
}
