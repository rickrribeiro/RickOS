import crypto from 'crypto'
import { renderizarTemplate } from '../../../shared/prompts/definicao'
import { corpoDoPrompt, prepararExterno, promptExterno } from '../../../shared/prompts/estudos/v2/base'
import { MAX_AULA_IMPORTADA, normalizarAulaImportada, PROMPT_ID_IMPORTACAO, PROMPTS_AUTORIA_EXTERNA, type BriefingExternoV2, type VersaoAutoriaExterna } from '../../../shared/autoriaExterna'
import { tt } from '../../i18n'
import { one, read, StudyError, tx } from '../sql'
import { contextoUnidade } from './fluxo'
import { dadosAula } from './recortes'
import * as repo from './repo'
import { validarSaidaAula } from './validadores'

/**
 * Autoria externa da aula (masterclass vNext, R2). Nenhuma chamada de IA aqui:
 *  - exportar: monta o MESMO recorte de produção do Lesson Author (perfil do tópico, posição no
 *    currículo, especificação, estado, pedido) no prompt externo congelado em Markdown puro, para o
 *    estudante gerar fora (ChatGPT ou outro) manualmente. Sem memória global, notas, gabaritos ou
 *    segredos: só o que `dadosAula` já manda ao Codex.
 *  - importar: valida, cria uma versão IMUTÁVEL nova da aula da unidade (nunca sobrescreve) e
 *    registra a proveniência num evento. promptId = `importacao-externa`, runId = null: nada de
 *    modelo, execução ou revisão inventados. Se já existe versão atual, a importada espera a escolha
 *    explícita do estudante (mesma regra das regenerações).
 * Sem migração: `study_v2_artifacts` + `study_v2_events` (v48) bastam.
 */
const sha = (s: string): string => crypto.createHash('sha256').update(s).digest('hex')


export async function exportarBriefingAula(topicId: number, unitUid: string, o: { versao?: VersaoAutoriaExterna; pedido?: string | null } = {}): Promise<BriefingExternoV2> {
  const ctx = await read((db) => ({ ...contextoUnidade(db, topicId, unitUid), topico: repo.exigirTopicoV2(db, topicId).name }))
  if (ctx.tipo !== 'aula') throw new StudyError(tt('estudos.importSoAula'))
  const { u } = repo.unidadePorUid(ctx.curriculo, ctx.mapa, unitUid)
  const versaoCurriculo = { numero: ctx.ativa.version, aprovadaEm: ctx.ativa.approvedAt }
  const dados = dadosAula(ctx.perfil, ctx.curriculo, ctx.localId, ctx.mapa, ctx.proj, versaoCurriculo, o.pedido ?? null)
  const promptId = PROMPTS_AUTORIA_EXTERNA[o.versao ?? '1.1']
  const prompt = renderizarTemplate(corpoDoPrompt(promptId), prepararExterno(promptId, dados))
  const meta: BriefingExternoV2['meta'] = {
    topico: ctx.topico,
    curriculoId: ctx.ativa.id,
    curriculoUid: ctx.ativa.uid,
    curriculoVersao: ctx.ativa.version,
    unidadeUid: unitUid,
    unidadeLocalId: ctx.localId,
    unidadeTitulo: u.titulo,
    promptId,
    promptVersao: promptExterno(promptId).meta.version ?? '',
    promptSha256: promptExterno(promptId).sha256,
    briefingSha256: sha(prompt),
    geradoEm: new Date().toISOString()
  }
  const documento = [
    '<!--',
    'rickOS · briefing para gerar uma aula fora do app',
    `Estudo: ${meta.topico}`,
    `Currículo: versão ${meta.curriculoVersao} (${meta.curriculoUid})`,
    `Unidade: ${meta.unidadeLocalId} · ${meta.unidadeTitulo} (${meta.unidadeUid})`,
    `Prompt: ${meta.promptId} ${meta.promptVersao} (sha256 ${meta.promptSha256})`,
    `Briefing sha256: ${meta.briefingSha256}`,
    `Gerado em: ${meta.geradoEm}`,
    'Cole tudo abaixo desta nota no modelo de sua escolha. Depois importe a aula (Markdown) na mesma unidade.',
    '-->',
    '',
    prompt
  ].join('\n')
  return { prompt, documento, meta }
}

export interface ResultadoImportacaoV2 {
  artifactId: number
  versao: number
  virouAtual: boolean
  /** O mesmo conteúdo já era uma versão desta unidade: nada novo foi criado. */
  duplicada: boolean
  avisos: string[]
  ajustes: string[]
}

export async function importarAulaExterna(d: { topicId: number; unitUid: string; markdown: string; origemDeclarada: string | null; curriculoIdEsperado: number; briefing: { promptId: string; sha256: string } | null }): Promise<ResultadoImportacaoV2> {
  if (!d.markdown.trim()) throw new StudyError(tt('estudos.importAulaVazia'))
  if (d.markdown.length > MAX_AULA_IMPORTADA) throw new StudyError(tt('estudos.importAulaGrande', { max: MAX_AULA_IMPORTADA }))
  const { markdown, ajustes } = normalizarAulaImportada(d.markdown)
  const v = validarSaidaAula({ conteudoMarkdown: markdown })
  if (!v.ok) throw new StudyError(tt('estudos.importAulaInvalida', { erros: v.erros.join('; ') }))
  const content = JSON.stringify({ conteudoMarkdown: markdown })
  const contentSha = sha(content)
  const origemDeclarada = d.origemDeclarada?.trim() ? d.origemDeclarada.trim().slice(0, 200) : null
  return tx((db) => {
    const ctx = contextoUnidade(db, d.topicId, d.unitUid)
    if (ctx.ativa.id !== d.curriculoIdEsperado) throw new StudyError(tt('estudos.importCurriculoMudou'))
    if (ctx.tipo !== 'aula') throw new StudyError(tt('estudos.importSoAula'))
    const ja = one<repo.ArtifactRow>(db, "SELECT * FROM study_v2_artifacts WHERE unitUid = ? AND kind = 'aula' AND contentSha256 = ? ORDER BY version DESC LIMIT 1", [d.unitUid, contentSha])
    if (ja) return { artifactId: ja.id, versao: ja.version, virouAtual: repo.artefatoAtual(db, d.unitUid, 'aula')?.id === ja.id, duplicada: true, avisos: v.avisos, ajustes }
    const r = repo.registrarArtefato(db, {
      topicId: d.topicId,
      curriculumId: ctx.ativa.id,
      unitLocalId: ctx.localId,
      unitUid: d.unitUid,
      kind: 'aula',
      content,
      inputHash: `externo:${d.briefing?.sha256 ?? contentSha}`,
      promptId: PROMPT_ID_IMPORTACAO,
      runId: null
    })
    repo.registrarEvento(db, d.topicId, {
      idempotencyKey: `aula-importada:${r.artefato.uid}`,
      origem: 'estudante',
      payload: { tipo: 'aula-importada', artefatoUid: r.artefato.uid, unidadeUid: d.unitUid, curriculoUid: ctx.ativa.uid, versaoCurriculo: ctx.ativa.version, versaoArtefato: r.artefato.version, sha256: contentSha, origemDeclarada, briefing: d.briefing, ajustes }
    })
    return { artifactId: r.artefato.id, versao: r.artefato.version, virouAtual: r.virouAtual, duplicada: false, avisos: v.avisos, ajustes }
  })
}
