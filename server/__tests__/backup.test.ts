// Backup e recuperação (server/backup/): inventário, captura consistente, contrato com o restic (SIMULADO,
// fixtures/restic-falso.mjs), falhas e o exercício de recuperação ponta a ponta numa instalação sintética.
// Nada aqui toca dados reais: pastas temporárias, credenciais fictícias, senha de teste gerada na hora.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import initSqlJs from 'sql.js'
import { setConfig } from '../config'
import * as dbm from '../database/db'
import { inventariar } from '../backup/inventario'
import { capturar, ErroDeCaptura, verificarRestaurado } from '../backup/captura'
import { ambienteRestic, ErroRestic, inicializar, restaurar, sanitizar, snapshots, type ConfigRestic } from '../backup/restic'
import { backupAgendadoSeDevido, executarBackup, lerEstado, type ConfigBackup } from '../backup/servico'
import { CREDENCIAL_FICTICIA, montarInstalacao, type InstalacaoSintetica } from './fixtures/instalacao-sintetica'

const FALSO = path.join(__dirname, 'fixtures', 'restic-falso.mjs')
const sha = (b: Uint8Array): string => crypto.createHash('sha256').update(b).digest('hex')
let base = ''
let inst: InstalacaoSintetica
let restic: ConfigRestic
let config: ConfigBackup

const injetar = (falha: string | null): void => {
  const f = path.join(restic.repositorio, '.falha')
  if (falha) fs.writeFileSync(f, falha)
  else fs.rmSync(f, { force: true })
}

function decifrar(valor: string, chaveBase64: string): string {
  const raw = Buffer.from(valor.slice('aes:'.length), 'base64')
  const d = crypto.createDecipheriv('aes-256-gcm', Buffer.from(chaveBase64.trim(), 'base64'), raw.subarray(0, 12))
  d.setAuthTag(raw.subarray(12, 28))
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8')
}

before(async () => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-backup-')))
  inst = await montarInstalacao(path.join(base, 'instalacao'))
  const senha = path.join(base, 'senha-do-teste')
  fs.writeFileSync(senha, crypto.randomBytes(24).toString('base64'), { mode: 0o600 })
  restic = { binario: FALSO, repositorio: path.join(base, 'repositorio'), senha: { tipo: 'arquivo', caminho: senha }, limiteMs: 30_000 }
  config = { formato: 1, ativo: true, restic, intervaloHoras: 24, retencao: { diarios: 7, semanais: 4, mensais: 12, automatica: false }, staging: path.join(base, 'staging') }
  fs.mkdirSync(config.staging!, { mode: 0o700 })
  await inicializar(restic)
})
after(() => {
  dbm.closeDb()
  fs.rmSync(base, { recursive: true, force: true })
})

describe('inventário', () => {
  it('inclui o essencial, exclui só por regra explícita e não segue links', () => {
    const itens = inventariar(inst.dir)
    const por = new Map(itens.map((i) => [i.caminho, i]))
    for (const c of ['timetracker.db', 'secret.key', inst.anexo.caminho, inst.capa, 'estudos/repo/caderno.md', 'estudos/v2/estado.json', 'snapshots/timetracker_2026-01-01.sqlite', 'pre-migracao-v52-v53-20260101-000000.db', 'Local Storage/leveldb/000003.log'])
      assert.equal(por.get(c)?.incluir, true, `deveria incluir ${c}`)
    assert.ok(itens.some((i) => i.caminho.startsWith('estudos/repo/.git/') && i.incluir), 'o .git do repositório de Estudos entra')
    for (const c of ['access.key', 'sessions.json', 'hooks', 'chatgpt', 'logs', 'estudos/preview-1', 'Cache', 'Cookies', 'timetracker.db.lock'])
      if (por.has(c)) assert.equal(por.get(c)!.incluir, false, `deveria excluir ${c}`)
    // .tmp não é excluído pela extensão
    assert.equal(por.get('anotacao-solta.tmp')?.incluir, true)
    assert.equal(por.get('anotacao-solta.tmp')?.categoria, 'nao-classificado')
    assert.equal(por.get('estudos/anexos/rascunho.tmp')?.incluir, true)
    const link = por.get('atalho-anexos')!
    assert.equal(link.tipo, 'link')
    assert.equal(link.incluir, false)
  })
})

