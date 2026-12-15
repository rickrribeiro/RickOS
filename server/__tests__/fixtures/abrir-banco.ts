// Processo filho dos testes de trava/encerramento: abre o banco de RICKOS_DATA_DIR (sempre temporário: o test
// runner marca o filho com NODE_TEST_CONTEXT) e, conforme o modo, segura aberto ou fecha.
//   segurar      abre, grava uma linha e espera SIGTERM/SIGINT (encerramento controlado pelo servidor real não entra aqui)
//   abrir-e-sair abre, grava e fecha
//   martelar     abre e grava sem parar (para kill -9 no meio de gravações)
import { closeDb, getDb, saveDb } from '../../database/db'

const modo = process.argv[2] ?? 'abrir-e-sair'
getDb()
  .then((db) => {
    db.run('CREATE TABLE IF NOT EXISTS fixture_trava (v TEXT)')
    db.run('INSERT INTO fixture_trava (v) VALUES (?)', [`pid ${process.pid}`])
    saveDb()
    process.stdout.write('ABERTO\n')
    if (modo === 'martelar') {
      let i = 0
      const passo = (): void => {
        for (let k = 0; k < 20; k++) {
          db.run('INSERT INTO fixture_trava (v) VALUES (?)', [`linha ${i++} ${'x'.repeat(200)}`])
          saveDb()
        }
        process.stdout.write(`OK ${i + 1}\n`) // linhas confirmadas até aqui (a inicial + as do laço)
        setImmediate(passo)
      }
      passo()
    } else if (modo === 'segurar') {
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
