// Recusa de pasta de dados gerenciada por sincronizador (iCloud Drive, Mesa e Documentos no iCloud, File Provider,
// Dropbox/Google Drive/OneDrive). Só caminhos sintéticos em pasta temporária; nada de pasta real do usuário.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import { setConfig } from '../config'
import * as dbm from '../database/db'
import { caminhoCanonico, detectarPastaSincronizada, exigirPastaNaoSincronizada, type AmbienteDeDeteccao } from '../database/pastaSincronizada'

const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-sincronizada-')))
const home = path.join(raiz, 'casa')
const criar = (rel: string): string => {
  const p = path.join(home, rel)
  fs.mkdirSync(p, { recursive: true })
  return p
}
const mac = (extra: Partial<AmbienteDeDeteccao> = {}): AmbienteDeDeteccao => ({
  plataforma: 'darwin',
  home,
  env: {},
  realpath: (p) => fs.realpathSync(p),
  atributos: () => [],
  icloudMesaDocumentos: () => false,
  ...extra
})
after(() => dbm.closeDb())

describe('pasta sincronizada · detecção', () => {
  it('iCloud Drive e File Provider pelo caminho', () => {
    const icloud = criar('Library/Mobile Documents/com~apple~CloudDocs/rickos')
    const dropbox = criar('Library/CloudStorage/Dropbox/dados')
    assert.equal(detectarPastaSincronizada(icloud, mac())?.sincronizador, 'iCloud Drive')
    assert.match(detectarPastaSincronizada(dropbox, mac())!.sincronizador, /File Provider/)
  })

  it('pastas clássicas, inclusive com sufixo ("OneDrive - Empresa", "Dropbox (Pessoal)")', () => {
    for (const [rel, nome] of [['Dropbox/x', 'Dropbox'], ['OneDrive - Empresa Sintética/x', 'OneDrive'], ['Dropbox (Pessoal)/x', 'Dropbox'], ['Google Drive/x', 'Google Drive']]) {
      assert.equal(detectarPastaSincronizada(criar(rel), mac())?.sincronizador, nome, rel)
    }
  })

  it('link simbólico para dentro do iCloud é resolvido (caminho canônico)', () => {
    const alvo = criar('Library/Mobile Documents/com~apple~CloudDocs/escondido')
    const link = path.join(home, 'parece-local')
    fs.symlinkSync(alvo, link)
    assert.equal(detectarPastaSincronizada(link, mac())?.sincronizador, 'iCloud Drive')
    assert.equal(detectarPastaSincronizada(path.join(link, 'ainda-nao-existe', 'dados'), mac())?.sincronizador, 'iCloud Drive', 'subpasta que ainda não existe')
  })

  it('maiúsculas diferentes e ".." no caminho não escapam (macOS)', () => {
    criar('Library/Mobile Documents/com~apple~CloudDocs/a')
    const torto = path.join(home, 'library', 'MOBILE DOCUMENTS', 'com~apple~CloudDocs', 'a', '..', 'b')
    assert.equal(detectarPastaSincronizada(torto, mac())?.sincronizador, 'iCloud Drive')
  })

  it('Mesa e Documentos no iCloud: só quando o recurso está ligado', () => {
    const doc = criar('Documents/rickos')
    assert.equal(detectarPastaSincronizada(doc, mac()), null)
    assert.match(detectarPastaSincronizada(doc, mac({ icloudMesaDocumentos: () => true }))!.sincronizador, /Mesa e Documentos/)
  })

  it('qualquer ancestral com atributo de File Provider', () => {
    const pasta = criar('Sincronizado/Projeto/dados')
    const gerenciada = path.join(home, 'Sincronizado')
    const amb = mac({ atributos: (p) => (p === gerenciada ? ['com.apple.file-provider-domain-id'] : ['com.apple.quarantine']) })
    assert.match(detectarPastaSincronizada(pasta, amb)!.motivo, /provedor de arquivos/)
  })

  it('Windows: %OneDrive% e variantes, sem diferenciar maiúsculas', () => {
    const win: AmbienteDeDeteccao = { ...mac(), plataforma: 'win32', home: 'C:\\Users\\sintetico', env: { OneDriveCommercial: 'C:\\Users\\sintetico\\OneDrive - Empresa' }, realpath: (p) => p }
    assert.equal(detectarPastaSincronizada('c:\\users\\sintetico\\onedrive - empresa\\rickos', win)?.sincronizador, 'OneDrive')
    assert.equal(detectarPastaSincronizada('C:\\Users\\sintetico\\AppData\\Roaming\\time-tracker', win), null)
  })

  it('pastas locais comuns passam (padrão do app, temporárias)', () => {
    assert.equal(detectarPastaSincronizada(criar('Library/Application Support/time-tracker'), mac()), null)
    assert.equal(detectarPastaSincronizada(criar('Projetos/rickos-dados'), mac()), null)
    assert.equal(detectarPastaSincronizada(raiz, mac()), null)
  })

  it('caminho canônico de algo que não existe usa o primeiro ancestral existente', () => {
    assert.equal(caminhoCanonico(path.join(raiz, 'nao', 'existe'), (p) => fs.realpathSync(p)), path.join(raiz, 'nao', 'existe'))
  })

  it('a mensagem diz o que fazer', () => {
    assert.throws(() => exigirPastaNaoSincronizada(criar('Library/CloudStorage/GoogleDrive-sintetico/x'), mac()), /Mova a pasta de dados para fora/)
  })
})

describe('pasta sincronizada · abertura real do banco', () => {
  it('o motor nativo recusa abrir dentro do iCloud Drive (HOME sintético) e não cria o banco', { skip: process.platform === 'win32' || dbm.motorDoBanco() !== 'nativo' }, async () => {
    const casa = path.join(raiz, 'casa-abertura')
    const dados = path.join(casa, 'Library', 'Mobile Documents', 'com~apple~CloudDocs', 'rickos')
    fs.mkdirSync(dados, { recursive: true })
    const homeAntes = process.env.HOME
    process.env.HOME = casa
    try {
      dbm.closeDb()
      setConfig({ dataDir: dados })
      await assert.rejects(dbm.getDb(), /iCloud Drive/)
      assert.ok(!fs.existsSync(path.join(dados, 'timetracker.db')), 'nenhum banco criado')
      assert.ok(!fs.existsSync(path.join(dados, 'timetracker.db-wal')))
    } finally {
      process.env.HOME = homeAntes
      dbm.closeDb()
    }
  })
})
