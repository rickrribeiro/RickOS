import React, { useState } from 'react'
import { FORMATOS_IMPORTACAO, type FormatoImportacao } from '../../../../../shared/links/importacao'
import type { Finalidade, PreviaImportacao, ResultadoImportacao } from '../../../../../shared/links/tipos'
import { pickFile } from '../../../../api/files'
import { t } from '../../../../i18n'
import { Modal, mensagemDe } from '../ui'
import { criaLink, decisoesDe, novoReqId, opcoesPadrao, PreviaImportacaoView, type Escolhas, type OpcoesLote } from './PreviaImportacao'

export interface AcoesPosImportacao {
  irInbox: () => void
  triar: () => void
  verImportados: (importId: number) => void
}

/**
 * Importar (LK-304): colar várias URLs / texto do OneTab ou escolher arquivo de favoritos HTML ou JSON próprio →
 * prévia → confirmação → resumo. Nada é buscado na internet nem enviado à IA.
 */
export function Importar({ destinoInicial, onClose, acoes }: { destinoInicial?: Finalidade; onClose: () => void; acoes: AcoesPosImportacao }): React.ReactElement {
  const [texto, setTexto] = useState('')
  const [nomeArquivo, setNomeArquivo] = useState<string | null>(null)
  const [formato, setFormato] = useState<FormatoImportacao | 'auto'>('auto')
  const [previa, setPrevia] = useState<PreviaImportacao | null>(null)
  const [escolhas, setEscolhas] = useState<Escolhas>(new Map())
  const [opcoes, setOpcoes] = useState<OpcoesLote>(opcoesPadrao(destinoInicial))
  const [resultado, setResultado] = useState<ResultadoImportacao | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  // mesmo reqId em novas tentativas do MESMO clique (timeout/rede): o servidor não duplica
  const [reqId, setReqId] = useState<string | null>(null)

  async function escolherArquivo(): Promise<void> {
    const f = await pickFile('.html,.htm,.txt,.json,text/html,text/plain,application/json')
    if (!f) return
    setNomeArquivo(f.name)
    setTexto(await f.text())
    if (/\.json$/i.test(f.name)) setFormato('json')
    else if (/\.html?$/i.test(f.name)) setFormato('html')
  }

  async function gerarPrevia(): Promise<void> {
    setOcupado(true)
    setErro(null)
    try {
      const p = await window.api.links.importPreview(texto, formato === 'auto' ? undefined : formato)
      setPrevia(p)
      setEscolhas(new Map())
      setReqId(null)
    } catch (e) {
      setErro(mensagemDe(e))
    } finally {
      setOcupado(false)
    }
  }

  async function confirmar(): Promise<void> {
    if (!previa) return
    const id = reqId ?? novoReqId()
    setReqId(id)
    setOcupado(true)
    setErro(null)
    setAviso(null)
    try {
      const r = await window.api.links.importAplicar(previa.id, decisoesDe(previa, escolhas, opcoes, id))
      if ('previaMudou' in r) {
        setPrevia(r.previa)
        setReqId(null)
        setAviso(t('links.imp.previaMudou'))
      } else {
        setResultado(r)
      }
    } catch (e) {
      setErro(`${mensagemDe(e)} ${t('links.imp.tenteDeNovo')}`)
    } finally {
      setOcupado(false)
    }
  }

  function fechar(): void {
    if (previa && !resultado) void window.api.links.importDescartar(previa.id).catch(() => undefined)
    onClose()
  }

  const novos = previa ? previa.itens.filter((it) => criaLink(it, escolhas)).length : 0

  return (
    <Modal titulo={t('links.imp.titulo')} onClose={fechar} largo>
      {resultado ? (
        <div className="lk-imp-resultado" role="status">
          <h3>{resultado.repetida ? t('links.imp.jaAplicada') : t('links.imp.concluida')}</h3>
          <ul>
            <li>{t('links.imp.res.criados', { count: resultado.criados })}</li>
            {resultado.reutilizados > 0 && <li>{t('links.imp.res.reutilizados', { count: resultado.reutilizados })}</li>}
            {resultado.completados > 0 && <li>{t('links.imp.res.completados', { count: resultado.completados })}</li>}
            {resultado.ignorados > 0 && <li>{t('links.imp.res.ignorados', { count: resultado.ignorados })}</li>}
            {resultado.invalidos > 0 && <li>{t('links.imp.res.invalidos', { count: resultado.invalidos })}</li>}
          </ul>
          <div className="modal-actions lk-imp-final">
            <button type="button" className="btn btn-secondary" onClick={() => (setResultado(null), setPrevia(null), setTexto(''), setNomeArquivo(null))}>
              {t('links.imp.outra')}
            </button>
            {resultado.criados > 0 && (
              <button type="button" className="btn btn-secondary" onClick={() => (acoes.verImportados(resultado.importId), onClose())}>
                {t('links.imp.verImportados')}
              </button>
            )}
            <button type="button" className="btn btn-secondary" onClick={() => (acoes.irInbox(), onClose())}>
              {t('links.imp.irInbox')}
            </button>
            <button type="button" className="btn btn-primary" onClick={() => (acoes.triar(), onClose())}>
              {t('links.imp.triar')}
            </button>
          </div>
        </div>
      ) : previa ? (
        <>
          <p className="lk-visao-desc">
            {t('links.imp.formatoDetectado', { formato: t(`links.imp.formato.${previa.formato as FormatoImportacao}`) })}
            {nomeArquivo ? ` · ${nomeArquivo}` : ''}
          </p>
          {aviso && (
            <p className="lk-aviso" role="alert">
              {aviso}
            </p>
          )}
          <PreviaImportacaoView previa={previa} escolhas={escolhas} setEscolhas={setEscolhas} opcoes={opcoes} setOpcoes={setOpcoes} onPreviaAtualizada={setPrevia} />
          {erro && (
            <p className="lk-erro" role="alert">
              {erro}
            </p>
          )}
          <div className="modal-actions">
            <span className="lk-atalho">{t('links.imp.resumoConfirmar', { count: novos, existentes: previa.contagens.existente })}</span>
            <button type="button" className="btn btn-secondary" onClick={() => (void window.api.links.importDescartar(previa.id).catch(() => undefined), setPrevia(null))}>
              {t('links.imp.voltar')}
            </button>
            <button type="button" className="btn btn-primary" disabled={ocupado} onClick={() => void confirmar()}>
              {ocupado ? t('links.acao.salvando') : t('links.imp.importarN', { count: novos })}
            </button>
          </div>
        </>
      ) : (
        <div className="lk-form">
          <p className="lk-visao-desc">{t('links.imp.explicacao')}</p>
          <label className="editor-field">
            <span>{t('links.imp.colarRotulo')}</span>
            <textarea value={texto} onChange={(e) => (setTexto(e.target.value), setNomeArquivo(null))} rows={9} placeholder={t('links.imp.colarPlaceholder')} spellCheck={false} />
          </label>
          <div className="lk-linha-campo">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void escolherArquivo()}>
              {t('links.imp.escolherArquivo')}
            </button>
            {nomeArquivo && <span className="lk-n">{nomeArquivo}</span>}
            <select value={formato} onChange={(e) => setFormato(e.target.value as FormatoImportacao | 'auto')} aria-label={t('links.imp.formatoRotulo')}>
              <option value="auto">{t('links.imp.formato.auto')}</option>
              {FORMATOS_IMPORTACAO.map((f) => (
                <option key={f} value={f}>
                  {t(`links.imp.formato.${f}`)}
                </option>
              ))}
            </select>
          </div>
          <p className="lk-aviso">{t('links.imp.semRede')}</p>
          {erro && (
            <p className="lk-erro" role="alert">
              {erro}
            </p>
          )}
          <div className="modal-actions">
            <button type="button" className="btn btn-secondary" onClick={fechar}>
              {t('links.acao.cancelar')}
            </button>
            <button type="button" className="btn btn-primary" disabled={!texto.trim() || ocupado} onClick={() => void gerarPrevia()}>
              {ocupado ? t('links.lista.carregando') : t('links.imp.verPrevia')}
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}
