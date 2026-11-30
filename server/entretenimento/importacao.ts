/**
 * Importação de coleção (CSV), sem IA nem rede. `previaImportacao` só LÊ (nada é gravado);
 * `importar` grava depois da confirmação: backup do banco antes, uma única transação (erro no meio
 * = nada aplicado) e eventos com NOTA_IMPORTACAO (o progresso importado nunca vira consumo,
 * estatística nem histórico de consumo). Reimportar o mesmo arquivo não duplica: o que já existe
 * aparece como "já existe" e é ignorado por padrão.
 */
import { NOTA_IMPORTACAO, normalizarProgresso, normalizarTitulo, type ObraInput } from '../../shared/entretenimento'
import { montarPrevia, type AcaoLinha, type EdicaoLinha, type PreviaImportacao } from '../../shared/entretenimentoImportacao'
import { backupDbFile } from '../database/db'
import { tt } from '../i18n'
import * as repo from './repo'

const MAX_BYTES = 2 * 1024 * 1024

function validarTexto(texto: unknown): string {
  if (typeof texto !== 'string' || !texto.trim()) throw new repo.EntError(tt('ent.erro.importVazio'))
  if (texto.length > MAX_BYTES) throw new repo.EntError(tt('ent.erro.importGrande'))
  return texto
}

export async function previaImportacao(texto: string, edicoes: Record<number, EdicaoLinha> = {}, acoes: Record<number, AcaoLinha> = {}): Promise<PreviaImportacao> {
  const t = validarTexto(texto)
  const [obras, franquias] = await Promise.all([repo.listarObras(), repo.listarFranquias()])
  const p = montarPrevia(t, obras, franquias, edicoes, acoes)
  if (p.semTitulo) throw new repo.EntError(tt('ent.erro.importSemTitulo'))
  return p
}

export interface ResultadoImportacao {
  criadas: number
  atualizadas: number
  ignoradas: number
  franquiasCriadas: number
  backup: string | null
}

/**
 * Grava o que a prévia (recalculada agora, com o estado atual do banco) manda importar/atualizar.
 * "Atualizar" só completa o que está vazio na obra existente: franquia, link, anotações (acrescenta),
 * títulos alternativos e o progresso quando ela ainda não tem nenhum. Nunca sobrescreve.
 */
export async function importar(texto: string, edicoes: Record<number, EdicaoLinha> = {}, acoes: Record<number, AcaoLinha> = {}): Promise<ResultadoImportacao> {
  const previa = await previaImportacao(texto, edicoes, acoes)
  const aplicar = previa.linhas.filter((l) => l.acao !== 'ignorar' && l.input)
  if (!aplicar.length) return { criadas: 0, atualizadas: 0, ignoradas: previa.linhas.length, franquiasCriadas: 0, backup: null }
  // cópia do banco inteiro antes de gravar (mecanismo existente de backup)
  const backup = backupDbFile('pre-importacao-entretenimento')
  const r = await repo.tx((db) => {
    let criadas = 0
    let atualizadas = 0
    let franquiasCriadas = 0
    const franquias = new Map(repo.all<{ id: number; title: string }>(db, 'SELECT id, title FROM ent_franchises').map((f) => [normalizarTitulo(String(f.title)), Number(f.id)]))
    for (const l of aplicar) {
      const input = l.input as ObraInput
      if (l.acao === 'importar') {
        let franquiaId: number | null = null
        if (l.franquia && input.tipo !== 'livro') {
          const k = normalizarTitulo(l.franquia)
          franquiaId = franquias.get(k) ?? null
          if (franquiaId == null) {
            franquiaId = repo.criarFranquiaSync(db, { titulo: l.franquia }).id
            franquias.set(k, franquiaId)
            franquiasCriadas++
          }
        }
        repo.criarObraSync(db, { ...input, franquiaId }, NOTA_IMPORTACAO)
        criadas++
      } else if (l.acao === 'atualizar' && l.existente) {
        // franquia também só se a obra ainda não tiver uma
        let franquiaId: number | null = null
        if (l.franquia && input.tipo !== 'livro') {
          const k = normalizarTitulo(l.franquia)
          franquiaId = franquias.get(k) ?? null
          if (franquiaId == null) {
            franquiaId = repo.criarFranquiaSync(db, { titulo: l.franquia }).id
            franquias.set(k, franquiaId)
            franquiasCriadas++
          }
        }
        completarExistente(db, l.existente.id, input, franquiaId)
        atualizadas++
      }
    }
    return { criadas, atualizadas, franquiasCriadas }
  })
  return { ...r, ignoradas: previa.linhas.length - aplicar.length, backup }
}

function completarExistente(db: Parameters<typeof repo.exec>[0], id: number, input: ObraInput, franquiaId: number | null): void {
  const o = repo.one<Record<string, unknown>>(db, 'SELECT * FROM ent_works WHERE id = ?', [id])
  if (!o) return
  const alt = new Set<string>(JSON.parse(String(o.altTitles ?? '[]')))
  for (const t of input.titulosAlternativos ?? []) alt.add(t)
  const notas = [o.notes as string | null, input.notas].filter(Boolean)
  repo.exec(db, 'UPDATE ent_works SET franchiseId = COALESCE(franchiseId, ?), continueUrl = COALESCE(continueUrl, ?), notes = ?, altTitles = ?, updatedAt = ? WHERE id = ?', [
    franquiaId,
    input.linkContinuar ?? null,
    notas.length ? [...new Set(notas)].join('\n\n') : null,
    JSON.stringify([...alt].slice(0, 20)),
    repo.agora(),
    id
  ])
  // progresso só quando a obra ainda não tem nenhum ciclo (registro de importação, não consumo)
  const temCiclo = repo.one(db, 'SELECT id FROM ent_cycles WHERE workId = ? LIMIT 1', [id])
  if (!temCiclo && input.progresso && input.status && input.status !== 'quero') {
    repo.registrarProgressoImportado(db, id, normalizarProgresso(String(o.kind) as ObraInput['tipo'], input.progresso), input.status)
  }
}
