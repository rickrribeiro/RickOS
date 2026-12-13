// Instalação SINTÉTICA do rickOS para os testes de backup e recuperação: tudo inventado, numa pasta temporária.
// Monta o que uma pasta de dados real costuma ter (sem nenhum dado real): banco com registros relacionados,
// credencial fictícia cifrada com a secret.key, anexos, capas, repositório Git de Estudos, snapshots, cópias
// pré-migração, credenciais recadastráveis, sessões, logs, temporários, perfil legado do Electron e um link.
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { setConfig } from '../../config'
import * as dbm from '../../database/db'
import { setSetting } from '../../database/queries'
import { encodeSecret } from '../../services/secrets'

export const CREDENCIAL_FICTICIA = { chave: 'github_token', valor: 'ghp_ficticio_0000000000000000000000000000' }

export interface InstalacaoSintetica {
  dir: string
  anexo: { caminho: string; sha256: string }
  capa: string
}

export async function montarInstalacao(dir: string): Promise<InstalacaoSintetica> {
  dbm.closeDb()
  dbm.recarregarDoArquivo()
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  setConfig({ dataDir: dir })
  const db = await dbm.getDb()
  // registros relacionados (tag → tarefa → registro de tempo) e uma credencial fictícia cifrada
  db.run("INSERT INTO tags (name, color, isProductive) VALUES ('Projeto Sintético', '#123456', 1)")
  const tagId = Number(db.exec('SELECT last_insert_rowid()')[0].values[0][0])
  db.run("CREATE TABLE IF NOT EXISTS sintetico_relacionado (id INTEGER PRIMARY KEY, tagId INTEGER REFERENCES tags(id), anexo TEXT)")
  const anexoNome = `${crypto.createHash('sha256').update('anexo-sintetico').digest('hex').slice(0, 16)}.png`
  db.run('INSERT INTO sintetico_relacionado (tagId, anexo) VALUES (?, ?)', [tagId, `anexos/${anexoNome}`])
  dbm.saveDb()
  await setSetting(CREDENCIAL_FICTICIA.chave, encodeSecret(CREDENCIAL_FICTICIA.chave, CREDENCIAL_FICTICIA.valor))

  const escrever = (rel: string, conteudo: string | Buffer, modo = 0o600): void => {
    const p = path.join(dir, rel)
    fs.mkdirSync(path.dirname(p), { recursive: true, mode: 0o700 })
    fs.writeFileSync(p, conteudo, { mode: modo })
  }
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), crypto.randomBytes(2048)])
  escrever(`estudos/anexos/${anexoNome}`, png)
  escrever('entretenimento/capas/capa-sintetica.jpg', crypto.randomBytes(1024))
  escrever('estudos/v2/estado.json', '{"sintetico":true}')
  escrever('estudos/divergencias/2026-01-01.json', '{"divergencia":"sintetica"}')
  // repositório Git de Estudos com um commit local (não sincronizado)
  const repo = path.join(dir, 'estudos', 'repo')
  fs.mkdirSync(repo, { recursive: true })
  const git = (...a: string[]): void => void execFileSync('git', ['-C', repo, ...a], { stdio: 'ignore', env: { ...process.env, GIT_AUTHOR_NAME: 'Sintético', GIT_AUTHOR_EMAIL: 'sintetico@example.com', GIT_COMMITTER_NAME: 'Sintético', GIT_COMMITTER_EMAIL: 'sintetico@example.com' } })
  git('init', '-q')
  fs.writeFileSync(path.join(repo, 'caderno.md'), '# Caderno sintético\n')
  git('add', '.')
  git('commit', '-q', '-m', 'commit local sintético')
  // cópias anteriores do banco
  escrever('snapshots/timetracker_2026-01-01.sqlite', fs.readFileSync(dbm.dbFilePath()))
  escrever('pre-migracao-v52-v53-20260101-000000.db', fs.readFileSync(dbm.dbFilePath()))
  // fora do backup: recadastráveis, sessões, logs, temporários, caches do perfil legado
  escrever('access.key', 'chave-de-acesso-ficticia')
  escrever('sessions.json', '{"sessao":"ficticia"}')
  escrever('hooks/hook.key', 'hook-ficticio')
  escrever('chatgpt/estado.json', '{"login":"ficticio"}')
  escrever('logs/rickos.log', 'log sintético\n')
  escrever('estudos/preview-1/rascunho.md', 'prévia')
  escrever('Cache/data_0', 'cache')
  escrever('Cookies', 'cookie-ficticio')
  escrever('Local Storage/leveldb/000003.log', 'rascunho-sintetico-do-perfil-legado')
  // arquivos que NÃO podem sumir só pela extensão
  escrever('anotacao-solta.tmp', 'arquivo do usuário com extensão .tmp')
  escrever('estudos/anexos/rascunho.tmp', 'anexo com extensão .tmp')
  // link interno (aceito; não seguido)
  fs.symlinkSync('estudos/anexos', path.join(dir, 'atalho-anexos'))
  return { dir, anexo: { caminho: `estudos/anexos/${anexoNome}`, sha256: crypto.createHash('sha256').update(png).digest('hex') }, capa: 'entretenimento/capas/capa-sintetica.jpg' }
}
