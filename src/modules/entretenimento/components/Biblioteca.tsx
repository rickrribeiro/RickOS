import React, { useMemo, useState } from 'react'
import { STATUS_PESSOAL, type ObraResumo, type StatusPessoal } from '../../../../shared/entretenimento'
import { FILTRO_VAZIO, ORDENS, TIPOS_BIBLIOTECA, agrupar, filtroAtivo, generosDaColecao, listaIndividual, type FiltroBiblioteca, type Ordem } from '../../../../shared/entretenimentoBiblioteca'
import { t, type MessageKey } from '../../../i18n'
import { rotuloStatus, rotuloTipos } from '../lib/rotulos'
import { useEntStore } from '../store/entStore'
import { ImportarColecao } from './Importacao'
import { CardItem, LinhaObra } from './Itens'

type Vista = 'cards' | 'lista'
const ler = <T extends string>(k: string, validos: readonly T[], fb: T): T => {
  try {
    const v = localStorage.getItem(k) as T | null
    return v && validos.includes(v) ? v : fb
  } catch {
    return fb
  }
}
const gravar = (k: string, v: string): void => {
  try {
    localStorage.setItem(k, v)
  } catch {
    /* sem storage */
  }
}

export function Biblioteca({
  onNova,
  onAbrirObra,
  onAbrirFranquia,
  filtroInicial
}: {
  onNova: () => void
  onAbrirObra: (o: ObraResumo) => void
  onAbrirFranquia: (id: number) => void
  /** Filtro já aplicado ao abrir (vindo da Visão geral). */
  filtroInicial?: Partial<FiltroBiblioteca>
}): React.ReactElement {
  const obras = useEntStore((s) => s.obras)
  const franquias = useEntStore((s) => s.franquias)
  const [vista, setVista] = useState<Vista>(() => ler('rickos:ent:vista', ['cards', 'lista'] as const, 'cards'))
  const [ordem, setOrdem] = useState<Ordem>(() => ler('rickos:ent:ordem', ORDENS, 'atualizado'))
  const [f, setF] = useState<FiltroBiblioteca>(() => ({ ...FILTRO_VAZIO, ...filtroInicial }))
  const mudar = (p: Partial<FiltroBiblioteca>): void => setF((x) => ({ ...x, ...p }))
  const [importar, setImportar] = useState(false)

  const daBiblioteca = useMemo(() => obras.filter((o) => TIPOS_BIBLIOTECA.includes(o.tipo)), [obras])
  const generos = useMemo(() => generosDaColecao(daBiblioteca), [daBiblioteca])
  const temNovidades = useMemo(() => daBiblioteca.some((o) => o.novidades > 0), [daBiblioteca])
  const itens = useMemo(() => (vista === 'cards' ? agrupar(obras, franquias, f, ordem) : []), [vista, obras, franquias, f, ordem])
  const linhas = useMemo(() => (vista === 'lista' ? listaIndividual(obras, franquias, f, ordem) : []), [vista, obras, franquias, f, ordem])
  const ativo = filtroAtivo(f)
  const total = vista === 'lista' ? linhas.length : itens.reduce((n, i) => n + (i.tipo === 'obra' ? 1 : i.obras.length), 0)

  if (!daBiblioteca.length && !franquias.length)
    return (
      <div className="ent-vazia">
        <div className="ent-vazia-capas" aria-hidden>
          <span />
          <span />
          <span />
        </div>
        <h3>{t('ent.bib.vazia.titulo')}</h3>
        <p>{t('ent.bib.vazia.texto')}</p>
        <button type="button" className="btn btn-primary" onClick={onNova}>
          ＋ {t('ent.acao.adicionar')}
        </button>
        <button type="button" className="ent-limpar" onClick={() => setImportar(true)}>
          {t('ent.imp.ouImportar')}
        </button>
        {importar && <ImportarColecao onClose={() => setImportar(false)} />}
      </div>
    )

  return (
    <div className="ent-bib">
      <div className="ent-barra">
        <input type="search" className="ent-busca" value={f.busca} onChange={(e) => mudar({ busca: e.target.value })} placeholder={t('ent.bib.buscar')} aria-label={t('ent.bib.buscar')} />
        <div className="ent-seg" role="radiogroup">
          {(['cards', 'lista'] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={vista === v}
              className={vista === v ? 'on' : ''}
              onClick={() => {
                setVista(v)
                gravar('rickos:ent:vista', v)
              }}
            >
              {v === 'cards' ? t('ent.bib.vistaCards') : t('ent.bib.vistaLista')}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-secondary ent-so-desktop" onClick={() => setImportar(true)} title={t('ent.imp.titulo')}>
          {t('ent.imp.botao')}
        </button>
        <button type="button" className="btn btn-primary" onClick={onNova}>
          ＋ <span className="ent-so-desktop">{t('ent.acao.adicionar')}</span>
        </button>
      </div>

      <div className="ent-filtros">
        {TIPOS_BIBLIOTECA.map((tp) => (
          <button key={tp} type="button" className={`ent-chip ${f.tipos.includes(tp) ? 'on' : ''}`} aria-pressed={f.tipos.includes(tp)} onClick={() => mudar({ tipos: f.tipos.includes(tp) ? f.tipos.filter((x) => x !== tp) : [...f.tipos, tp] })}>
            {rotuloTipos(tp)}
          </button>
        ))}
        <button type="button" className={`ent-chip ${f.favoritos ? 'on' : ''}`} aria-pressed={f.favoritos} onClick={() => mudar({ favoritos: !f.favoritos })}>
          ♥ {t('ent.bib.favoritos')}
        </button>
        {temNovidades && (
          <button type="button" className={`ent-chip ${f.novidades ? 'on' : ''}`} aria-pressed={f.novidades} onClick={() => mudar({ novidades: !f.novidades })}>
            {t('ent.bib.novidades')}
          </button>
        )}
        <select value={f.status} onChange={(e) => mudar({ status: e.target.value as StatusPessoal | '' })} aria-label={t('ent.col.status')}>
          <option value="">{t('ent.bib.todosStatus')}</option>
          {STATUS_PESSOAL.map((s) => (
            <option key={s} value={s}>
              {s === 'quero' ? `${rotuloStatus('anime', s)} / ${rotuloStatus('manga', s)}` : rotuloStatus('anime', s)}
            </option>
          ))}
        </select>
        <select value={f.monitoramento} onChange={(e) => mudar({ monitoramento: e.target.value as FiltroBiblioteca['monitoramento'] })} aria-label={t('ent.bib.monitoramento')}>
          <option value="">{t('ent.bib.monitoramento')}</option>
          <option value="sim">{t('ent.bib.monitoradas')}</option>
          <option value="nao">{t('ent.bib.naoMonitoradas')}</option>
        </select>
        {generos.length > 0 && (
          <select value={f.genero} onChange={(e) => mudar({ genero: e.target.value })} aria-label={t('ent.form.generos')}>
            <option value="">{t('ent.bib.todosGeneros')}</option>
            {generos.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        )}
        <select
          value={ordem}
          onChange={(e) => {
            setOrdem(e.target.value as Ordem)
            gravar('rickos:ent:ordem', e.target.value)
          }}
          aria-label={t('ent.bib.ordem')}
        >
          {ORDENS.map((o) => (
            <option key={o} value={o}>
              ↕ {t(`ent.bib.ordem.${o}` as MessageKey)}
            </option>
          ))}
        </select>
        {ativo && (
          <button type="button" className="ent-limpar" onClick={() => setF(FILTRO_VAZIO)}>
            {t('ent.bib.limpar')}
          </button>
        )}
        <span className="ent-contagem">{t('ent.bib.contagem', { count: total })}</span>
      </div>
      {importar && <ImportarColecao onClose={() => setImportar(false)} />}

      {vista === 'cards' ? (
        itens.length ? (
          <div className="ent-grade-cards">
            {itens.map((i) => (
              <CardItem key={i.chave} item={i} onAbrirObra={onAbrirObra} onAbrirFranquia={onAbrirFranquia} />
            ))}
          </div>
        ) : (
          <p className="ent-sem-resultado">{t('ent.bib.semResultado')}</p>
        )
      ) : linhas.length ? (
        <div className="ent-lista" role="table">
          <div className="ent-linha cab" role="row">
            <span />
            <span>{t('ent.col.obra')}</span>
            <span className="ent-linha-c prog">{t('ent.col.progresso')}</span>
            <span className="ent-linha-c">{t('ent.col.status')}</span>
            <span className="ent-linha-c nota">{t('ent.col.nota')}</span>
            <span className="ent-linha-c acoes" />
          </div>
          {linhas.map((o) => (
            <LinhaObra key={o.id} obra={o} onAbrir={onAbrirObra} />
          ))}
        </div>
      ) : (
        <p className="ent-sem-resultado">{t('ent.bib.semResultado')}</p>
      )}
    </div>
  )
}
