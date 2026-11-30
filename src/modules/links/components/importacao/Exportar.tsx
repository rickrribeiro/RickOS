import React, { useState } from 'react'
import { downloadText } from '../../../../api/files'
import { t } from '../../../../i18n'
import { filtrosEfetivos, useLinksStore } from '../../store/linksStore'
import { Modal, mensagemDe } from '../ui'

type Escopo = 'tudo' | 'filtros' | 'ids'

/** Exportação JSON (LK-309): tudo, o resultado atual ou os selecionados; integral (backup) ou para compartilhar. */
export function Exportar({ onClose, onAviso }: { onClose: () => void; onAviso: (m: string) => void }): React.ReactElement {
  const s = useLinksStore()
  const [escopo, setEscopo] = useState<Escopo>(s.selecao.length ? 'ids' : 'tudo')
  const [modo, setModo] = useState<'integral' | 'compartilhar'>('integral')
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)

  async function exportar(): Promise<void> {
    setOcupado(true)
    setErro(null)
    try {
      const r = await window.api.links.exportar({
        escopo,
        modo,
        ids: escopo === 'ids' ? s.selecao : undefined,
        filtros: escopo === 'filtros' ? filtrosEfetivos(s.visao, s.filtros, s.categoriaAberta) : undefined
      })
      const data = new Date().toISOString().slice(0, 10)
      downloadText({ name: `links-${modo}-${data}.json`, mime: 'application/json', content: JSON.stringify(r.arquivo, null, 2) })
      onAviso(t('links.exp.feito', { count: r.arquivo.links.length }) + (r.omitidos ? ` ${t('links.exp.omitidos', { count: r.omitidos })}` : ''))
      onClose()
    } catch (e) {
      setErro(mensagemDe(e))
      setOcupado(false)
    }
  }

  const opcao = (v: Escopo, rotulo: string): React.ReactElement => (
    <label className="lk-check">
      <input type="radio" name="lk-exp-escopo" checked={escopo === v} onChange={() => setEscopo(v)} />
      {rotulo}
    </label>
  )
  return (
    <Modal titulo={t('links.exp.titulo')} onClose={onClose}>
      <div className="lk-form">
        {opcao('tudo', t('links.exp.tudo'))}
        {opcao('filtros', t('links.exp.resultado'))}
        {s.selecao.length > 0 && opcao('ids', t('links.exp.selecionados', { count: s.selecao.length }))}
        <label className="lk-check">
          <input type="radio" name="lk-exp-modo" checked={modo === 'integral'} onChange={() => setModo('integral')} />
          {t('links.exp.integral')}
        </label>
        <label className="lk-check">
          <input type="radio" name="lk-exp-modo" checked={modo === 'compartilhar'} onChange={() => setModo('compartilhar')} />
          {t('links.exp.compartilhar')}
        </label>
        <p className="lk-aviso">{modo === 'integral' ? t('links.exp.avisoIntegral') : t('links.exp.avisoCompartilhar')}</p>
        {erro && <p className="lk-erro" role="alert">{erro}</p>}
      </div>
      <div className="modal-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          {t('links.ia.cancelar')}
        </button>
        <button type="button" className="btn btn-primary" disabled={ocupado} onClick={() => void exportar()}>
          {t('links.exp.baixar')}
        </button>
      </div>
    </Modal>
  )
}