describe('captura', () => {
  it('link simbólico para fora da pasta de dados recusa a captura (sem decisão explícita)', async () => {
    const externo = fs.mkdtempSync(path.join(base, 'externo-'))
    fs.symlinkSync(externo, path.join(inst.dir, 'link-externo'))
    try {
      await assert.rejects(capturar({ raiz: inst.dir, staging: fs.mkdtempSync(path.join(base, 'st-')), id: 'x', capturarBanco: dbm.capturarBancoPara, identidade: { versao: 't', commit: null, origem: 'teste', ambiente: 'test' } }), (e: Error) => e instanceof ErroDeCaptura && /link/.test(e.message))
    } finally {
      fs.unlinkSync(path.join(inst.dir, 'link-externo'))
    }
  })

  it('operação Git em andamento no repositório de Estudos recusa a captura', async () => {
    const lock = path.join(inst.dir, 'estudos', 'repo', '.git', 'index.lock')
    fs.writeFileSync(lock, '')
    try {
      await assert.rejects(capturar({ raiz: inst.dir, staging: fs.mkdtempSync(path.join(base, 'st-')), id: 'x', capturarBanco: dbm.capturarBancoPara, identidade: { versao: 't', commit: null, origem: 'teste', ambiente: 'test' } }), /index\.lock/)
    } finally {
      fs.unlinkSync(lock)
    }
  })

  it('o banco capturado tem todo o estado confirmado, mesmo o que não está no arquivo principal (sql.js: memória; nativo: WAL)', async () => {
    const db = await dbm.getDb()
    db.run("INSERT OR REPLACE INTO settings (key, value) VALUES ('marca_captura', 'so-em-memoria')") // sem saveDb
    const SQL = await initSqlJs()
    // o arquivo principal sozinho (o que uma cópia ingênua levaria) ainda não tem a marca
    const soPrincipal = new SQL.Database(fs.readFileSync(path.join(inst.dir, 'timetracker.db')))
    let noPrincipal: unknown[] = []
    try {
      noPrincipal = soPrincipal.exec("SELECT value FROM settings WHERE key = 'marca_captura'")
    } catch {
      /* nativo: o arquivo principal pode nem ter as tabelas ainda (tudo no WAL) */
    }
    assert.equal(noPrincipal.length, 0)
    soPrincipal.close()
    const st = fs.mkdtempSync(path.join(base, 'st-'))
    const m = await capturar({ raiz: inst.dir, staging: st, id: 'mem', capturarBanco: dbm.capturarBancoPara, identidade: { versao: 't', commit: null, origem: 'teste', ambiente: 'test' } })
    assert.ok(!fs.existsSync(path.join(st, 'dados', 'timetracker.db-wal')), 'nem -wal nem -shm vão para o backup')
    // a cópia é autossuficiente: o motor anterior (só o arquivo, sem WAL) lê tudo
    const d = new SQL.Database(fs.readFileSync(path.join(st, 'dados', 'timetracker.db')))
    assert.equal(d.exec("SELECT value FROM settings WHERE key = 'marca_captura'")[0].values[0][0], 'so-em-memoria')
    d.close()
    assert.ok(m.schema && m.schema > 0)
    assert.ok(m.componentes.find((c) => c.caminho === inst.anexo.caminho)?.sha256 === inst.anexo.sha256)
    const r = await verificarRestaurado(st)
    assert.deepEqual(r.problemas, [])
  })
})

describe('restic: contrato', () => {
  it('a senha nunca vai para argumentos nem para RESTIC_PASSWORD', () => {
    const env = ambienteRestic(restic)
    assert.equal(env.RESTIC_PASSWORD, undefined)
    assert.equal(env.RESTIC_PASSWORD_FILE, (restic.senha as { caminho: string }).caminho)
    const kc = ambienteRestic({ ...restic, senha: { tipo: 'keychain', servico: 'rickos-backup', conta: 'teste' } })
    assert.match(kc.RESTIC_PASSWORD_COMMAND!, /^\/usr\/bin\/security find-generic-password -s rickos-backup -a teste -w$/)
    assert.throws(() => ambienteRestic({ ...restic, senha: { tipo: 'keychain', servico: 'x; rm -rf ~', conta: 'a' } }), ErroRestic)
  })

  it('arquivo de senha legível por outros é recusado', () => {
    const frouxo = path.join(base, 'senha-frouxa')
    fs.writeFileSync(frouxo, 'x', { mode: 0o644 })
    assert.throws(() => ambienteRestic({ ...restic, senha: { tipo: 'arquivo', caminho: frouxo } }), /chmod 600/)
  })

  it('erros sanitizados: sem caminho do repositório nem segredo', () => {
    const t = sanitizar(`Fatal: open ${restic.repositorio}/config: password=abc123`, restic)
    assert.ok(!t.includes(restic.repositorio))
    assert.ok(!t.includes('abc123'))
  })
})

