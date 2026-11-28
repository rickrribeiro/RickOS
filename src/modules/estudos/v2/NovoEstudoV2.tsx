import React, { useEffect, useState } from 'react'
import { t } from '../../../i18n'
import type { NivelEspecifico } from '../../../../shared/calibracaoInicial'
import { aplicarBriefing } from '../../../../shared/briefingEstudo'
import { BriefingMemoria } from './BriefingMemoria'
import { EsclarecerDepois } from './CalibracaoV2'
import { GRANULARIDADES, type Granularidade } from '../../../../shared/granularidade'

/**
 * Criação (sem `topicId`) ou edição de um tópico no motor v2 (piloto). O v1 continua o padrão em "＋ Tópico".
 * Editar grava uma nova versão do perfil declarado; o currículo e as aulas existentes não são refeitos.
 */
export function NovoEstudoV2({ topicId, onClose, onCriado, onSalvo }: { topicId?: number; onClose: () => void; onCriado?: (topicId: number) => void; onSalvo?: () => void }): React.ReactElement {
  const editando = topicId != null
  const [carregado, setCarregado] = useState(!editando)
  const [incAbertas, setIncAbertas] = useState<{ id: string; descricao: string; impactoNoCurriculo: string }[]>([])
  const [respondidas, setRespondidas] = useState<{ pergunta: string; resposta: string }[]>([])
  const [nome, setNome] = useState('')
  const [tipoEstudo, setTipo] = useState<'engenharia' | 'idioma' | 'outro'>('engenharia')
  const [idiomaAlvo, setIdiomaAlvo] = useState('')
  const [idiomaExplicacao, setIdiomaExplicacao] = useState('pt-BR')
  const [pedido, setPedido] = useState('')
  const [objetivo, setObjetivo] = useState('')
  const [jaSei, setJaSei] = useState('')
  const [nivel, setNivel] = useState<NivelEspecifico | ''>('')
  const [adjacentes, setAdjacentes] = useState('')
  const [restricoes, setRestricoes] = useState('')
  const [decisoes, setDecisoes] = useState('')
  const [granularidade, setGranularidade] = useState<Granularidade | ''>('')
  const [prefDescricao, setPrefDescricao] = useState('')
  const [perfil, setPerfil] = useState<'sol' | 'astra'>('sol')
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const linhas = (s: string): string[] => s.split('\n').map((x) => x.trim()).filter(Boolean)

  // edição: preenche com o perfil vigente
  useEffect(() => {
    if (topicId == null) return
    window.api.estudos
      .v2Painel(topicId)
      .then((p) => {
        const pf = p.perfil
        setNome(p.topico.nome)
        setTipo(pf.tipoEstudo)
        setIdiomaAlvo(pf.idiomaAlvo ?? '')
        setIdiomaExplicacao(pf.idiomaExplicacao || 'pt-BR')
        setPedido(pf.pedidoOriginal)
        setObjetivo(pf.objetivoFormacao)
        setJaSei(pf.perfil.declarado.conhecimentoEspecifico)
        setNivel(pf.perfil.declarado.nivelEspecifico ?? '')
        setAdjacentes(pf.perfil.declarado.conhecimentosAdjacentes.join('\n'))
        setRestricoes(pf.restricoes.declaradas.join('\n'))
        setDecisoes(pf.restricoes.decisoesReservadas.join('\n'))
        setGranularidade(pf.restricoes.preferencias?.granularidade ?? '')
        setPrefDescricao(pf.restricoes.preferencias?.descricao ?? '')
        setPerfil(p.arquitetoPerfil)
        setIncAbertas(pf.perfil.calibracao?.incertezasResiduais ?? [])
        setRespondidas((pf.perfil.declarado.esclarecimentos ?? []).map((x) => ({ pergunta: x.pergunta, resposta: x.resposta })))
        setCarregado(true)
      })
      .catch((e: unknown) => setErro(e instanceof Error ? e.message : String(e)))
  }, [topicId])

  async function criar(): Promise<void> {
    if (!nome.trim() || !pedido.trim() || !objetivo.trim()) return setErro(t('mp.obrigatorios'))
    setSalvando(true)
    try {
      const dados = {
        nome,
        tipoEstudo,
        idiomaExplicacao,
        idiomaAlvo: tipoEstudo === 'idioma' ? idiomaAlvo : null,
        pedidoOriginal: pedido,
        objetivoFormacao: objetivo,
        conhecimentoEspecifico: jaSei,
        nivelEspecifico: nivel || null,
        conhecimentosAdjacentes: linhas(adjacentes),
        restricoes: linhas(restricoes),
        decisoesReservadas: linhas(decisoes),
        granularidade: granularidade || null,
        preferenciaDescricao: prefDescricao.trim() || null,
        arquitetoPerfil: perfil
      }
      if (topicId != null) {
        await window.api.estudos.v2AtualizarTopico(topicId, dados)
        onSalvo?.()
      } else onCriado?.(await window.api.estudos.v2CriarTopico(dados))
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
      setSalvando(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal study-modal mp-novo" onClick={(e) => e.stopPropagation()}>
        <h2>{editando ? t('mp.editarTopicoTitulo') : t('mp.novoTitulo')}</h2>
        <p className="mp-dica">{editando ? t('mp.editarTopicoDica') : t('mp.novoDica')}</p>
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
        <BriefingMemoria
          pedido={{ nome, tipoEstudo, idiomaAlvo: tipoEstudo === 'idioma' ? idiomaAlvo : null, pedido, objetivo }}
          onAplicar={(aprovadas) => {
            const f = aplicarBriefing({ objetivo, jaSei, adjacentes, restricoes }, aprovadas)
            setObjetivo(f.objetivo)
            setJaSei(f.jaSei)
            setAdjacentes(f.adjacentes)
            setRestricoes(f.restricoes)
          }}
        />
        <div className="editor-field">
          <label>{t('mp.nivel')}</label>
          <select value={nivel} onChange={(e) => setNivel(e.target.value as NivelEspecifico | '')}>
            <option value="">{t('mp.nivel.naoInformar')}</option>
            {(['nenhum', 'basico', 'intermediario', 'avancado'] as const).map((n) => (
              <option key={n} value={n}>{t(`mp.nivel.${n}` as 'mp.nivel.nenhum')}</option>
            ))}
          </select>
          <span className="mp-dica">{t('mp.nivelDica')}</span>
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
          <label>{t('mp.gran.titulo')}</label>
          <select value={granularidade} onChange={(e) => setGranularidade(e.target.value as Granularidade | '')}>
            <option value="">{t('mp.gran.naoInformar')}</option>
            {GRANULARIDADES.map((g) => (
              <option key={g} value={g}>{t(`mp.gran.${g}` as 'mp.gran.focada')}</option>
            ))}
          </select>
          <span className="mp-dica">{t('mp.gran.dica')}</span>
          <input placeholder={t('mp.gran.descricao')} value={prefDescricao} maxLength={1000} onChange={(e) => setPrefDescricao(e.target.value)} />
        </div>
        <div className="editor-field">
          <label>{t('mp.perfilArquiteto')}</label>
          <select value={perfil} onChange={(e) => setPerfil(e.target.value as 'sol' | 'astra')}>
            <option value="sol">{t('mp.perfilSol')}</option>
            <option value="astra">{t('mp.perfilAstra')}</option>
          </select>
        </div>
        {editando && topicId != null && (respondidas.length > 0 || incAbertas.length > 0) && (
          <div className="editor-field">
            {respondidas.length > 0 && (
              <>
                <label>{t('mp.esc.respondidas')}</label>
                <ul className="mp-dica">{respondidas.map((x, i) => <li key={i}>{x.pergunta} → {x.resposta}</li>)}</ul>
              </>
            )}
            <EsclarecerDepois
              topicId={topicId}
              incertezas={incAbertas}
              acao={async (fn) => {
                try {
                  await fn()
                  const p = await window.api.estudos.v2Painel(topicId)
                  setIncAbertas(p.perfil.perfil.calibracao?.incertezasResiduais ?? [])
                  setRespondidas((p.perfil.perfil.declarado.esclarecimentos ?? []).map((x) => ({ pergunta: x.pergunta, resposta: x.resposta })))
                } catch (e) {
                  setErro(e instanceof Error ? e.message : String(e))
                }
              }}
            />
          </div>
        )}
        {erro && <p className="mp-erro">{erro}</p>}
        <div className="modal-actions">
          <button className="btn btn-secondary" onClick={onClose}>{t('mp.cancelar')}</button>
          <button className="btn btn-primary" onClick={criar} disabled={salvando || !carregado}>{editando ? t('mp.salvar') : t('mp.criar')}</button>
        </div>
      </div>
    </div>
  )
}
