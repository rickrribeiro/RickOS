import { definirChamada, ex } from '../definicao'
import { ALT_CLAUDE } from '../padroes'

/**
 * Estudos → LABORATÓRIO de qualidade pedagógica (só desenvolvimento, `npm run estudos:lab`).
 * Repassa ao motor um prompt já montado pelo laboratório: o prompt de PRODUÇÃO capturado do fluxo
 * real (estudos.masterclass/aula/pacoteNo) ou um prompt EXPERIMENTAL versionado em
 * server/estudos/lab/prompts/. Roda sempre num banco temporário; nunca toca os dados reais.
 * Motor, modelo, effort, ambiente (native/custom) e contrato são escolhidos por execução.
 * Usado em: server/estudos/lab/executar.ts.
 */
export const estudosLaboratorio = definirChamada<{ prompt: string }>({
  id: 'estudos.laboratorio',
  modulo: 'estudos',
  tipo: 'executa',
  motor: 'codex',
  modelo: { padrao: '' },
  effort: null,
  alternativas: ALT_CLAUDE,
  arquivo: 'estudos/laboratorio.ts + server/estudos/lab/prompts/',
  usadoEm: 'server/estudos/lab/executar.ts',
  template: '{{prompt}}',
  preparar: (p) => ({ prompt: p.prompt }),
  exemplo: { prompt: ex('prompt de produção capturado ou prompt experimental do laboratório') }
})
