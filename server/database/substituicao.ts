/**
 * Substituição segura do banco inteiro (importação de arquivo, restauração de snapshot) — D3.
 *
 *  1. o candidato vai para uma área temporária isolada (pasta 700 dentro da pasta de dados: mesmo sistema de
 *     arquivos, então a troca final é um rename atômico) e é lido de volta de lá;
 *  2–6. formato e tamanho, estrutura (integrity_check completo), versão de schema e compatibilidade com o build;
 *     foreign_key_check e credenciais que a chave atual não decifra são REPORTADOS à parte (não bloqueiam:
 *     banco legado com órfãos é estruturalmente íntegro; reparo nunca é automático);
 *  7. componentes que o arquivo do banco não carrega (anexos, capas, secret.key) — avisados: restore completo é
 *     pelo backup (docs/operacao/backup.md);
 *  8. novas aberturas/gravações bloqueadas durante a operação;
 *  9–11. o estado atual é gravado, copiado para `pre-substituicao-<motivo>-<data>.db` (600) e a cópia conferida
 *     byte a byte (sha-256) ANTES de qualquer troca;
 *  12. troca atômica (rename) mantendo a trava de escritor;
 *  13–14. reabertura controlada (mesmas guardas da abertura normal: cabeçalho, quick_check, migração) e
 *     conferência do resultado;
 *  15. falha na troca ou na reabertura: volta a cópia pré-operação (atômico) e reabre o estado anterior.
 * Em nenhum caminho o último estado válido é destruído antes de existir uma cópia conferida dele.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { ambiente, dataDir } from '../config'
import { decodeSecret } from '../services/secrets'
import { avaliarCabecalho, bloquearBanco, dbFilePath, escreverAtomico, fecharMantendoTrava, getDb, prepararMigracoesDeModulos, recarregarDoArquivo, versaoAlvo } from './db'
import * as nativo from './nativo'
import { arquivoCanonico } from './trava'

/** Limite de tamanho do candidato (o servidor já limita o corpo da requisição a 200 MB). */
export const TAMANHO_MAXIMO = 2 * 1024 * 1024 * 1024

export interface RelatorioCandidato {
  tamanho: number
  versao: number | null
  integridade: string
  /** Violações de FK agrupadas `tabela→pai` (só contagens). */
  orfaos: Record<string, number>
  credenciaisIlegiveis: number
  avisos: string[]
}

export type ResultadoSubstituicao =
  | { ok: true; copiaAnterior: string; relatorio: RelatorioCandidato }
  | { ok: false; etapa: string; erro: string; relatorio?: RelatorioCandidato; copiaAnterior?: string; estadoAnteriorRestaurado?: boolean }

const sha = (b: Uint8Array): string => crypto.createHash('sha256').update(b).digest('hex')
const carimbo = (): string => new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-')

