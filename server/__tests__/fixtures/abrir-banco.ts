// Processo filho dos testes de trava/encerramento: abre o banco de RICKOS_DATA_DIR (sempre temporário: o test
// runner marca o filho com NODE_TEST_CONTEXT) e, conforme o modo, segura aberto ou fecha.
//   segurar      abre, grava uma linha e espera SIGTERM/SIGINT (encerramento controlado pelo servidor real não entra aqui)
//   abrir-e-sair abre, grava e fecha
import { closeDb, getDb, saveDb } from '../../database/db'

const modo = process.argv[2] ?? 'abrir-e-sair'
getDb()
  .then((db) => {
    db.run('CREATE TABLE IF NOT EXISTS fixture_trava (v TEXT)')
    db.run('INSERT INTO fixture_trava (v) VALUES (?)', [`pid ${process.pid}`])
    saveDb()
    process.stdout.write('ABERTO\n')
    if (modo === 'segurar') {
      const fim = (): void => {
        closeDb()
        process.exit(0)
      }
      process.on('SIGTERM', fim)
      process.on('SIGINT', fim)
      setInterval(() => undefined, 60_000)
    } else {
      closeDb()
      process.exit(0)
    }
  })
  .catch((e: Error) => {
    process.stdout.write(`ERRO ${e.message}\n`)
    process.exit(3)
  })
