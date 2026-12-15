#!/usr/bin/env node
/**
 * Prepara um release do rickOS a partir de uma revisão commitada, numa pasta isolada (nada do checkout de
 * trabalho, nada de arquivos não commitados, nada de node_modules compartilhado).
 *
 *   node scripts/stable/preparar.mjs --destino <pasta de releases> [--rev <commit|branch>] [--offline]
 *
 * Passos: git archive da revisão → pasta temporária → npm ci → build web + servidor → release novo em
 * <destino>/<versão>-<commit>-<data> com dist/, dist-server/, bin/rickos-stable, build-info.json, SHA256SUMS e
 * node_modules PRÓPRIO só de produção (npm ci --omit=dev). O release fica somente leitura. Nada é promovido
 * aqui (ver promover.mjs) e nenhuma tag é criada.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { argumentos, executar, rodar, sair } from './comum.mjs'

executar(() => {
const o = argumentos()
if (!o.destino || !path.isAbsolute(o.destino)) sair('uso: preparar.mjs --destino <pasta absoluta de releases> [--rev HEAD]', 2)
const rev = o.rev || 'HEAD'
// o build roda com o Node que vai rodar o release: fora de engines.node o npm ci (engine-strict) já recusaria
const [maj, min] = process.versions.node.split('.').map(Number)
if (maj !== 24 || min < 15) sair(`preparar.mjs precisa do Node 24 (>=24.15), o mesmo do release; este é ${process.version} (${process.execPath})`)
const repo = rodar('git', ['rev-parse', '--show-toplevel'], { capturar: true })
const commit = rodar('git', ['-C', repo, 'rev-parse', '--verify', `${rev}^{commit}`], { capturar: true })
if (rev === 'HEAD' && rodar('git', ['-C', repo, 'status', '--porcelain', '--untracked-files=no'], { capturar: true }))
  console.warn('[release] aviso: há mudanças não commitadas no checkout; elas NÃO entram (o release usa só o commit)')

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-release-'))
const src = path.join(tmp, 'src')
fs.mkdirSync(src)
let ok = false
let rel = null
try {
  // 1. código exatamente da revisão
  const tar = path.join(tmp, 'src.tar')
  rodar('git', ['-C', repo, 'archive', '--format=tar', '-o', tar, commit])
  rodar('tar', ['-xf', tar, '-C', src])
  // 2. dependências e build isolados (scripts de instalação desligados: o build não precisa do Electron)
  const npmFlags = ['--ignore-scripts', '--no-audit', '--no-fund', ...(o.offline ? ['--offline'] : [])]
  rodar('npm', ['ci', ...npmFlags], { cwd: src })
  rodar('npm', ['run', 'build:web'], { cwd: src })
  const pacote = JSON.parse(fs.readFileSync(path.join(src, 'package.json'), 'utf8'))
  const versao = pacote.version
  // nível de schema e o conjunto de migrações por módulo do build (promover/rollback conferem o conjunto do banco)
  const lido = JSON.parse(
    rodar(
      process.execPath,
      [
        '--import',
        'tsx',
        '-e',
        "Promise.all([import('./server/database/db'), import('./server/database/migracoesDeModulos')]).then(async ([d, m]) => { await d.prepararMigracoesDeModulos(); console.log(JSON.stringify({ schema: d.versaoAlvo(), versaoLegada: d.VERSAO_LEGADA, migracoes: m.migracoesDeModulos().map((x) => ({ chave: x.chave, checksum: x.checksum, deps: x.deps })) })) })"
      ],
      { cwd: src, capturar: true, env: { ...process.env, RICKOS_ENV: 'development', RICKOS_DATA_DIR: path.join(tmp, 'sem-dados') } }
    ).split('\n').pop()
  )
  const { schema, versaoLegada, migracoes } = lido
  if (!Number.isInteger(schema) || schema < 1 || schema !== versaoLegada + migracoes.length) sair('não foi possível ler a versão de schema do build')

  // 3. monta o release
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '')
  const id = `${versao}-${commit.slice(0, 10)}-${stamp}`
  fs.mkdirSync(o.destino, { recursive: true, mode: 0o700 })
  rel = path.join(o.destino, id)
  fs.mkdirSync(rel, { mode: 0o755 })
  for (const f of ['dist', 'dist-server', 'package.json', 'package-lock.json']) fs.cpSync(path.join(src, f), path.join(rel, f), { recursive: true })
  // scripts da Central de Decisões: o servidor os copia para <dados>/hooks ao ativar (server/decisoes/credenciais.ts
  // procura em <release>/scripts/decisoes). São Node puro, sem dependências.
  fs.mkdirSync(path.join(rel, 'scripts', 'decisoes'), { recursive: true })
  for (const s of ['rickos-observacao.mjs', 'rickos-decisoes.mjs']) fs.copyFileSync(path.join(src, 'scripts', 'decisoes', s), path.join(rel, 'scripts', 'decisoes', s))
  fs.mkdirSync(path.join(rel, 'bin'))
  fs.copyFileSync(path.join(src, 'scripts', 'stable', 'rickos-stable.sh'), path.join(rel, 'bin', 'rickos-stable'))
  fs.chmodSync(path.join(rel, 'bin', 'rickos-stable'), 0o755)
  rodar('npm', ['ci', '--omit=dev', ...npmFlags], { cwd: rel })
  // runtime do build: o lançador e o servidor recusam rodar este release com outro ABI (server/runtime.ts)
  const info = { formato: 1, origem: 'release', versao, commit, construidoEm: new Date().toISOString(), schema, versaoLegada, migracoes, node: process.version, modules: process.versions.modules, sqlite: process.versions.sqlite ?? null, engines: pacote.engines?.node ?? null }
  fs.writeFileSync(path.join(rel, 'build-info.json'), JSON.stringify(info, null, 2) + '\n')
  // 4. checksums de tudo (para conferir depois que nada mudou) e somente leitura
  const linhas = []
  const andar = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) andar(p)
      else if (e.isFile()) linhas.push(`${crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')}  ${path.relative(rel, p)}`)
    }
  }
  andar(rel)
  fs.writeFileSync(path.join(rel, 'SHA256SUMS'), linhas.join('\n') + '\n')
  rodar('chmod', ['-R', 'a-w', rel])
  ok = true
  console.log(`\nrelease pronto: ${rel}\n  versão ${versao} · commit ${commit.slice(0, 10)} · schema ${schema}\n  próximo passo: node scripts/stable/promover.mjs --instalacao <instalação> --release ${rel}`)
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
  if (!ok && rel && fs.existsSync(rel)) {
    rodar('chmod', ['-R', 'u+w', rel])
    fs.rmSync(rel, { recursive: true, force: true }) // nunca deixa release parcial no destino
  }
}
})
