import './exigirRuntimeNoBoot' // primeiro: recusa um Node fora da faixa antes de carregar o resto
import { startServer } from './index'
import { getConfig } from './config'

// Standalone entry: `npm run dev:web` (tsx) and `npm start` (built dist-server/main.js).
startServer()
  .then(({ url, close }) => {
    const cfg = getConfig()
    console.log(`[rickOS] servidor em ${url} (dados: ${cfg.dataDir}${cfg.token ? ', com token' : ''})`)
    let stopping = false
    const shutdown = (sinal: string): void => {
      if (stopping) return // segundo sinal não reinicia o encerramento (sem loop)
      stopping = true
      console.log(`[rickOS] ${sinal}: encerrando (agendador, requisições, gravação final, trava)…`)
      // rede de segurança: nunca fica vivo sem a porta (ver close() em index.ts). Saída 1 = resultado da
      // gravação final não confirmado; o arquivo tem o último estado gravado.
      setTimeout(() => {
        console.error('[rickOS] encerramento passou de 8 s; saindo sem confirmar a gravação final.')
        process.exit(1)
      }, 8000).unref()
      close().then(
        () => process.exit(0),
        (e: unknown) => {
          console.error('[rickOS] encerramento com falha de persistência:', e instanceof Error ? e.message : e)
          process.exit(1)
        }
      )
    }
    process.on('SIGINT', () => shutdown('SIGINT'))
    process.on('SIGTERM', () => shutdown('SIGTERM'))
  })
  .catch((e) => {
    console.error('[rickOS] falha ao iniciar o servidor:', e instanceof Error ? e.message : e)
    process.exit(1)
  })
