import React, { useMemo, useState } from 'react'
import { MAX_AULA_IMPORTADA, normalizarAulaImportada, type BriefingExternoV2, type VersaoAutoriaExterna } from '../../../../shared/autoriaExterna'
import { downloadText, pickFile } from '../../../api/files'
import { t } from '../../../i18n'
import { copiarTexto } from '../aula/copiar'
import { renderMarkdown } from '../markdown'

/**
 * Gerar a aula fora do rickOS e importá-la (sem IA no app). Exportar: prévia do prompt integral
 * (recorte de produção, sem memória global nem gabaritos) → copiar ou baixar. Importar: colar ou
 * enviar .md → prévia no MESMO renderizador → confirmação explícita → nova versão imutável.
 */
export function AutoriaExternaV2({ topicId, unitUid, curriculoId, onImportada }: { topicId: number; unitUid: string; curriculoId: number; onImportada: (r: { artifactId: number; virouAtual: boolean }) => void }): React.ReactElement {
  const [versao, setVersao] = useState<VersaoAutoriaExterna>('1.1')
  const [briefing, setBriefing] = useState<BriefingExternoV2 | null>(null)
  const [copiado, setCopiado] = useState(false)
  const [texto, setTexto] = useState('')
  const [origem, setOrigem] = useState('')
  const [previa, setPrevia] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [resultado, setResultado] = useState<{ artifactId: number; versao: number; virouAtual: boolean; duplicada: boolean } | null>(null)

  const normal = useMemo(() => normalizarAulaImportada(texto), [texto])
  const semTitulo = normal.markdown && !/^#\s/m.test(normal.markdown)
  const grande = texto.length > MAX_AULA_IMPORTADA
  const curta = normal.markdown.trim().length < 200

  const preparar = async (): Promise<void> => {
    setErro(null)
    setCopiado(false)
    try {
      setBriefing(await window.api.estudos.v2ExportarAula(topicId, unitUid, { versao }))
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    }
  }

  const enviarArquivo = async (): Promise<void> => {
    const f = await pickFile('.md,.markdown,.txt,text/markdown,text/plain')
    if (!f) return
    setTexto(await f.text())
    setPrevia(true)
    setResultado(null)
  }

  const confirmar = async (): Promise<void> => {
    setOcupado(true)
    setErro(null)
    try {
      const b = briefing && briefing.meta.unidadeUid === unitUid ? { promptId: briefing.meta.promptId, sha256: briefing.meta.briefingSha256 } : null
      const r = await window.api.estudos.v2ImportarAula({ topicId, unitUid, markdown: texto, origemDeclarada: origem.trim() || null, curriculoIdEsperado: curriculoId, briefing: b })
      setResultado(r)
      setPrevia(false)
      setTexto('')
      onImportada(r)
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    } finally {
      setOcupado(false)
    }
  }

  return (
    <details className="mp-mais mp-autoria">
      <summary>⇄ {t('mp.ext.titulo')}</summary>
      <p className="mp-dica">{t('mp.ext.dica')}</p>
      {erro && <p className="mp-erro">{erro}</p>}

      <section className="mp-ext-passo">
        <h4>{t('mp.ext.exportarTitulo')}</h4>
        <div className="mp-gerar">
          <select value={versao} onChange={(e) => { setVersao(e.target.value as VersaoAutoriaExterna); setBriefing(null) }} aria-label={t('mp.versaoPromptAula')}>
            <option value="1.1">{t('mp.autorV11')}</option>
            <option value="1.0">{t('mp.autorV10')}</option>
          </select>
          <button className="btn btn-secondary btn-sm" onClick={preparar}>{t('mp.ext.preparar')}</button>
        </div>
        {briefing && (
          <div className="mp-ext-briefing">
            <p className="mp-dica">
              {t('mp.ext.resumoBriefing', { unidade: `${briefing.meta.unidadeLocalId} · ${briefing.meta.unidadeTitulo}`, curriculo: briefing.meta.curriculoVersao, prompt: `${briefing.meta.promptId} ${briefing.meta.promptVersao}`, chars: briefing.prompt.length.toLocaleString() })}
            </p>
            <p className="mp-dica">{t('mp.ext.semMemoria')}</p>
            <details>
              <summary>{t('mp.ext.verPrompt')}</summary>
              <pre className="mp-ext-prompt">{briefing.prompt}</pre>
            </details>
            <div className="mp-gerar">
              <button
                className="btn btn-primary btn-sm"
                onClick={async () => {
                  if (await copiarTexto(briefing.prompt)) setCopiado(true)
                }}
              >
                {copiado ? t('mp.ext.copiado') : t('mp.ext.copiar')}
              </button>
              <button className="btn btn-secondary btn-sm" onClick={() => downloadText({ name: `briefing-${briefing.meta.unidadeLocalId}-${briefing.meta.promptId}.md`, mime: 'text/markdown', content: briefing.documento })}>
                {t('mp.ext.baixar')}
              </button>
              <span className="mp-dica">sha256 {briefing.meta.briefingSha256.slice(0, 12)}…</span>
            </div>
          </div>
        )}
      </section>

      <section className="mp-ext-passo">
        <h4>{t('mp.ext.importarTitulo')}</h4>
        <textarea
          className="mp-ext-texto"
          rows={6}
          placeholder={t('mp.ext.colarAqui')}
          value={texto}
          onChange={(e) => {
            setTexto(e.target.value)
            setPrevia(false)
            setResultado(null)
          }}
        />
        <div className="mp-gerar">
          <button className="btn btn-secondary btn-sm" onClick={enviarArquivo}>{t('mp.ext.enviarArquivo')}</button>
          <input className="mp-ext-origem" placeholder={t('mp.ext.origemPlaceholder')} value={origem} maxLength={200} onChange={(e) => setOrigem(e.target.value)} aria-label={t('mp.ext.origem')} />
          <button className="btn btn-secondary btn-sm" disabled={!texto.trim()} onClick={() => setPrevia(true)}>{t('mp.ext.previa')}</button>
        </div>
        {resultado && (
          <p className="mp-ok">
            {resultado.duplicada ? t('mp.ext.duplicada', { versao: resultado.versao }) : t('mp.ext.importada', { versao: resultado.versao })} {!resultado.virouAtual && t('mp.ext.naoAtual')}
          </p>
        )}
        {previa && texto.trim() && (
          <div className="mp-ext-previa">
            <ul className="mp-ext-avisos">
              {normal.ajustes.includes('cerca-externa') && <li>{t('mp.ext.ajusteCerca')}</li>}
              {semTitulo && <li>{t('mp.ext.semTitulo')}</li>}
              {curta && <li className="mp-erro">{t('mp.ext.curta')}</li>}
              {grande && <li className="mp-erro">{t('mp.ext.grande')}</li>}
              <li>{t('mp.ext.tamanho', { chars: normal.markdown.length.toLocaleString() })}</li>
              <li>{briefing && briefing.meta.unidadeUid === unitUid ? t('mp.ext.comBriefing', { sha: briefing.meta.briefingSha256.slice(0, 12) }) : t('mp.ext.semBriefing')}</li>
            </ul>
            <div className="mp-ext-render">{renderMarkdown(normal.markdown, { rico: true })}</div>
            <div className="mp-gerar">
              <button className="btn btn-primary btn-sm" disabled={ocupado || curta || grande} onClick={confirmar}>{t('mp.ext.confirmar')}</button>
              <button className="btn btn-secondary btn-sm" onClick={() => setPrevia(false)}>{t('mp.ext.cancelar')}</button>
              <span className="mp-dica">{t('mp.ext.naoSobrescreve')}</span>
            </div>
          </div>
        )}
      </section>
    </details>
  )
}
