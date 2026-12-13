/**
 * Captura consistente da pasta de dados para uma área de staging (antes de entregar à ferramenta de backup).
 *
 * Consistência: o arquivo principal do banco ativo não tem tudo (sql.js: o estado vive em memória; nativo: parte
 * pode estar só no WAL). A captura grava uma cópia consistente do banco (nativo: VACUUM INTO, que inclui o WAL)
 * e copia todos os arquivos incluídos numa ÚNICA seção síncrona: como o servidor é single-thread, nenhuma
 * requisição nem job intercala — banco, anexos e capas correspondem ao mesmo instante. As cópias usam clone
 * do APFS quando possível (quase instantâneo); o tempo de bloqueio é medido e reportado. Hashes, manifesto e
 * validação acontecem DEPOIS, com o servidor já liberado. Processos filhos (git do repositório de Estudos) não
 * são pausados: uma operação Git em andamento (index.lock) recusa a captura.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { inventariar, linksExternos, type Item } from './inventario'

export const FORMATO_MANIFESTO = 1

export interface Manifesto {
  formato: number
  id: string
  capturadoEm: string
  rickos: { versao: string; commit: string | null; origem: string; ambiente: string }
  schema: number | null
  bloqueioMs: number
  componentes: { caminho: string; categoria: string; tamanho: number; sha256: string }[]
  excluidos: { caminho: string; tipo: string; categoria: string; motivo: string; tamanho?: number }[]
  links: { caminho: string; alvo: string; externo: boolean }[]
  naoClassificados: string[]
  avisos: string[]
  limitacoes: string[]
}

export interface OpcoesCaptura {
  raiz: string
  staging: string
  id: string
  /** Grava, de forma SÍNCRONA, uma cópia consistente do banco em `destino` (que ainda não existe). */
  capturarBanco: (destino: string) => void
  identidade: Manifesto['rickos']
  /** Aceita links simbólicos para fora da pasta de dados (o conteúdo deles fica FORA do backup). */
  aceitarLinksExternos?: boolean
}

export class ErroDeCaptura extends Error {}

const sha256 = (b: Uint8Array): string => crypto.createHash('sha256').update(b).digest('hex')

const LIMITACOES = [
  'Credenciais recadastráveis (access.key, hooks/), sessões (sessions.json, cookies) e o login do ChatGPT (Keychain) não estão no backup: refaça pareamento e logins.',
  'O login do ChatGPT é guardado no Keychain com uma conta derivada do caminho da pasta de dados: restaurar em outro caminho exige novo login.',
  'Repositórios de outros projetos, worktrees de agentes e transcrições do Claude/Codex não fazem parte deste backup.',
  'Links simbólicos não são seguidos: o conteúdo para onde apontam não está aqui.',
  'O backup reflete o último estado confirmado no instante da captura; o que for gravado depois entra no próximo.'
]

export function leiaMe(m: Manifesto): string {
  return `rickOS — backup ${m.id} (capturado em ${m.capturadoEm})

Recuperação SEM o rickOS (só restic, shasum e sqlite3):
  1. restic -r <REPOSITORIO> snapshots --tag rickos            (a senha vem do seu gerenciador de senhas)
  2. restic -r <REPOSITORIO> restore <SNAPSHOT> --target <PASTA_NOVA_VAZIA>
  3. cd para a pasta restaurada que contém este LEIA-ME.txt, o MANIFESTO.json e a pasta dados/
     (find <PASTA_NOVA_VAZIA> -name MANIFESTO.json)
  4. shasum -a 256 -c SHA256SUMS                         → todas as linhas "OK"
  5. sqlite3 dados/timetracker.db 'PRAGMA integrity_check'   → "ok"
  6. sqlite3 dados/timetracker.db 'PRAGMA user_version'      → ${m.schema ?? '?'} (schema do backup)
Para voltar a usar: a pasta "dados" inteira é a pasta de dados (RICKOS_DATA_DIR). Use um rickOS com schema
>= ${m.schema ?? '?'}; nunca restaure por cima da pasta original sem antes copiá-la.

Limitações:
${m.limitacoes.map((l) => `  - ${l}`).join('\n')}
`
}

/** integrity_check e user_version de um arquivo de banco, por uma conexão somente leitura (não o altera). */
function conferirBanco(arquivo: string): { integridade: string; schema: number } {
  const d = new DatabaseSync(arquivo, { readOnly: true })
  try {
    const um = (sql: string): unknown => Object.values((d.prepare(sql).get() as object | undefined) ?? {})[0]
    return { integridade: String(um('PRAGMA integrity_check') ?? ''), schema: Number(um('PRAGMA user_version') ?? -1) }
  } finally {
    d.close()
  }
}

