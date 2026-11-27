import React, { useState } from 'react'
import { t } from '../../../i18n'

/** Criação de um tópico no motor v2 (piloto). O v1 continua o padrão em "＋ Tópico". */
export function NovoEstudoV2({ onClose, onCriado }: { onClose: () => void; onCriado: (topicId: number) => void }): React.ReactElement {
  const [nome, setNome] = useState('')
  const [tipoEstudo, setTipo] = useState<'engenharia' | 'idioma' | 'outro'>('engenharia')
  const [idiomaAlvo, setIdiomaAlvo] = useState('')
  const [idiomaExplicacao, setIdiomaExplicacao] = useState('pt-BR')
  const [pedido, setPedido] = useState('')
  const [objetivo, setObjetivo] = useState('')
  const [jaSei, setJaSei] = useState('')
  const [adjacentes, setAdjacentes] = useState('')
  const [restricoes, setRestricoes] = useState('')
  const [decisoes, setDecisoes] = useState('')
  const [perfil, setPerfil] = useState<'sol' | 'astra'>('sol')
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const linhas = (s: string): string[] => s.split('\n').map((x) => x.trim()).filter(Boolean)

  async function criar(): Promise<void> {
    if (!nome.trim() || !pedido.trim() || !objetivo.trim()) return setErro(t('mp.obrigatorios'))
    setSalvando(true)
    try {
      const id = await window.api.estudos.v2CriarTopico({
        nome,
        tipoEstudo,
        idiomaExplicacao,
        idiomaAlvo: tipoEstudo === 'idioma' ? idiomaAlvo : null,
        pedidoOriginal: pedido,
        objetivoFormacao: objetivo,
        conhecimentoEspecifico: jaSei,
        conhecimentosAdjacentes: linhas(adjacentes),
        restricoes: linhas(restricoes),
        decisoesReservadas: linhas(decisoes),
        arquitetoPerfil: perfil
      })
      onCriado(id)
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
      setSalvando(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal study-modal mp-novo" onClick={(e) => e.stopPropagation()}>
        <h2>{t('mp.novoTitulo')}</h2>
        <p className="mp-dica">{t('mp.novoDica')}</p>
        <div className="editor-field">
          <label>{t('mp.nome')}</label>
          <input value={nome} onChange={(e) => setNome(e.target.value)} autoFocus />
        </div>
        <div className="editor-row">
          <div className="editor-field">
            <label>{t('mp.tipoEstudo')}</label>
            <select value={tipoEstudo} onChange={(e) => setTipo(e.target.value as typeof tipoEstudo)}>
              <option value="engenharia">{t('mp.tipo.engenharia')}</option>
              <option value="idioma">{t('mp.tipo.idioma')}</option>
              <option value="outro">{t('mp.tipo.outro')}</option>
            </select>
          </div>
          {tipoEstudo === 'idioma' && (
            <div className="editor-field">
              <label>{t('mp.idiomaAlvo')}</label>
              <input value={idiomaAlvo} onChange={(e) => setIdiomaAlvo(e.target.value)} />
            </div>
          )}
          <div className="editor-field">
            <label>{t('mp.idiomaExplicacao')}</label>
            <input value={idiomaExplicacao} onChange={(e) => setIdiomaExplicacao(e.target.value)} />
          </div>
        </div>
        <div className="editor-field">
          <label>{t('mp.pedido')}</label>
          <textarea rows={2} value={pedido} onChange={(e) => setPedido(e.target.value)} />
        </div>
        <div className="editor-field">
          <label>{t('mp.objetivo')}</label>
          <textarea rows={2} value={objetivo} onChange={(e) => setObjetivo(e.target.value)} />
        </div>
        <div className="editor-field">
          <label>{t('mp.jaSei')}</label>
          <textarea rows={2} value={jaSei} onChange={(e) => setJaSei(e.target.value)} />
        </div>
        <div className="editor-field">
          <label>{t('mp.adjacentes')}</label>
          <textarea rows={2} value={adjacentes} onChange={(e) => setAdjacentes(e.target.value)} />
        </div>
        <div className="editor-field">
          <label>{t('mp.restricoes')}</label>
          <textarea rows={2} value={restricoes} onChange={(e) => setRestricoes(e.target.value)} />
        </div>
        <div className="editor-field">
          <label>{t('mp.decisoes')}</label>
          <textarea rows={2} value={decisoes} onChange={(e) => setDecisoes(e.target.value)} />
        </div>
        <div className="editor-field">
          <label>{t('mp.perfilArquiteto')}</label>
          <select value={perfil} onChange={(e) => setPerfil(e.target.value as 'sol' | 'astra')}>
            <option value="sol">{t('mp.perfilSol')}</option>
            <option value="astra">{t('mp.perfilAstra')}</option>
          </select>
        </div>
        {erro && <p className="mp-erro">{erro}</p>}
        <div className="modal-actions">
          <button className="btn btn-secondary" onClick={onClose}>{t('mp.cancelar')}</button>
          <button className="btn btn-primary" onClick={criar} disabled={salvando}>{t('mp.criar')}</button>
        </div>
      </div>
    </div>
  )
}