describe('backup completo e recuperação (restic simulado)', () => {
  it('backup → restore em pasta nova → arquivos, banco, relacionamentos, anexos e credencial cifrada íntegros', async () => {
    const r = await executarBackup('manual', { config })
    assert.equal(r.tentativa.ok, true, r.tentativa.erro)
    assert.ok(r.tentativa.snapshot)
    assert.equal(fs.readdirSync(config.staging!).length, 0, 'o staging foi removido')
    const estado = lerEstado()
    assert.equal(estado.ultimoSucesso?.snapshot, r.tentativa.snapshot)
    assert.ok(!JSON.stringify(estado).includes(base), 'o estado não guarda caminhos')

    // recuperação: só restic + manifesto (sem o banco do rickOS aberto)
    const alvo = path.join(base, 'recuperado')
    const [snap] = await snapshots(restic, ['rickos'])
    await restaurar(restic, snap.id, alvo)
    const manifesto = fs.readdirSync(alvo, { recursive: true }).map(String).find((p) => p.endsWith('MANIFESTO.json'))!
    const pasta = path.join(alvo, path.dirname(manifesto))
    const v = await verificarRestaurado(pasta)
    assert.deepEqual(v.problemas, [])
    const dados = path.join(pasta, 'dados')
    // anexo idêntico e relacionamento banco → anexo íntegro
    assert.equal(sha(fs.readFileSync(path.join(dados, inst.anexo.caminho))), inst.anexo.sha256)
    const SQL = await initSqlJs()
    const d = new SQL.Database(fs.readFileSync(path.join(dados, 'timetracker.db')))
    const [tag, anexo] = d.exec('SELECT t.name, s.anexo FROM sintetico_relacionado s JOIN tags t ON t.id = s.tagId')[0].values[0] as string[]
    assert.equal(tag, 'Projeto Sintético')
    assert.ok(fs.existsSync(path.join(dados, 'estudos', anexo)))
    // credencial cifrada legível com a secret.key restaurada
    const cifrada = d.exec('SELECT value FROM settings WHERE key = ?', [CREDENCIAL_FICTICIA.chave])[0].values[0][0] as string
    d.close()
    assert.equal(decifrar(cifrada, fs.readFileSync(path.join(dados, 'secret.key'), 'utf8')), CREDENCIAL_FICTICIA.valor)
    // repositório de Estudos com o commit local
    assert.ok(fs.existsSync(path.join(dados, 'estudos', 'repo', '.git', 'HEAD')))
    // nada de sessão, credencial recadastrável, log ou cache
    for (const fora of ['access.key', 'sessions.json', 'hooks', 'chatgpt', 'logs', 'Cache', 'Cookies', 'timetracker.db.lock']) assert.equal(fs.existsSync(path.join(dados, fora)), false, fora)
    // a pasta restaurada abre como pasta de dados do rickOS (schema compatível, trava, quick_check)
    dbm.closeDb()
    setConfig({ dataDir: dados })
    const aberto = await dbm.getDb()
    assert.equal(aberto.exec("SELECT name FROM tags WHERE name = 'Projeto Sintético'")[0].values.length, 1)
    dbm.closeDb()
    setConfig({ dataDir: inst.dir })
  })

  it('backup corrompido: um byte trocado num anexo restaurado é detectado', async () => {
    const alvo = path.join(base, 'recuperado-corrompido')
    const [snap] = await snapshots(restic, ['rickos'])
    await restaurar(restic, snap.id, alvo)
    const manifesto = fs.readdirSync(alvo, { recursive: true }).map(String).find((p) => p.endsWith('MANIFESTO.json'))!
    const pasta = path.join(alvo, path.dirname(manifesto))
    const anexo = path.join(pasta, 'dados', inst.anexo.caminho)
    const b = fs.readFileSync(anexo)
    b[10] ^= 0xff
    fs.writeFileSync(anexo, b)
    fs.unlinkSync(path.join(pasta, 'dados', 'secret.key'))
    const v = await verificarRestaurado(pasta)
    assert.equal(v.ok, false)
    assert.ok(v.problemas.some((p) => p.includes(inst.anexo.caminho)))
    assert.ok(v.problemas.some((p) => p.includes('secret.key')))
  })

  it('senha errada: falha registrada, sanitizada, sem snapshot e com staging limpo', async () => {
    const errada = path.join(base, 'senha-errada')
    fs.writeFileSync(errada, 'outra-senha', { mode: 0o600 })
    const r = await executarBackup('manual', { config: { ...config, restic: { ...restic, senha: { tipo: 'arquivo', caminho: errada } } } })
    assert.equal(r.tentativa.ok, false)
    assert.match(r.tentativa.erro!, /código 12/)
    assert.ok(!r.tentativa.erro!.includes(base))
    assert.equal(fs.readdirSync(config.staging!).length, 0)
    assert.equal(lerEstado().ultimaTentativa?.ok, false)
    assert.ok(lerEstado().ultimoSucesso?.ok, 'o último sucesso continua registrado')
  })

  it('repositório inexistente (destino indisponível): falha clara e o app segue', async () => {
    const r = await executarBackup('manual', { config: { ...config, restic: { ...restic, repositorio: path.join(base, 'nao-existe') } } })
    assert.equal(r.tentativa.ok, false)
    assert.match(r.tentativa.erro!, /código 10/)
    assert.ok(!r.tentativa.erro!.includes(base))
    await dbm.getDb() // o banco continua utilizável
  })

  for (const [falha, esperado] of [
    ['backup', /no space left/],
    ['resumo', /sem informar o snapshot/],
    ['contagem', /esperado era/],
    ['sumir', /não aparece no repositório/]
  ] as const) {
    it(`falha do destino (${falha}) nunca é registrada como sucesso`, async () => {
      injetar(falha)
      try {
        const r = await executarBackup('manual', { config })
        assert.equal(r.tentativa.ok, false)
        assert.match(r.tentativa.erro!, esperado)
      } finally {
        injetar(null)
      }
    })
  }

  it('tempo limite: o restic travado é interrompido e a falha registrada', async () => {
    injetar('lento')
    try {
      const r = await executarBackup('manual', { config: { ...config, restic: { ...restic, limiteMs: 500 } } })
      assert.equal(r.tentativa.ok, false)
      assert.match(r.tentativa.erro!, /tempo limite/)
    } finally {
      injetar(null)
    }
  })

  it('restic ausente: falha clara', async () => {
    const r = await executarBackup('manual', { config: { ...config, restic: { ...restic, binario: path.join(base, 'sem-restic') } } })
    assert.equal(r.tentativa.ok, false)
    assert.match(r.tentativa.erro!, /não encontrado/)
  })

  it('dois backups ao mesmo tempo: o segundo é recusado', async () => {
    const [a, b] = await Promise.all([executarBackup('manual', { config }), executarBackup('manual', { config })])
    assert.equal([a, b].filter((x) => x.tentativa.ok).length, 1)
    assert.ok([a, b].some((x) => /em andamento/.test(x.tentativa.erro ?? '')))
  })

  it('agendado: não repete antes do intervalo nem em laço após falha', async () => {
    fs.mkdirSync(path.join(inst.dir, 'backup'), { recursive: true })
    fs.writeFileSync(path.join(inst.dir, 'backup', 'config.json'), JSON.stringify(config), { mode: 0o600 })
    const ok = await executarBackup('manual', { config })
    assert.equal(ok.tentativa.ok, true)
    assert.equal(await backupAgendadoSeDevido(), null, 'sucesso recente: nada a fazer')
    const depois = Date.parse(ok.tentativa.quando) + 25 * 3600_000
    injetar('backup')
    try {
      const f = await backupAgendadoSeDevido(depois)
      assert.equal(f?.tentativa.ok, false)
      const quandoFalhou = Date.parse(lerEstado().ultimaTentativa!.quando)
      assert.equal(await backupAgendadoSeDevido(quandoFalhou + 10 * 60_000), null, 'não repete em menos de 1 h')
    } finally {
      injetar(null)
      fs.rmSync(path.join(inst.dir, 'backup', 'config.json'))
    }
  })

  it('retenção nunca remove snapshots marcados para preservar (pré-migração/pré-operação)', async () => {
    const pre = await executarBackup('pre-atualizacao', { config })
    assert.equal(pre.tentativa.ok, true)
    const { aplicarRetencao } = await import('../backup/restic')
    await aplicarRetencao(restic, { diarios: 0, semanais: 0, mensais: 0 })
    const restantes = await snapshots(restic, ['rickos'])
    assert.ok(restantes.some((s) => s.tags?.includes('preservar')))
    assert.ok(restantes.length >= 1)
  })
})