/** Executa a captura. Lança ErroDeCaptura (com mensagem sem conteúdo de dados) se algo impede a consistência. */
export async function capturar(o: OpcoesCaptura): Promise<Manifesto> {
  const raiz = fs.realpathSync(o.raiz)
  const destino = path.join(o.staging, 'dados')
  fs.mkdirSync(destino, { recursive: true, mode: 0o700 })
  const gitLock = path.join(raiz, 'estudos', 'repo', '.git', 'index.lock')
  if (fs.existsSync(gitLock)) throw new ErroDeCaptura('o repositório de Estudos tem uma operação Git em andamento (index.lock); tente de novo depois')

  const itens = inventariar(raiz)
  const externos = linksExternos(raiz, itens)
  if (externos.length && !o.aceitarLinksExternos)
    throw new ErroDeCaptura(`${externos.length} link(s) simbólico(s) para fora da pasta de dados (${externos.map((l) => l.caminho).join(', ')}): o conteúdo deles não entraria no backup. Resolva-os ou aceite explicitamente.`)
  const incluidos = itens.filter((i) => i.incluir && i.tipo === 'arquivo')

  // ── seção crítica síncrona: banco + arquivos do MESMO instante ──
  const t0 = process.hrtime.bigint()
  o.capturarBanco(path.join(destino, 'timetracker.db'))
  for (const i of incluidos) {
    if (i.caminho === 'timetracker.db') continue
    const dst = path.join(destino, i.caminho)
    fs.mkdirSync(path.dirname(dst), { recursive: true, mode: 0o700 })
    fs.copyFileSync(path.join(raiz, i.caminho), dst, fs.constants.COPYFILE_FICLONE)
    fs.chmodSync(dst, 0o600)
  }
  const bloqueioMs = Number(process.hrtime.bigint() - t0) / 1e6
  // ── fim da seção crítica ──
  if (fs.existsSync(gitLock)) throw new ErroDeCaptura('uma operação Git começou no repositório de Estudos durante a captura; tente de novo')

  // validação do banco capturado (fora da seção crítica), por uma conexão própria e somente leitura
  const bytesDb = fs.readFileSync(path.join(destino, 'timetracker.db'))
  const { integridade, schema } = conferirBanco(path.join(destino, 'timetracker.db'))
  if (integridade !== 'ok') throw new ErroDeCaptura(`o banco capturado não passou no integrity_check (${integridade.slice(0, 120)})`)

  const componentes: Manifesto['componentes'] = []
  for (const i of incluidos) {
    const b = fs.readFileSync(path.join(destino, i.caminho))
    componentes.push({ caminho: i.caminho, categoria: i.categoria, tamanho: b.length, sha256: sha256(b) })
  }
  if (!componentes.some((c) => c.caminho === 'timetracker.db')) componentes.unshift({ caminho: 'timetracker.db', categoria: 'insubstituivel', tamanho: bytesDb.length, sha256: sha256(bytesDb) })
  const avisos: string[] = []
  const nc = itens.filter((i) => i.categoria === 'nao-classificado' && i.incluir).map((i) => i.caminho)
  if (nc.length) avisos.push(`${nc.length} arquivo(s) não classificado(s) incluído(s) por segurança`)
  if (externos.length) avisos.push(`${externos.length} link(s) para fora da pasta de dados aceito(s): conteúdo NÃO incluído`)
  if (!fs.existsSync(path.join(raiz, 'secret.key'))) avisos.push('sem secret.key na origem: credenciais cifradas (se houver) não poderão ser lidas')

  const m: Manifesto = {
    formato: FORMATO_MANIFESTO,
    id: o.id,
    capturadoEm: new Date().toISOString(),
    rickos: o.identidade,
    schema,
    bloqueioMs: Math.round(bloqueioMs * 10) / 10,
    componentes,
    excluidos: itens.filter((i) => !i.incluir).map((i) => ({ caminho: i.caminho, tipo: i.tipo, categoria: i.categoria, motivo: i.motivo, ...(i.tamanho !== undefined ? { tamanho: i.tamanho } : {}) })),
    links: itens.filter((i) => i.tipo === 'link').map((i) => ({ caminho: i.caminho, alvo: i.alvo ?? '', externo: externos.includes(i) })),
    naoClassificados: nc,
    avisos,
    limitacoes: LIMITACOES
  }
  // metadados ficam AO LADO de dados/ (o restore traz os dois; a pasta dados/ é a pasta de dados limpa)
  fs.writeFileSync(path.join(o.staging, 'MANIFESTO.json'), JSON.stringify(m, null, 2), { mode: 0o600 })
  fs.writeFileSync(path.join(o.staging, 'SHA256SUMS'), componentes.map((c) => `${c.sha256}  dados/${c.caminho}`).join('\n') + '\n', { mode: 0o600 })
  fs.writeFileSync(path.join(o.staging, 'LEIA-ME.txt'), leiaMe(m), { mode: 0o600 })
  return m
}

/** Confere uma pasta restaurada contra o manifesto (o mesmo que `shasum -c` + integrity_check fazem à mão). */
export async function verificarRestaurado(pasta: string): Promise<{ ok: boolean; problemas: string[]; manifesto: Manifesto | null }> {
  const problemas: string[] = []
  let m: Manifesto
  try {
    m = JSON.parse(fs.readFileSync(path.join(pasta, 'MANIFESTO.json'), 'utf8')) as Manifesto
  } catch {
    return { ok: false, problemas: ['MANIFESTO.json ausente ou inválido'], manifesto: null }
  }
  if (m.formato !== FORMATO_MANIFESTO || !Array.isArray(m.componentes)) return { ok: false, problemas: [`formato de manifesto desconhecido (${String(m.formato)})`], manifesto: null }
  for (const c of m.componentes) {
    const p = path.join(pasta, 'dados', c.caminho)
    if (!fs.existsSync(p)) problemas.push(`ausente: ${c.caminho}`)
    else if (sha256(fs.readFileSync(p)) !== c.sha256) problemas.push(`conteúdo diferente: ${c.caminho}`)
  }
  for (const essencial of ['timetracker.db']) if (!m.componentes.some((c) => c.caminho === essencial)) problemas.push(`componente essencial fora do manifesto: ${essencial}`)
  const db = path.join(pasta, 'dados', 'timetracker.db')
  if (fs.existsSync(db)) {
    try {
      const { integridade: ic, schema: v } = conferirBanco(db)
      if (ic !== 'ok') problemas.push(`integrity_check: ${ic.slice(0, 120)}`)
      if (v !== m.schema) problemas.push(`schema ${v} diferente do manifesto (${m.schema})`)
    } catch (e) {
      problemas.push(`banco ilegível: ${(e as Error).message.slice(0, 120)}`)
    }
  }
  return { ok: problemas.length === 0, problemas, manifesto: m }
}
