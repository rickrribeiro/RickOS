import React from 'react'
import { t } from '../../../i18n'

export type ModoEstudo = 'guiado' | 'livre'

/**
 * Primeiro passo de "Novo estudo": duas experiências complementares, não duas versões.
 * Guiado = o rickOS ensina (currículo, aulas, prática, tutor, avaliação).
 * Livre = o rickOS acompanha o que se estuda fora (cursos, livros, documentação, vídeos).
 */
export function EscolhaModoEstudo({ onEscolher, onClose }: { onEscolher: (m: ModoEstudo) => void; onClose: () => void }): React.ReactElement {
  const opcoes: { modo: ModoEstudo; icone: string; itens: string[] }[] = [
    { modo: 'guiado', icone: '🧭', itens: [t('est.modo.guiado.i1'), t('est.modo.guiado.i2'), t('est.modo.guiado.i3'), t('est.modo.guiado.i4')] },
    { modo: 'livre', icone: '📚', itens: [t('est.modo.livre.i1'), t('est.modo.livre.i2'), t('est.modo.livre.i3'), t('est.modo.livre.i4')] }
  ]
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal study-modal study-modo-modal" onClick={(e) => e.stopPropagation()}>
        <h2>{t('est.modo.titulo')}</h2>
        <p className="study-hint">{t('est.modo.subtitulo')}</p>
        <div className="study-modo-opcoes">
          {opcoes.map((o) => (
            <button key={o.modo} className="study-modo-opcao" onClick={() => onEscolher(o.modo)}>
              <span className="study-modo-cab">
                <span aria-hidden>{o.icone}</span> <strong>{t(`est.modo.${o.modo}.nome` as 'est.modo.guiado.nome')}</strong>
              </span>
              <span className="study-modo-para">{t(`est.modo.${o.modo}.para` as 'est.modo.guiado.para')}</span>
              <ul>
                {o.itens.map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
              <span className="study-modo-nota">{t(`est.modo.${o.modo}.nota` as 'est.modo.guiado.nota')}</span>
            </button>
          ))}
        </div>
        <div className="modal-actions">
          <button className="btn btn-secondary" onClick={onClose}>{t('estudos.cancelar')}</button>
        </div>
      </div>
    </div>
  )
}
