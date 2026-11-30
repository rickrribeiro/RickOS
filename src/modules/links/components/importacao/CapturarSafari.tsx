import React, { useState } from 'react'
import type { AbaSafari, ErroSafari, JanelaSafari, MotivoMantida, PedidoFechar } from '../../../../../shared/links/safari'
import type { PreviaImportacao, ResultadoImportacao } from '../../../../../shared/links/tipos'
import { fmtDateTime, t } from '../../../../i18n'
import { Modal, mensagemDe } from '../ui'
import { acaoDe, decisoesDe, novoReqId, opcoesPadrao, PreviaImportacaoView, type Escolhas, type OpcoesLote } from './PreviaImportacao'
import type { AcoesPosImportacao } from './Importar'

/**
 * Capturar abas do Safari (LK-308) — só no app desktop do macOS (`window.desktop.safari`).
 * 1) explica a limitação (o JXA não distingue janela privada); 2) lista janelas SEM ler abas; 3) o usuário escolhe
 * cada janela e confirma que não é privada (ou dá uma autorização consciente para todas, só nesta captura);
 * 4) lê URL/título/posição só dessas janelas → mesma prévia da importação; 5) salva (gravado no arquivo);
 * 6) se — e só se — o usuário marcou "fechar", fecha as abas salvas identificadas sem ambiguidade.
 * Nada vai para a IA; nada de conteúdo, cookies ou formulários; autorizações não ficam salvas.
 */
type Passo = 'aviso' | 'janelas' | 'previa' | 'resultado'

