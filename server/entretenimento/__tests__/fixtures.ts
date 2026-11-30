/** Fixtures dos testes puros do Entretenimento (não é um arquivo de teste). */
import type { Franquia, ObraResumo } from '../../../shared/entretenimento'

let seq = 0
export const obra = (o: Partial<ObraResumo>): ObraResumo => ({
  id: ++seq,
  franquiaId: null,
  tipo: 'anime',
  titulo: 'X',
  titulosAlternativos: [],
  ano: null,
  generos: [],
  autor: null,
  status: 'quero',
  statusExterno: 'desconhecido',
  nota: null,
  favorito: false,
  prioridade: 0,
  monitorar: true,
  interesseContinuacao: false,
  linkContinuar: null,
  notas: null,
  capa: null,
  idsExternos: {},
  radarVerificadoEm: null,
  radarDesfecho: null,
  criadoEm: '2026-01-01T00:00:00Z',
  atualizadoEm: '2026-01-01T00:00:00Z',
  franquiaTitulo: null,
  ciclo: null,
  ciclos: 0,
  ultimoLancado: null,
  proximoAnunciado: null,
  ultimaAtividadeEm: null,
  ultimoConsumoEm: null,
  emDia: 'desconhecido',
  novidades: 0,
  ...o
})
export const franquia = (f: Partial<Franquia>): Franquia => ({ id: ++seq, titulo: 'F', titulosAlternativos: [], notas: null, favorito: false, capa: null, criadoEm: '2026-01-01', atualizadoEm: '2026-01-01', ...f })
