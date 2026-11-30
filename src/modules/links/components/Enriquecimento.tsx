import React, { useEffect, useState } from 'react'
import type { LinkV2, Relacionado } from '../../../../shared/links/tipos'
import { fmtDate, t } from '../../../i18n'
import { useLinksStore } from '../store/linksStore'
import type { AcoesLista } from './ListaLinks'
import { Avatar, Modal, mensagemDe } from './ui'

/**
 * L7/L8 na interface: confirmar enriquecimento (IA manual), resumo no editor, relacionados (regras; IA só por
 * botão), vínculo com Estudos e "Criar tarefa no Inbox".
 */

/** Confirmação antes de gerar/atualizar resumos: quantidade, motor/modelo, o que é enviado e o que fica. */
export function ConfirmarEnriquecimento({ ids, onClose, onIniciado }: { ids: number[]; onClose: () => void; onIniciado: (j: Awaited<ReturnType<typeof window.api.links.enriquecer>>) => void }): React.ReactElement {
  const [est, setEst] = useState<Awaited<ReturnType<typeof window.api.links.enriquecerEstimar>> | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  useEffect(() => void window.api.links.enriquecerEstimar(ids).then(setEst).catch((e) => setErro(mensagemDe(e))), [ids.join(',')])
  async function iniciar(): Promise<void> {
    try {
      onIniciado(await window.api.links.enriquecer(ids))
      onClose()
    } catch (e) {
      setErro(mensagemDe(e))
    }
  }
  return (
    <Modal titulo={t('links.enr.confirmarTitulo')} onClose={onClose}>
      {erro && <p className="lk-erro" role="alert">{erro}</p>}
      {est && (
        <div className="lk-form">
          <p className="lk-confirma">{t('links.enr.resumo', { count: est.quantidade, motor: est.motor, modelo: est.modelo || t('links.ia.padrao') })}</p>
          <p className="lk-aviso">{t('links.enr.oQueVai')}</p>
          <p className="lk-aviso">{t('links.enr.oQueFica')}</p>
          {est.internos > 0 && <p className="lk-aviso">{t('links.enr.internos', { count: est.internos })}</p>}
          <p className="lk-aviso">{t('links.ia.retencao')}</p>
        </div>
      )}
      <div className="modal-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          {t('links.ia.cancelar')}
        </button>
        <button type="button" className="btn btn-primary" disabled={!est} onClick={() => void iniciar()}>
          {t('links.enr.iniciar', { count: est?.quantidade ?? ids.length })}
        </button>
      </div>
    </Modal>
  )
}

