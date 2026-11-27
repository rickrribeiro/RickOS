import { definirChamada } from '../../definicao'
import { corpoDoPrompt, exemploExterno, prepararExterno, PERFIL_V2_SOL, type DadosV2 } from './base'

/**
 * Estudos v2 → Initial Calibration V1 externo (antes do currículo): `planejar` decide se o briefing
 * basta ou propõe 1–5 sondas curtas; `interpretar` lê as respostas literais e devolve o ponto de
 * partida (amostras e declarações limitadas, nunca domínio). O resultado é proposta: só vira versão
 * do perfil depois da confirmação do estudante.
 * Template: prompt externo `initial-calibration.v1` (shared/prompts/estudos/v2/externos.gerado.ts), sem alteração.
 * Usado em: server/estudos/v2/executor.ts (pedidos de server/estudos/v2/calibracao.ts).
 */
export const estudosV2Calibracao = definirChamada<DadosV2>({
  id: 'estudos.v2.calibracao',
  modulo: 'estudos',
  tipo: 'executa',
  motor: 'codex',
  modelo: PERFIL_V2_SOL.modelo,
  effort: PERFIL_V2_SOL.effort,
  arquivo: 'estudos/v2/calibracao.ts + estudos/v2/externos.gerado.ts',
  usadoEm: 'server/estudos/v2/executor.ts (pedidos de server/estudos/v2/calibracao.ts)',
  template: corpoDoPrompt('initial-calibration.v1'),
  preparar: (d) => prepararExterno('initial-calibration.v1', d),
  exemplo: exemploExterno('initial-calibration.v1')
})