/** Validação do candidato (bytes), sem efeito colateral: trabalha numa cópia temporária. `erro` presente = recusado. */
export async function validarCandidato(bytes: Uint8Array): Promise<{ relatorio: RelatorioCandidato; erro: string | null }> {
  await prepararMigracoesDeModulos()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-candidato-'))
  try {
    const arq = path.join(dir, 'candidato.db')
    fs.writeFileSync(arq, bytes, { mode: 0o600 })
    return validarArquivoCandidato(arq, bytes)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * Validação de um candidato já gravado na área isolada (pasta exclusiva desta operação). Abre a CÓPIA com o SQLite
 * nativo (nunca o banco em uso) e, se aprovada, a deixa em journal DELETE: um arquivo autossuficiente, sem -wal, que
 * pode substituir o banco por rename.
 */
function validarArquivoCandidato(arq: string, bytes: Uint8Array): { relatorio: RelatorioCandidato; erro: string | null } {
  const rel: RelatorioCandidato = { tamanho: bytes.length, versao: null, integridade: 'não verificada', orfaos: {}, credenciaisIlegiveis: 0, avisos: [] }
  if (bytes.length === 0) return { relatorio: rel, erro: 'arquivo vazio' }
  if (bytes.length > TAMANHO_MAXIMO) return { relatorio: rel, erro: 'arquivo grande demais' }
  const cab = avaliarCabecalho(bytes)
  if (cab.situacao !== 'ok') return { relatorio: rel, erro: 'o arquivo não é um banco SQLite' }
  rel.versao = cab.versao
  if (cab.versao! > versaoAlvo()) return { relatorio: rel, erro: `schema v${cab.versao}, mais novo que o deste build (v${versaoAlvo()})` }
  if (ambiente() === 'stable' && cab.versao! < versaoAlvo()) return { relatorio: rel, erro: `schema v${cab.versao}: no Stable só se importa um banco já na versão v${versaoAlvo()} (migração é pelo fluxo de promoção)` }
  let d: nativo.DatabaseSync | null = null
  try {
    try {
      d = nativo.abrir(arq, { fk: false })
      rel.integridade = nativo.todas<{ integrity_check: string }>(d.prepare('PRAGMA integrity_check')).map((r) => String(Object.values(r)[0])).join('; ').slice(0, 300)
    } catch (e) {
      rel.integridade = e instanceof Error ? e.message : String(e)
    }
    if (rel.integridade !== 'ok' || !d) return { relatorio: rel, erro: `integrity_check falhou: ${rel.integridade}` }
    for (const r of nativo.todas<Record<string, unknown>>(d.prepare('PRAGMA foreign_key_check'))) {
      const k = `${String(r.table)}→${String(r.parent)}`
      rel.orfaos[k] = (rel.orfaos[k] ?? 0) + 1
    }
    try {
      for (const r of nativo.todas<{ value: string }>(d.prepare("SELECT value FROM settings WHERE value LIKE 'aes:%'"))) if (decodeSecret(String(r.value)) === '') rel.credenciaisIlegiveis++
    } catch {
      /* banco sem settings */
    }
    // candidato exportado em WAL (ou com journal pendente): vira um arquivo único em journal DELETE
    d.exec('PRAGMA journal_mode = DELETE')
  } finally {
    d?.close()
  }
  if (fs.existsSync(`${arq}-wal`)) return { relatorio: rel, erro: 'o candidato não pôde ser normalizado (WAL pendente)' }
  const totalOrfaos = Object.values(rel.orfaos).reduce((a, b) => a + b, 0)
  if (totalOrfaos) rel.avisos.push(`${totalOrfaos} referência(s) órfã(s) (banco legado; nada é reparado automaticamente)`)
  if (rel.credenciaisIlegiveis) rel.avisos.push(`${rel.credenciaisIlegiveis} credencial(is) cifrada(s) com outra secret.key: precisarão ser recadastradas`)
  rel.avisos.push('o arquivo do banco não traz anexos, capas nem a secret.key: um restore completo é feito pelo backup')
  return { relatorio: rel, erro: null }
}

/** Só testes: força falha numa etapa da substituição. */
export type EtapaSubstituicao = 'copia' | 'troca' | 'reabertura'
let falhaInjetada: EtapaSubstituicao | null = null
export function injetarFalhaDeSubstituicao(e: EtapaSubstituicao | null): void {
  falhaInjetada = e
}
const talvezFalhe = (e: EtapaSubstituicao): void => {
  if (falhaInjetada !== e) return
  falhaInjetada = null
  throw new Error(`falha injetada (${e})`)
}

let emAndamento = false

/** Substitui o banco inteiro pelo candidato, seguindo o fluxo descrito no topo do arquivo. */
export async function substituirBanco(candidato: Uint8Array, motivo: 'importacao' | 'snapshot'): Promise<ResultadoSubstituicao> {
  if (emAndamento) return { ok: false, etapa: 'inicio', erro: 'outra substituição já está em andamento' }
  emAndamento = true
  const area = path.join(dataDir(), 'substituicao', `${carimbo()}-${crypto.randomBytes(3).toString('hex')}`)
  try {
    // 1. área isolada (700) e candidato gravado lá (600), lido de volta: valida o que será de fato instalado
    fs.mkdirSync(area, { recursive: true, mode: 0o700 })
    const arqCandidato = path.join(area, 'candidato.db')
    escreverAtomico(arqCandidato, candidato)
    const lido = fs.readFileSync(arqCandidato)
    if (sha(lido) !== sha(candidato)) return { ok: false, etapa: 'area-temporaria', erro: 'o candidato gravado na área temporária não confere' }
    // 2–7. validação
    // cede a vez antes de validar (síncrono): escritas já em andamento terminam ANTES do bloqueio e entram na cópia
    await new Promise((r) => setImmediate(r))
    const { relatorio, erro } = validarArquivoCandidato(arqCandidato, lido)
    if (erro) return { ok: false, etapa: 'validacao', erro, relatorio }

    await getDb() // banco atual aberto (e trava deste processo) antes de começar
    const atual = arquivoCanonico(dbFilePath())
    bloquearBanco('substituição do banco em andamento')
    let copiaAnterior: string | undefined
    try {
      // 9. estado atual gravado e banco fechado, mantendo a trava
      fecharMantendoTrava()
      // 10–11. cópia pré-operação conferida
      const bytesAtuais = fs.readFileSync(atual)
      copiaAnterior = path.join(path.dirname(atual), `pre-substituicao-${motivo}-${carimbo()}-${crypto.randomBytes(3).toString('hex')}.db`)
      try {
        talvezFalhe('copia')
        fs.copyFileSync(atual, copiaAnterior, fs.constants.COPYFILE_EXCL)
        fs.chmodSync(copiaAnterior, 0o600)
        if (sha(fs.readFileSync(copiaAnterior)) !== sha(bytesAtuais)) throw new Error('a cópia pré-operação não confere com o banco atual')
      } catch (e) {
        return { ok: false, etapa: 'copia', erro: `${(e as Error).message}; nada foi substituído`, relatorio }
      }
      // 12. troca atômica
      try {
        talvezFalhe('troca')
        fs.renameSync(arqCandidato, atual)
      } catch (e) {
        return { ok: false, etapa: 'troca', erro: `${(e as Error).message}; o banco atual não foi alterado`, relatorio, copiaAnterior }
      }
    } finally {
      bloquearBanco(null)
    }
    // 13–14. reabertura controlada
    try {
      recarregarDoArquivo()
      talvezFalhe('reabertura')
      const db = await getDb()
      const v = db.exec('PRAGMA user_version')[0]?.values?.[0]?.[0]
      if (typeof v !== 'number' || v > versaoAlvo()) throw new Error(`versão após reabrir: ${String(v)}`)
      return { ok: true, copiaAnterior, relatorio }
    } catch (e) {
      // 15. volta o estado anterior (cópia conferida) de forma atômica e reabre
      const erro = (e as Error).message
      try {
        recarregarDoArquivo()
        // um WAL deixado pela reabertura que falhou seria aplicado à cópia restaurada: não restaura por cima dele
        if ((fs.statSync(`${atual}-wal`, { throwIfNoEntry: false })?.size ?? 0) > 0) throw new Error('há um WAL pendente do banco que falhou ao abrir; restauração automática recusada')
        escreverAtomico(atual, fs.readFileSync(copiaAnterior))
        await getDb()
        return { ok: false, etapa: 'reabertura', erro: `${erro}; o estado anterior foi restaurado`, relatorio, copiaAnterior, estadoAnteriorRestaurado: true }
      } catch (e2) {
        return { ok: false, etapa: 'reabertura', erro: `${erro}; e a volta ao estado anterior também falhou (${(e2 as Error).message}). Restaure manualmente ${path.basename(copiaAnterior)}`, relatorio, copiaAnterior, estadoAnteriorRestaurado: false }
      }
    }
  } finally {
    fs.rmSync(area, { recursive: true, force: true }) // só a área desta operação
    emAndamento = false
  }
}
