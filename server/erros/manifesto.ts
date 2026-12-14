import { definirModuloServidor } from '../manifesto'
import { registrarContrato } from '../contratos'
import { contratoErros } from '../../shared/contratos/erros'
import { jobPeriodico } from '../jobs'
import { manterLimitesDosErros, registrarFalhaDoFront } from './registro'

/**
 * Erros em runtime (Fase 7.1, docs/operacao/erros-em-runtime.md): o canal do front e o job que mantém os limites
 * da pasta de logs mesmo sem erro novo (retenção de 14 dias, 50 MB). Nada aqui chama IA nem cria issue: isso é a
 * skill /analisar-logs, sempre manual.
 */
export const JOB_RETENCAO = jobPeriodico('erros.retencao', 'Limites da pasta de logs de erro (retenção, tamanho)', 60_000, 24 * 3600_000, async () => {
  manterLimitesDosErros()
})

export const manifesto = definirModuloServidor({
  id: 'erros',
  contratos: [contratoErros],
  registrarRpc: (handle) =>
    registrarContrato(handle, contratoErros, {
      registrar: (f) => registrarFalhaDoFront(f)
    }),
  jobs: [JOB_RETENCAO],
  migracoes: [],
  apiPublica: 'server/erros/publico.ts'
})
