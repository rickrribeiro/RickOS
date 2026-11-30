import React, { useState } from 'react'
import { FINALIDADES, type OperacaoLote, type PreviaLote } from '../../../../shared/links/tipos'
import { t } from '../../../i18n'
import { useLinksStore } from '../store/linksStore'
import { TagPicker } from './TagPicker'
import { TitulosEmLote } from './BuscarTitulo'
import type { LinkV2 } from '../../../../shared/links/tipos'
import { Confirmar, Modal, mensagemDe } from './ui'

/**
 * Barra de operações em massa sobre a SELEÇÃO TEMPORÁRIA. Toda operação: prévia no servidor → confirmação com
 * o impacto real → aplicação com o token da prévia (se os links mudaram no meio, nova prévia é exigida).
 */
export function BulkBar({ onAbrir, onConcluido, onSugerirIa, onColecao, onSessao, onResumir, onEstudo }: { onAbrir: (ids: number[]) => void; onConcluido: (msg: string) => void; onSugerirIa?: (ids: number[]) => void; onColecao?: (ids: number[]) => void; onSessao?: (ids: number[]) => void; onResumir?: (ids: number[]) => void; onEstudo?: (ids: number[]) => void }): React.ReactElement | null {
  const { selecao, limparSelecao, categorias, tags, projetos, visao } = useLinksStore()
  const [pendente, setPendente] = useState<{ op: OperacaoLote; previa: PreviaLote } | null>(null)
  const [pedindoTags, setPedindoTags] = useState(false)
  const [novasTags, setNovasTags] = useState<string[]>([])
  const [erro, setErro] = useState<string | null>(null)
  const [titulos, setTitulos] = useState<LinkV2[] | null>(null)

  if (!selecao.length) return null

  async function preparar(op: OperacaoLote): Promise<void> {
    setErro(null)
    try {
      setPendente({ op, previa: await window.api.links.bulkPreview(selecao, op) })
    } catch (e) {
      setErro(mensagemDe(e))
    }
  }

  async function aplicar(): Promise<void> {
    if (!pendente) return
    try {
      const r = await window.api.links.bulkApply(selecao, pendente.op, pendente.previa.token)
      if (pendente.op.tipo === 'excluir') limparSelecao()
      onConcluido(t('links.lote.feito', { count: r.alterados }))
    } catch (e) {
      // estado mudou desde a prévia: mostra os números novos e pede nova confirmação
      try {
        const nova = await window.api.links.bulkPreview(selecao, pendente.op)
        setPendente({ op: pendente.op, previa: nova })
      } catch {
        /* mantém a prévia anterior; o erro abaixo explica */
      }
      throw e
    }
  }

  const escolha = (valor: string, fazer: (v: string) => void): void => {
    if (valor) fazer(valor)
  }

  return (
    <div className="lk-lote" role="toolbar" aria-label={t('links.lote.titulo')}>
      <strong>{t('links.lote.selecionados', { count: selecao.length })}</strong>
      <button type="button" className="btn btn-primary btn-sm" onClick={() => onAbrir(selecao)}>
        {t('links.lote.abrir')}
      </button>
      <select value="" onChange={(e) => escolha(e.target.value, (v) => void preparar({ tipo: 'finalidade', valor: v as never }))} aria-label={t('links.lote.finalidade')}>
        <option value="">{t('links.lote.finalidade')}</option>
        {FINALIDADES.map((f) => (
          <option key={f} value={f}>
            {t(`links.finalidade.${f}`)}
          </option>
        ))}
      </select>
      <select
        value=""
        onChange={(e) => escolha(e.target.value, (v) => void preparar({ tipo: 'categoria', valor: v === 'nenhuma' ? null : Number(v) }))}
        aria-label={t('links.lote.categoria')}
      >
        <option value="">{t('links.lote.categoria')}</option>
        <option value="nenhuma">{t('links.categoria.nenhuma')}</option>
        {categorias.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPedindoTags(true)}>
        {t('links.lote.tagsAdicionar')}
      </button>
      {tags.length > 0 && (
        <select value="" onChange={(e) => escolha(e.target.value, (v) => void preparar({ tipo: 'tags_remover', tagIds: [Number(v)] }))} aria-label={t('links.lote.tagsRemover')}>
          <option value="">{t('links.lote.tagsRemover')}</option>
          {tags.map((tg) => (
            <option key={tg.id} value={tg.id}>
              {tg.name}
            </option>
          ))}
        </select>
      )}
      {projetos.length > 0 && (
        <select
          value=""
          onChange={(e) =>
            escolha(e.target.value, (v) => {
              const [acao, id] = v.split(':')
              void preparar({ tipo: acao === 'add' ? 'projetos_adicionar' : 'projetos_remover', projectIds: [Number(id)] })
            })
          }
          aria-label={t('links.lote.projetos')}
        >
          <option value="">{t('links.lote.projetos')}</option>
          <optgroup label={t('links.lote.vincular')}>
            {projetos
              .filter((p) => !['encerrado', 'concluido'].includes(p.status ?? ''))
              .map((p) => (
                <option key={`a${p.id}`} value={`add:${p.id}`}>
                  {p.name}
                </option>
              ))}
          </optgroup>
          <optgroup label={t('links.lote.desvincular')}>
            {projetos.map((p) => (
              <option key={`r${p.id}`} value={`rem:${p.id}`}>
                {p.name}
              </option>
            ))}
          </optgroup>
        </select>
      )}
      {visao === 'arquivados' ? (
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void preparar({ tipo: 'restaurar' })}>
          {t('links.acao.restaurar')}
        </button>
      ) : (
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void preparar({ tipo: 'arquivar' })}>
          {t('links.acao.arquivar')}
        </button>
      )}
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        onClick={() => void window.api.links.getMany(selecao.slice(0, 50)).then(setTitulos).catch((e) => setErro(mensagemDe(e)))}
        title={t('links.titulo.loteDica')}
      >
        🔎 {t('links.titulo.buscarTitulos')}
      </button>
      {onColecao && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => onColecao(selecao)}>
          🧺 {t('links.col.botaoLote')}
        </button>
      )}
      {onEstudo && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => onEstudo(selecao)}>
          🎓 {t('links.est.botaoLote')}
        </button>
      )}
      {onResumir && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => onResumir(selecao.slice(0, 500))} title={t('links.enr.dicaLote')}>
          📝 {t('links.enr.botaoLote')}
        </button>
      )}
      {onSessao && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => onSessao(selecao)}>
          🪟 {t('links.ses.botaoLote')}
        </button>
      )}
      {onSugerirIa && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => onSugerirIa(selecao.slice(0, 500))} title={t('links.ia.dicaBotao')}>
          ✨ {t('links.ia.sugerir')}
        </button>
      )}
      <button type="button" className="btn btn-danger btn-sm" onClick={() => void preparar({ tipo: 'excluir' })}>
        {t('links.acao.excluir')}
      </button>
      <button type="button" className="btn btn-secondary btn-sm" onClick={limparSelecao}>
        {t('links.lote.limpar')}
      </button>
      {erro && (
        <span className="lk-erro" role="alert">
          {erro}
        </span>
      )}

      {titulos && <TitulosEmLote links={titulos} onClose={() => setTitulos(null)} onAviso={onConcluido} />}
      {pedindoTags && (
        <Modal titulo={t('links.lote.tagsAdicionar')} onClose={() => setPedindoTags(false)}>
          <TagPicker value={novasTags} onChange={setNovasTags} autoFocus />
          <div className="modal-actions">
            <button type="button" className="btn btn-secondary" onClick={() => setPedindoTags(false)}>
              {t('links.acao.cancelar')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!novasTags.length}
              onClick={() => {
                setPedindoTags(false)
                void preparar({ tipo: 'tags_adicionar', nomes: novasTags })
                setNovasTags([])
              }}
            >
              {t('links.lote.continuar')}
            </button>
          </div>
        </Modal>
      )}

      {pendente && (
        <Confirmar
          titulo={t(`links.lote.op.${pendente.op.tipo}`)}
          texto={
            pendente.previa.afetados === 0
              ? t('links.lote.nadaMuda')
              : t('links.lote.impacto', { count: pendente.previa.afetados, selecionados: pendente.previa.selecionados })
          }
          detalhe={
            <>
              {pendente.previa.amostra.length > 0 && (
                <ul className="lk-amostra">
                  {pendente.previa.amostra.map((a, i) => (
                    <li key={i}>{a}</li>
                  ))}
                  {pendente.previa.afetados > pendente.previa.amostra.length && <li>…</li>}
                </ul>
              )}
              {pendente.previa.ausentes > 0 && <p className="lk-aviso">{t('links.lote.ausentes', { count: pendente.previa.ausentes })}</p>}
              {pendente.op.tipo === 'excluir' && <p className="lk-aviso">{t('links.lote.excluirAviso')}</p>}
            </>
          }
          acao={t('links.lote.confirmar')}
          perigo={pendente.op.tipo === 'excluir'}
          onConfirm={aplicar}
          onClose={() => setPendente(null)}
        />
      )}
    </div>
  )
}