/** Resumo salvo de um link (no editor): ver, atualizar (IA, com confirmação) ou remover. */
export function ResumoBloco({ link, onAtualizar, onAviso }: { link: LinkV2; onAtualizar: () => void; onAviso: (m: string) => void }): React.ReactElement {
  const [removido, setRemovido] = useState(false)
  const r = removido ? null : link.resumo
  return (
    <div className="editor-field lk-resumo">
      <span>{t('links.enr.titulo')}</span>
      {r ? (
        <>
          <p className="lk-resumo-texto">{r.summary}</p>
          {r.keyPoints.length > 0 && (
            <ul className="lk-resumo-pontos">
              {r.keyPoints.map((k) => (
                <li key={k}>{k}</li>
              ))}
            </ul>
          )}
          {r.keywords.length > 0 && (
            <div className="lk-linha-meta">
              {r.keywords.map((k) => (
                <span key={k} className="lk-chip">
                  {k}
                </span>
              ))}
            </div>
          )}
          <small className="lk-visao-desc">{t('links.enr.geradoEm', { data: fmtDate(r.generatedAt) })}</small>
        </>
      ) : (
        <small className="lk-visao-desc">{link.interno ? t('links.enr.semInterno') : t('links.enr.semResumo')}</small>
      )}
      {!link.interno && (
        <div className="lk-linha-campo">
          <button type="button" className="btn btn-secondary btn-sm" onClick={onAtualizar}>
            ✨ {r ? t('links.enr.atualizar') : t('links.enr.gerar')}
          </button>
          {r && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() =>
                void window.api.links
                  .resumoRemover(link.id)
                  .then(() => setRemovido(true))
                  .catch((e) => onAviso(mensagemDe(e)))
              }
            >
              {t('links.enr.remover')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** Relacionados por regras; "Analisar com IA" é uma segunda ação explícita (nada é gravado). */
export function Relacionados({ link, acoes, onClose }: { link: LinkV2; acoes: AcoesLista; onClose: () => void }): React.ReactElement {
  const [lista, setLista] = useState<Relacionado[] | null>(null)
  const [comIa, setComIa] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [confirmandoIa, setConfirmandoIa] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  useEffect(() => void window.api.links.relacionados(link.id).then(setLista).catch((e) => setErro(mensagemDe(e))), [link.id])
  async function analisar(): Promise<void> {
    setConfirmandoIa(false)
    setOcupado(true)
    setErro(null)
    try {
      setLista(await window.api.links.relacionarIa(link.id))
      setComIa(true)
    } catch (e) {
      setErro(mensagemDe(e))
    } finally {
      setOcupado(false)
    }
  }
  return (
    <Modal titulo={t('links.rel.titulo', { titulo: link.title })} onClose={onClose} largo>
      <p className="lk-visao-desc">{comIa ? t('links.rel.daIa') : t('links.rel.regras')}</p>
      {erro && <p className="lk-erro" role="alert">{erro}</p>}
      {lista && !lista.length && <p className="empty-hint">{t('links.rel.nenhum')}</p>}
      <ul className="lk-hoje">
        {lista?.map((r) => (
          <li key={r.link.id}>
            <Avatar dominio={r.link.domain} titulo={r.link.title} />
            <button type="button" className="lk-titulo" onClick={() => acoes.abrir([r.link])} disabled={!r.link.abrir} title={r.link.urlExibicao}>
              {r.link.title}
            </button>
            <span className="lk-hoje-meta">{r.motivos.join(' · ')}</span>
          </li>
        ))}
      </ul>
      {confirmandoIa && <p className="lk-aviso">{t('links.rel.iaAviso')}</p>}
      <div className="modal-actions">
        {!comIa && lista && lista.length > 0 && (
          <button type="button" className="btn btn-secondary" disabled={ocupado} onClick={() => (confirmandoIa ? void analisar() : setConfirmandoIa(true))}>
            ✨ {ocupado ? t('links.rel.analisando') : confirmandoIa ? t('links.rel.confirmarIa') : t('links.rel.analisarIa')}
          </button>
        )}
        <button type="button" className="btn btn-primary" onClick={onClose}>
          {t('links.acao.fechar')}
        </button>
      </div>
    </Modal>
  )
}

/** Estudos de um link (marca/desmarca) ou de vários (vincula todos a um tópico). Remover não exclui o link. */
export function EstudosDoLink({ linkIds, onClose, onAviso }: { linkIds: number[]; onClose: () => void; onAviso: (m: string) => void }): React.ReactElement {
  const { estudos } = useLinksStore()
  const [marcados, setMarcados] = useState<Set<number>>(new Set())
  const unico = linkIds.length === 1
  useEffect(() => {
    if (unico) void window.api.links.estudosDoLink(linkIds[0]).then((ids) => setMarcados(new Set(ids)))
  }, [linkIds[0]])
  async function alternar(id: number): Promise<void> {
    try {
      if (unico) {
        const novo = new Set(marcados)
        if (novo.has(id)) novo.delete(id)
        else novo.add(id)
        setMarcados(new Set(await window.api.links.estudosDefinir(linkIds[0], [...novo])))
      } else {
        const n = await window.api.links.estudoVincular(linkIds, id)
        setMarcados((s) => new Set(s).add(id))
        onAviso(t('links.est.vinculados', { count: n }))
      }
    } catch (e) {
      onAviso(mensagemDe(e))
    }
  }
  return (
    <Modal titulo={unico ? t('links.est.tituloUm') : t('links.est.tituloN', { count: linkIds.length })} onClose={onClose}>
      {!estudos.length && <p className="lk-visao-desc">{t('links.est.vazio')}</p>}
      <ul className="lk-col-escolha">
        {estudos.map((e) => (
          <li key={e.id}>
            <label className="lk-check">
              <input type="checkbox" checked={marcados.has(e.id)} onChange={() => void alternar(e.id)} />
              {e.name}
            </label>
          </li>
        ))}
      </ul>
      <div className="modal-actions">
        <button type="button" className="btn btn-primary" onClick={onClose}>
          {t('links.acao.fechar')}
        </button>
      </div>
    </Modal>
  )
}

/** "Criar tarefa no Inbox": o usuário revisa título e descrição; a tarefa guarda o endereço do link. */
export function CriarTarefa({ link, onClose, onAviso }: { link: LinkV2; onClose: () => void; onAviso: (m: string) => void }): React.ReactElement {
  const [titulo, setTitulo] = useState(link.title)
  const [descricao, setDescricao] = useState(link.description ?? '')
  const [erro, setErro] = useState<string | null>(null)
  async function criar(): Promise<void> {
    try {
      await window.api.links.tarefaCriar(link.id, titulo, descricao.trim() || null)
      onAviso(t('links.tar.criada', { titulo }))
      onClose()
    } catch (e) {
      setErro(mensagemDe(e))
    }
  }
  return (
    <Modal titulo={t('links.tar.titulo')} onClose={onClose}>
      <div className="lk-form">
        <label className="editor-field">
          <span>{t('links.campo.titulo')}</span>
          <input value={titulo} autoFocus onChange={(e) => setTitulo(e.target.value)} />
        </label>
        <label className="editor-field">
          <span>{t('links.tar.descricao')}</span>
          <textarea rows={3} value={descricao} onChange={(e) => setDescricao(e.target.value)} />
        </label>
        <p className="lk-visao-desc">{t('links.tar.referencia')}</p>
        {erro && <p className="lk-erro" role="alert">{erro}</p>}
      </div>
      <div className="modal-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          {t('links.ia.cancelar')}
        </button>
        <button type="button" className="btn btn-primary" disabled={!titulo.trim()} onClick={() => void criar()}>
          {t('links.tar.criar')}
        </button>
      </div>
    </Modal>
  )
}
