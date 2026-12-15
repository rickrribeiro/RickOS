import { canal, definirContrato, retorno, v } from './contratos/rpc'
import type { Trip, TripDocument } from './viagens'

/**
 * Contrato público de Viagens: `trips:*` e `tripDocs:*` (implementação: server/viagens/rpc.ts; cliente:
 * window.api.trips/tripDocs). Nomes, ordem dos argumentos e retornos são os dos canais legados. Status e moeda
 * continuam texto livre (a interface usa planned/done e o código da moeda): nada gravado passa a ser recusado por
 * valor, só por tamanho. Hospedagens (`stays:*`) seguem no adaptador legado.
 */
const LOCAL = 500
const DATA = 32
const CURTO = 64
const leitura = { sensibilidade: 'pessoal', efeitos: [], aprovacaoHumana: false, duracaoTipicaMs: 50, conteudo: 'proprio' } as const
const escrita = { sensibilidade: 'pessoal', efeitos: ['banco'], reversivel: 'sim', aprovacaoHumana: false, duracaoTipicaMs: 50, conteudo: 'proprio' } as const
const exclusao = { ...escrita, reversivel: 'nao', aprovacaoHumana: true } as const

const CAMPOS = [v.anulavel(v.texto(LOCAL)), v.texto(LOCAL), v.anulavel(v.texto(DATA)), v.anulavel(v.texto(DATA)), v.anulavel(v.numero()), v.texto(CURTO), v.texto(CURTO)] as const

export const contratoTrips = definirContrato('trips', {
  getAll: canal({ tipo: 'consulta', args: [], retorno: retorno<Trip[]>(), agente: leitura, descricao: 'Viagens, as sem data por último.' }),
  create: canal({ tipo: 'comando', args: [...CAMPOS], retorno: retorno<Trip>(), agente: escrita, descricao: 'Cria uma viagem (origem, destino, datas, orçamento, moeda, status).' }),
  update: canal({ tipo: 'comando', args: [v.id(), ...CAMPOS], retorno: retorno<void>(), agente: escrita, descricao: 'Edita uma viagem.' }),
  delete: canal({ tipo: 'comando', args: [v.id()], retorno: retorno<void>(), agente: exclusao, descricao: 'Exclui a viagem com o checklist de documentos e o que depende dela (monitores de passagens).' })
})

export const contratoTripDocs = definirContrato('tripDocs', {
  get: canal({ tipo: 'consulta', args: [v.id()], retorno: retorno<TripDocument[]>(), agente: leitura, descricao: 'Checklist de documentos de uma viagem.' }),
  set: canal({ tipo: 'comando', args: [v.id(), v.texto(LOCAL), v.inteiro(0, 1)], retorno: retorno<void>(), agente: escrita, descricao: 'Marca ou desmarca um item do checklist (1 = feito).' })
})
