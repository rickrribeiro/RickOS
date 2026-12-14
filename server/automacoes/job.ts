import { emUnidade } from '../database/autocommit'
import type { JobDeModulo } from '../manifesto'

/**
 * Job periódico do módulo (manifesto → `startScheduler`): primeiro tick depois de `primeiroMs`, depois a cada
 * `intervaloMs`. Garantias, testadas em __tests__/jobs.test.ts:
 *  - iniciar de novo com o job ligado não cria um segundo agendamento (devolve o mesmo desligar);
 *  - um tick não começa enquanto o anterior roda (sem execução dupla);
 *  - desligar cancela os timers e nenhum tick novo começa (o que já rodava termina; não há como cancelar a IA);
 *  - erro no tick (inclusive persistência interrompida / fail-stop e erro síncrono, como portas não ligadas) é
 *    registrado e não derruba o processo.
 */
export function jobPeriodico(id: string, descricao: string, primeiroMs: number, intervaloMs: number, tick: () => Promise<void>): JobDeModulo & { rodando(): boolean } {
  let desligar: (() => void) | null = null
  let emCurso = false
  return {
    id,
    descricao,
    rodando: () => emCurso,
    iniciar() {
      if (desligar) return desligar
      let ligado = true
      const executar = (): void => {
        if (!ligado || emCurso) return
        emCurso = true
        // erro SÍNCRONO do tick (ex.: portas não ligadas, lido antes da 1ª promessa) também vira rejeição: sem isso
        // ele escapava do callback do timer como exceção não tratada
        void Promise.resolve()
          .then(() => emUnidade(id, tick))
          .catch((e) => console.error(`[${id}]`, e instanceof Error ? e.message : e))
          .finally(() => {
            emCurso = false
          })
      }
      const primeiro = setTimeout(executar, primeiroMs)
      const repeticao = setInterval(executar, intervaloMs)
      desligar = () => {
        ligado = false
        clearTimeout(primeiro)
        clearInterval(repeticao)
        desligar = null
      }
      return desligar
    }
  }
}
