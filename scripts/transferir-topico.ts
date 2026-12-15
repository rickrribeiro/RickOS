/**
 * Transferência de UM tópico (inclusive o planejamento por fases) entre instâncias do rickOS — sem IA.
 *
 *   exportar: npx tsx scripts/transferir-topico.ts exportar --origem <dataDir> (--topico <id> | --uid <uid>) --saida <pasta>
 *   importar: npx tsx scripts/transferir-topico.ts importar --destino <dataDir> --pasta <pasta>
 *   conferir: npx tsx scripts/transferir-topico.ts conferir --a <pasta> --b <pasta>
 *
 * - exportar lê uma CÓPIA do banco de origem (num diretório temporário), nunca o arquivo em uso, e grava só
 *   o tópico pedido (mesmo formato da cópia do Estudos: manifest + <tópico>/dados.json + anexos usados).
 *   Não leva o banco, credenciais, configurações nem outros tópicos.
 * - importar abre o banco de destino pelo app (com a integridade e o planejamento ligados: a trava recusa se
 *   o app estiver aberto) e restaura com ids novos e chaves remapeadas; tópico com o mesmo uid é pulado.
 *   Destino sem as tabelas do planejamento: a importação é recusada (nada descartado em silêncio).
 * - conferir compara duas cópias do mesmo tópico com os ids normalizados.
 */
import fs from 'fs'
import os from 'os'
import path from 'path'

const [cmd] = process.argv.slice(2)
const arg = (n: string): string | null => {
  const i = process.argv.indexOf(n)
  return i > 0 ? (process.argv[i + 1] ?? null) : null
}
const falhar = (m: string): never => {
  console.error(`[transferir-topico] ${m}`)
  process.exit(2)
}

async function exportar(): Promise<void> {
  const origem = arg('--origem') ?? falhar('informe --origem <dataDir>')
  const uid = arg('--uid')
  let topico = Number(arg('--topico') ?? (uid ? 0 : falhar('informe --topico <id> ou --uid <uid>')))
  const saida = arg('--saida') ?? falhar('informe --saida <pasta>')
  if (fs.existsSync(saida) && fs.readdirSync(saida).length) falhar(`${saida} não está vazia`)
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-transferencia-'))
  // pasta de trabalho descartável: marcada como do ambiente deste processo ANTES da cópia (a guarda de ambiente
  // recusa uma pasta com arquivos e sem marcador)
  const { ambienteDoProcesso, gravarMarcador } = await import('../server/ambiente')
  gravarMarcador(tmp, ambienteDoProcesso())
  // cópia consistente (inclui o que estiver no WAL), nunca o arquivo principal sozinho
  const { abrir, copiaConsistente } = await import('../server/database/nativo')
  const fonte = abrir(path.join(origem, 'timetracker.db'), { fk: false, somenteLeitura: true })
  try {
    copiaConsistente(fonte, path.join(tmp, 'timetracker.db'))
  } finally {
    fonte.close()
  }
  const anexos = path.join(origem, 'estudos', 'anexos')
  if (fs.existsSync(anexos)) fs.cpSync(anexos, path.join(tmp, 'estudos', 'anexos'), { recursive: true })
  process.env.RICKOS_DATA_DIR = tmp
  process.env.RICKOS_INTEGRIDADE_REFERENCIAL = '1'
  process.env.RICKOS_PLANEJAMENTO_HIERARQUICO = '1'
  const { exportAll, writeFiles } = await import('../server/estudos/bundle')
  const { closeDb, getDb } = await import('../server/database/db')
  if (uid) topico = Number((await getDb()).exec(`SELECT id FROM study_topics WHERE uid = '${uid.replace(/[^a-f0-9]/g, '')}'`)[0]?.values[0][0] ?? falhar(`uid ${uid} não encontrado`))
  const { files, manifest } = await exportAll({ topicos: [topico] })
  closeDb()
  const topicos = manifest.topicos as unknown[]
  if (topicos.length !== 1) falhar(`tópico ${topico} não encontrado`)
  fs.mkdirSync(saida, { recursive: true, mode: 0o700 })
  writeFiles(saida, files)
  fs.rmSync(tmp, { recursive: true, force: true })
  console.log(JSON.stringify({ exportado: topicos[0], arquivos: files.length }, null, 2))
}

async function importar(): Promise<void> {
  const destino = arg('--destino') ?? falhar('informe --destino <dataDir>')
  const pasta = arg('--pasta') ?? falhar('informe --pasta <pasta exportada>')
  process.env.RICKOS_DATA_DIR = destino
  process.env.RICKOS_INTEGRIDADE_REFERENCIAL = '1'
  process.env.RICKOS_PLANEJAMENTO_HIERARQUICO = '1'
  const db = await import('../server/database/db')
  const { restoreFromFolder } = await import('../server/estudos/bundle')
  const r = await restoreFromFolder(pasta)
  const d = await db.getDb()
  const fk = d.exec('PRAGMA foreign_key_check')[0]?.values.length ?? 0
  db.closeDb()
  console.log(JSON.stringify({ criados: r.created.length, pulados: r.skipped.length, anexos: r.attachments, anexosFaltando: r.missingAttachments.length, violacoesFkDepois: fk }, null, 2))
}

async function conferir(): Promise<void> {
  const a = arg('--a') ?? falhar('informe --a <pasta>')
  const b = arg('--b') ?? falhar('informe --b <pasta>')
  const { compararCopias } = await import('../server/estudos/transferencia')
  const dados = (p: string): import('../server/estudos/bundle').TopicData => {
    const m = JSON.parse(fs.readFileSync(path.join(p, 'manifest.json'), 'utf8')) as { topicos: { pasta: string }[] }
    if (m.topicos.length !== 1) falhar(`${p}: a cópia deve ter exatamente um tópico`)
    return JSON.parse(fs.readFileSync(path.join(p, m.topicos[0].pasta, 'dados.json'), 'utf8')) as import('../server/estudos/bundle').TopicData
  }
  const c = compararCopias(dados(a), dados(b))
  console.log(JSON.stringify(c, null, 2))
  if (!c.iguais) process.exit(1)
}

void (cmd === 'exportar' ? exportar() : cmd === 'importar' ? importar() : cmd === 'conferir' ? conferir() : falhar('use exportar | importar | conferir'))