export function CapturarSafari({ onClose, acoes }: { onClose: () => void; acoes: AcoesPosImportacao }): React.ReactElement {
  const safari = window.desktop?.safari
  const [passo, setPasso] = useState<Passo>('aviso')
  const [janelas, setJanelas] = useState<JanelaSafari[]>([])
  const [escolhidas, setEscolhidas] = useState<Set<number>>(new Set())
  const [todasAutorizado, setTodasAutorizado] = useState(false)
  const [abas, setAbas] = useState<AbaSafari[]>([])
  const [ignoradas, setIgnoradas] = useState(0)
  const [previa, setPrevia] = useState<PreviaImportacao | null>(null)
  const [escolhas, setEscolhas] = useState<Escolhas>(new Map())
  const [opcoes, setOpcoes] = useState<OpcoesLote>(opcoesPadrao('inbox'))
  const [fechar, setFechar] = useState(false)
  const [naoFechar, setNaoFechar] = useState<Set<number>>(new Set())
  const [resultado, setResultado] = useState<{ imp: ResultadoImportacao; fechadas: number; mantidas: Array<{ pedido: PedidoFechar; motivo: MotivoMantida }>; erroFechar?: string } | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [reqId, setReqId] = useState<string | null>(null)
  const [sessaoSalva, setSessaoSalva] = useState<string | null>(null)

  const textoErro = (e: ErroSafari): string => t(`links.saf.erro.${e}`)

  async function listar(): Promise<void> {
    if (!safari) return
    setOcupado(true)
    setErro(null)
    const r = await safari.estado()
    setOcupado(false)
    if (!r.ok) return setErro(textoErro(r.erro))
    if (!r.dados.rodando) return setErro(textoErro('safari_fechado'))
    setJanelas(r.dados.janelas)
    setPasso('janelas')
  }

  async function ler(): Promise<void> {
    if (!safari) return
    setOcupado(true)
    setErro(null)
    try {
      const ids = [...escolhidas]
      const r = await safari.ler(ids)
      if (!r.ok) return setErro(textoErro(r.erro))
      const ordem = new Map(janelas.map((j) => [j.id, j.ordem]))
      const validas = r.dados.abas.filter((a) => /^https?:\/\//i.test(a.url))
      setIgnoradas(r.dados.abas.length - validas.length)
      setAbas(validas)
      if (!validas.length) return setErro(t('links.saf.nenhumaAba'))
      const p = await window.api.links.importPreviewItens(validas.map((a) => ({ url: a.url, titulo: a.titulo || null, grupo: t('links.saf.janelaN', { n: (ordem.get(a.janelaId) ?? 0) + 1 }) })))
      setPrevia(p)
      setEscolhas(new Map())
      setPasso('previa')
    } catch (e) {
      setErro(mensagemDe(e))
    } finally {
      setOcupado(false)
    }
  }

  /** L5: guarda as abas lidas como sessão (snapshot). Não cria links e não fecha nada. */
  async function salvarSessao(): Promise<void> {
    const nome = window.prompt(t('links.ses.nome'), t('links.saf.sessaoPadrao', { data: fmtDateTime(new Date(), { dateStyle: 'short', timeStyle: 'short' }) }))?.trim()
    if (!nome) return
    const ordem = new Map(janelas.map((j) => [j.id, j.ordem]))
    const itens = [...abas]
      .sort((a, b) => (ordem.get(a.janelaId) ?? 0) - (ordem.get(b.janelaId) ?? 0) || a.posicao - b.posicao)
      .map((a) => ({ url: a.url, title: a.titulo || null, windowIndex: ordem.get(a.janelaId) ?? 0 }))
    try {
      const s = await window.api.links.sessaoCriar({ name: nome, source: 'safari', itens })
      setSessaoSalva(t('links.ses.salva', { nome: s.name, count: s.itens }))
    } catch (e) {
      setErro(mensagemDe(e))
    }
  }

  async function confirmar(): Promise<void> {
    if (!previa || !safari) return
    const id = reqId ?? novoReqId()
    setReqId(id)
    setOcupado(true)
    setErro(null)
    try {
      const r = await window.api.links.importAplicar(previa.id, decisoesDe(previa, escolhas, opcoes, id))
      if ('previaMudou' in r) {
        setPrevia(r.previa)
        setReqId(null)
        return setErro(t('links.imp.previaMudou'))
      }
      // aqui o salvamento JÁ está gravado no arquivo (o servidor só responde depois do saveDb)
      let fechadas = 0
      let mantidas: Array<{ pedido: PedidoFechar; motivo: MotivoMantida }> = []
      let erroFechar: string | undefined
      if (fechar) {
        const pedidos = r.porItem
          .filter((x) => (x.resultado === 'criado' || x.resultado === 'reutilizado' || x.resultado === 'completado') && !naoFechar.has(x.i))
          .map((x) => ({ janelaId: abas[x.i].janelaId, url: abas[x.i].url, titulo: abas[x.i].titulo }))
        if (pedidos.length) {
          const f = await safari.fechar(pedidos)
          if (f.ok) {
            fechadas = f.dados.fechadas.length
            mantidas = f.dados.mantidas
          } else erroFechar = textoErro(f.erro)
        }
      }
      setResultado({ imp: r, fechadas, mantidas, erroFechar })
      setPasso('resultado')
    } catch (e) {
      setErro(`${mensagemDe(e)} ${t('links.saf.nadaFechado')}`)
    } finally {
      setOcupado(false)
    }
  }

  const alternar = (id: number, on: boolean): void => setEscolhidas((s) => {
    const n = new Set(s)
    if (on) n.add(id)
    else n.delete(id)
    return n
  })

  return (
    <Modal titulo={t('links.saf.titulo')} onClose={onClose} largo>
      {!safari ? (
        <p className="lk-confirma">{t('links.saf.soDesktop')}</p>
      ) : passo === 'aviso' ? (
        <div className="lk-form">
          <p className="lk-confirma">{t('links.saf.explicacao')}</p>
          <p className="lk-aviso lk-saf-privada">⚠️ {t('links.saf.limitePrivada')}</p>
          <p className="lk-aviso">{t('links.saf.permissao')}</p>
          {erro && <p className="lk-erro" role="alert">{erro}</p>}
          <div className="modal-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              {t('links.acao.cancelar')}
            </button>
            <button type="button" className="btn btn-primary" disabled={ocupado} onClick={() => void listar()}>
              {ocupado ? t('links.lista.carregando') : t('links.saf.verJanelas')}
            </button>
          </div>
        </div>
      ) : passo === 'janelas' ? (
        <div className="lk-form">
          <p className="lk-visao-desc">{t('links.saf.escolhaJanelas')}</p>
          <ul className="lk-saf-janelas">
            {janelas.map((j) => (
              <li key={j.id}>
                <label className="lk-check">
                  <input type="checkbox" checked={escolhidas.has(j.id)} onChange={(e) => alternar(j.id, e.target.checked)} />
                  {t('links.saf.janelaLinha', { n: j.ordem + 1, count: j.abas })}
                </label>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void safari.mostrar(j.id)}>
                  {t('links.saf.mostrar')}
                </button>
              </li>
            ))}
          </ul>
          <p className="lk-aviso">{t('links.saf.confirmeNaoPrivada')}</p>
          <label className="lk-check lk-saf-todas">
            <input type="checkbox" checked={todasAutorizado} onChange={(e) => setTodasAutorizado(e.target.checked)} />
            {t('links.saf.autorizoTodas')}
          </label>
          {todasAutorizado && (
            <button type="button" className="lk-link" onClick={() => setEscolhidas(new Set(janelas.map((j) => j.id)))}>
              {t('links.saf.marcarTodas')}
            </button>
          )}
          {erro && <p className="lk-erro" role="alert">{erro}</p>}
          <div className="modal-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              {t('links.acao.cancelar')}
            </button>
            <button type="button" className="btn btn-primary" disabled={!escolhidas.size || ocupado} onClick={() => void ler()}>
              {ocupado ? t('links.lista.carregando') : t('links.saf.lerAbas', { count: escolhidas.size })}
            </button>
          </div>
        </div>
      ) : passo === 'previa' && previa ? (
        <>
          {ignoradas > 0 && <p className="lk-aviso">{t('links.saf.ignoradas', { count: ignoradas })}</p>}
          <PreviaImportacaoView
            previa={previa}
            escolhas={escolhas}
            setEscolhas={setEscolhas}
            opcoes={opcoes}
            setOpcoes={setOpcoes}
            onPreviaAtualizada={setPrevia}
            extraItem={(it) =>
              fechar && it.status !== 'invalido' && acaoDe(it, escolhas) !== 'ignorar' ? (
                <label className="lk-check lk-saf-fechar-item" title={t('links.saf.fecharEsta')}>
                  <input type="checkbox" checked={!naoFechar.has(it.i)} onChange={(e) => setNaoFechar((s) => { const n = new Set(s); if (e.target.checked) n.delete(it.i); else n.add(it.i); return n })} />
                  {t('links.saf.fechar')}
                </label>
              ) : null
            }
          />
          <label className="lk-check lk-saf-fechar">
            <input type="checkbox" checked={fechar} onChange={(e) => setFechar(e.target.checked)} />
            {t('links.saf.fecharDepois')}
          </label>
          {fechar && <p className="lk-aviso">{t('links.saf.regrasFechar')}</p>}
          {erro && <p className="lk-erro" role="alert">{erro}</p>}
          {sessaoSalva && <p className="lk-aviso" role="status">✓ {sessaoSalva} {t('links.saf.sessaoNaoFecha')}</p>}
          <div className="modal-actions">
            <button type="button" className="btn btn-secondary" onClick={() => setPasso('janelas')}>
              {t('links.imp.voltar')}
            </button>
            <button type="button" className="btn btn-secondary" disabled={ocupado || !!sessaoSalva} onClick={() => void salvarSessao()} title={t('links.saf.sessaoDica')}>
              🪟 {t('links.saf.salvarSessao')}
            </button>
            <button type="button" className="btn btn-primary" disabled={ocupado} onClick={() => void confirmar()}>
              {ocupado ? t('links.acao.salvando') : fechar ? t('links.saf.salvarEFechar') : t('links.saf.salvar')}
            </button>
          </div>
        </>
      ) : resultado ? (
        <div className="lk-imp-resultado" role="status">
          <h3>{t('links.saf.concluida')}</h3>
          <ul>
            <li>{t('links.saf.res.abas', { count: abas.length })}</li>
            <li>{t('links.imp.res.criados', { count: resultado.imp.criados })}</li>
            {resultado.imp.reutilizados > 0 && <li>{t('links.imp.res.reutilizados', { count: resultado.imp.reutilizados })}</li>}
            {resultado.imp.ignorados > 0 && <li>{t('links.imp.res.ignorados', { count: resultado.imp.ignorados })}</li>}
            {fechar && <li>{t('links.saf.res.fechadas', { count: resultado.fechadas })}</li>}
            {fechar && resultado.mantidas.length > 0 && (
              <li>
                {t('links.saf.res.mantidas', { count: resultado.mantidas.length })}
                <ul>
                  {Object.entries(resultado.mantidas.reduce<Record<string, number>>((m, x) => ((m[x.motivo] = (m[x.motivo] ?? 0) + 1), m), {})).map(([motivo, n]) => (
                    <li key={motivo}>
                      {t(`links.saf.motivo.${motivo as MotivoMantida}`)}: {n}
                    </li>
                  ))}
                </ul>
              </li>
            )}
            {resultado.erroFechar && <li className="lk-erro">{resultado.erroFechar}</li>}
          </ul>
          <div className="modal-actions lk-imp-final">
            {resultado.imp.criados > 0 && (
              <button type="button" className="btn btn-secondary" onClick={() => (acoes.verImportados(resultado.imp.importId), onClose())}>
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
      ) : null}
    </Modal>
  )
}
