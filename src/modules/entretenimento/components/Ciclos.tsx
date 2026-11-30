import React, { useEffect, useState } from 'react'
import { ehLeitura, type Ciclo, type DetalheObra, type ObraResumo } from '../../../../shared/entretenimento'
import { fmtDate, fmtDateTime, t, type MessageKey } from '../../../i18n'
import { textoEvento, textoProgresso } from '../lib/rotulos'
import { useEntStore } from '../store/entStore'
import { Confirmar } from './ui'

/** "2026-03-04" no fuso local ↔ ISO ao meio-dia local (o dia não muda ao converter). */
const paraInput = (iso: string | null): string => {
  if (!iso) return ''
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const deInput = (v: string): string => {
  const [y, m, d] = v.split('-').map(Number)
  return new Date(y, m - 1, d, 12).toISOString()
}
const dia = (iso: string): string => fmtDate(iso, { day: 'numeric', month: 'short', year: 'numeric' })

/** Rótulo do botão de ciclo novo: reler / reassistir / assistir de novo (filme). */
export function rotuloNovoCiclo(o: ObraResumo): string {
  return ehLeitura(o.tipo) ? t('ent.det.reler') : o.tipo === 'filme' ? t('ent.ciclo.assistirDeNovo') : t('ent.det.reassistir')
}

/**
 * Ciclos de consumo da obra: o atual em destaque; os anteriores só para consulta (abrir um ciclo
 * antigo mostra o progresso e os eventos dele sem mexer no atual). Reassistir/reler abre um ciclo
 * novo na MESMA obra, e só aparece quando não há ciclo em andamento.
 */
export function Ciclos({ obra, det }: { obra: ObraResumo; det: DetalheObra | null }): React.ReactElement {
  const novoCiclo = useEntStore((s) => s.novoCiclo)
  const [aberto, setAberto] = useState<number | null>(null)
  const [confirma, setConfirma] = useState(false)
  const ciclos = det?.ciclos ?? []
  const temAtivo = ciclos.some((c) => !c.terminadoEm)
  return (
    <section className="ent-sec">
      <h4>
        {t('ent.det.ciclos')}
        {ciclos.length > 0 && !temAtivo && (
          <button type="button" className="btn btn-sm btn-secondary" onClick={() => setConfirma(true)}>
            {rotuloNovoCiclo(obra)}
          </button>
        )}
      </h4>
      {ciclos.length ? (
        <ul className="ent-ciclos">
          {ciclos.map((c) => (
            <LinhaCiclo key={c.id} obra={obra} ciclo={c} det={det!} aberto={aberto === c.id} onAlternar={() => setAberto((a) => (a === c.id ? null : c.id))} />
          ))}
        </ul>
      ) : (
        <p className="ent-vazio-p">{t('ent.ciclo.nenhum')}</p>
      )}
      {confirma && <Confirmar acao={rotuloNovoCiclo(obra)} texto={t('ent.ciclo.novoConfirma', { n: ciclos.length + 1 })} onClose={() => setConfirma(false)} onConfirm={() => novoCiclo(obra.id)} />}
    </section>
  )
}

function LinhaCiclo({ obra, ciclo: c, det, aberto, onAlternar }: { obra: ObraResumo; ciclo: Ciclo; det: DetalheObra; aberto: boolean; onAlternar: () => void }): React.ReactElement {
  const editar = useEntStore((s) => s.editarCiclo)
  const [inicio, setInicio] = useState(c.datasDoRegistro ? '' : paraInput(c.iniciadoEm))
  const [fim, setFim] = useState(c.datasDoRegistro ? '' : paraInput(c.terminadoEm))
  const [erro, setErro] = useState<string | null>(null)
  // acompanha o que está salvo (inclusive depois de uma edição recusada)
  const volta = (): void => {
    // datas do registro não são datas de consumo: os campos começam vazios para preencher as reais
    setInicio(c.datasDoRegistro ? '' : paraInput(c.iniciadoEm))
    setFim(c.datasDoRegistro ? '' : paraInput(c.terminadoEm))
  }
  useEffect(volta, [c.iniciadoEm, c.terminadoEm, c.datasDoRegistro])
  const ativo = !c.terminadoEm
  const eventos = det.eventos.filter((e) => e.cicloId === c.id)
  const prog = textoProgresso(obra.tipo, c.progresso)
  const resultado = ativo ? t('ent.ciclo.atual') : t(`ent.ciclo.resultado.${c.resultado ?? 'concluido'}` as MessageKey)
  const salvar = (): void => {
    const datas: { iniciadoEm?: string; terminadoEm?: string } = {}
    if (c.datasDoRegistro) {
      // datas reais de um ciclo registrado: grava quando as necessárias estiverem preenchidas
      if (!inicio || (!ativo && !fim)) return
      datas.iniciadoEm = deInput(inicio)
      if (!ativo) datas.terminadoEm = deInput(fim)
    } else {
      if (inicio && inicio !== paraInput(c.iniciadoEm)) datas.iniciadoEm = deInput(inicio)
      if (!ativo && fim && fim !== paraInput(c.terminadoEm)) datas.terminadoEm = deInput(fim)
    }
    if (!Object.keys(datas).length) return
    void editar(obra.id, c.id, datas)
      .then(() => setErro(null))
      .catch((e) => {
        setErro(e instanceof Error ? e.message : t('ent.erro.generico'))
        volta()
      })
  }
  return (
    <li className={`ent-ciclo ${ativo ? 'ativo' : ''} ${aberto ? 'aberto' : ''}`}>
      <button type="button" className="ent-ciclo-linha" onClick={onAlternar} aria-expanded={aberto}>
        <b>{t('ent.det.ciclo', { n: c.numero })}</b>
        <span className={`ent-ciclo-res r-${ativo ? 'ativo' : c.resultado}`}>{resultado}</span>
        <span className="ent-ciclo-datas" title={c.datasDoRegistro ? t('ent.ciclo.semDataDica', { data: dia(c.iniciadoEm) }) : undefined}>
          {c.datasDoRegistro ? t('ent.ciclo.semData') : ativo ? t('ent.ciclo.desde', { data: dia(c.iniciadoEm) }) : `${dia(c.iniciadoEm)} – ${dia(c.terminadoEm!)}`}
        </span>
        <span className="ent-ciclo-prog">{prog ?? '—'}</span>
      </button>
      {aberto && (
        <div className="ent-ciclo-corpo">
          <div className="ent-ciclo-datas-edit">
            <label>
              {t('ent.ciclo.inicio')}
              <input type="date" value={inicio} max={paraInput(new Date().toISOString())} onChange={(e) => setInicio(e.target.value)} onBlur={salvar} />
            </label>
            {!ativo && (
              <label>
                {t('ent.ciclo.fim')}
                <input type="date" value={fim} min={inicio} max={paraInput(new Date().toISOString())} onChange={(e) => setFim(e.target.value)} onBlur={salvar} />
              </label>
            )}
          </div>
          {erro && <p className="ent-erro">{erro}</p>}
          {eventos.length ? (
            <ul className="ent-eventos">
              {eventos.map((e) => (
                <li key={e.id} className={`k-${e.tipo}`}>
                  <span>{textoEvento(obra.tipo, e)}</span>
                  <time>{fmtDateTime(e.em, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</time>
                </li>
              ))}
            </ul>
          ) : (
            <p className="ent-vazio-p">{t('ent.ciclo.semEventos')}</p>
          )}
        </div>
      )}
    </li>
  )
}
