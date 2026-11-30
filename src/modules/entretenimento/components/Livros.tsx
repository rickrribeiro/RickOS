import React, { useMemo, useRef, useState } from 'react'
import { STATUS_PESSOAL, percentualLido, unidadeDoLivro, type ObraResumo, type StatusPessoal } from '../../../../shared/entretenimento'
import { FILTRO_LIVROS_VAZIO, ORDENS_LIVROS, listaDeLivros, type FiltroLivros, type OrdemLivros } from '../../../../shared/entretenimentoBiblioteca'
import { fmtDate, t, type MessageKey } from '../../../i18n'
import { resumoDaObra, rotuloStatus } from '../lib/rotulos'
import { useEntStore } from '../store/entStore'
import { BotaoPasso, textoDoToast } from './Itens'
import { BotaoFavorito, Estrelas } from './ui'

const lerOrdem = (): OrdemLivros => {
  try {
    const v = localStorage.getItem('rickos:ent:ordemLivros') as OrdemLivros | null
    return v && ORDENS_LIVROS.includes(v) ? v : 'atualizado'
  } catch {
    return 'atualizado'
  }
}

/**
 * Atualização rápida de um livro: "+1 cap" quando lê por capítulo; página ou % digitados na própria
 * linha (Enter salva, Esc cancela), com o desfazer de sempre. Chegou ao fim → oferece concluir.
 */
export function AtualizarLivro({ obra: o }: { obra: ObraResumo }): React.ReactElement | null {
  const definir = useEntStore((s) => s.definirProgresso)
  const atualizar = useEntStore((s) => s.atualizar)
  const pendente = useEntStore((s) => !!s.pendentes[o.id])
  const [aberto, setAberto] = useState(false)
  const [valor, setValor] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const ref = useRef<HTMLInputElement>(null)
  if (o.status === 'concluido' || o.status === 'abandonado') return null
  const p = o.ciclo?.progresso
  const u = p ? unidadeDoLivro(p) : 'pagina'
  if (u === 'capitulo') return <BotaoPasso obra={o} compacto />
  if (p && percentualLido(p) === 100 && o.status === 'andamento')
    return (
      <button type="button" className="ent-passo compacto" disabled={pendente} onClick={(e) => (e.stopPropagation(), void atualizar(o.id, { status: 'concluido' }).catch(() => undefined))}>
        {t('ent.livro.concluir')}
      </button>
    )
  const atual = u === 'percentual' ? p?.percentual : p?.pagina
  if (!aberto)
    return (
      <button
        type="button"
        className="ent-passo compacto"
        disabled={pendente}
        onClick={(e) => {
          e.stopPropagation()
          setValor(atual != null ? String(atual) : '')
          setErro(null)
          setAberto(true)
          setTimeout(() => ref.current?.select(), 0)
        }}
      >
        {u === 'percentual' ? t('ent.livro.atualizarPct') : t('ent.livro.atualizarPag')}
      </button>
    )
  const salvar = (): void => {
    const n = Number(valor.replace(',', '.'))
    if (valor.trim() === '' || !Number.isFinite(n) || n < 0) return setErro(t('ent.livro.numeroInvalido'))
    const novo = { ...(p ?? {}), unidade: u, ...(u === 'percentual' ? { percentual: n } : { pagina: Math.round(n) }) }
    void definir(o.id, novo, false, textoDoToast)
      .then(() => setAberto(false))
      .catch((e) => setErro(e instanceof Error ? e.message : t('ent.erro.generico')))
  }
  return (
    <form
      className="ent-livro-rapido"
      onClick={(e) => e.stopPropagation()}
      onSubmit={(e) => {
        e.preventDefault()
        salvar()
      }}
    >
      <input
        ref={ref}
        type="number"
        min={0}
        max={u === 'percentual' ? 100 : (p?.totalPaginas ?? undefined)}
        step={u === 'percentual' ? '0.1' : '1'}
        inputMode={u === 'percentual' ? 'decimal' : 'numeric'}
        value={valor}
        onChange={(e) => setValor(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), setAberto(false))}
        aria-label={u === 'percentual' ? t('ent.livro.percentual') : t('ent.livro.pagina')}
        title={erro ?? undefined}
        aria-invalid={!!erro}
      />
      <span className="ent-livro-de">{u === 'percentual' ? '%' : p?.totalPaginas ? `/ ${p.totalPaginas}` : t('ent.livro.pag')}</span>
      <button type="submit" className="ent-passo compacto" disabled={pendente} aria-label={t('ent.acao.salvar')}>
        ✓
      </button>
    </form>
  )
}

/** Datas do ciclo atual em texto curto: "desde 3 nov." / "lido em 12 out. 2026". */
function datas(o: ObraResumo): string | null {
  const c = o.ciclo
  if (!c) return null
  // ciclo registrado no cadastro: a conclusão é conhecida, a data não (nunca mostrar a do cadastro como leitura)
  if (c.datasDoRegistro) return c.terminadoEm && c.resultado === 'concluido' ? t('ent.livro.lidoSemData') : null
  const f = (d: string): string => fmtDate(d, { day: 'numeric', month: 'short', year: 'numeric' })
  if (c.terminadoEm && c.resultado === 'concluido') return t('ent.livro.lidoEm', { data: f(c.terminadoEm) })
  if (!c.terminadoEm) return t('ent.livro.desde', { data: f(c.iniciadoEm) })
  return null
}

/** Aba Livros: lista simples (sem capas nem franquias), busca por título/autor, status e favoritos. */
export function Livros({ onNova, onAbrir, filtroInicial }: { onNova: () => void; onAbrir: (id: number) => void; filtroInicial?: Partial<FiltroLivros> }): React.ReactElement {
  const obras = useEntStore((s) => s.obras)
  const atualizar = useEntStore((s) => s.atualizar)
  const [f, setF] = useState<FiltroLivros>(() => ({ ...FILTRO_LIVROS_VAZIO, ...filtroInicial }))
  const [ordem, setOrdem] = useState<OrdemLivros>(lerOrdem)
  const todos = useMemo(() => obras.filter((o) => o.tipo === 'livro'), [obras])
  const lista = useMemo(() => listaDeLivros(obras, f, ordem), [obras, f, ordem])
  const ativo = !!f.busca.trim() || !!f.status || f.favoritos

  if (!todos.length)
    return (
      <div className="ent-vazia">
        <div className="ent-vazia-livros" aria-hidden>
          <span />
          <span />
          <span />
        </div>
        <h3>{t('ent.livro.vazio.titulo')}</h3>
        <p>{t('ent.livro.vazio.texto')}</p>
        <button type="button" className="btn btn-primary" onClick={onNova}>
          ＋ {t('ent.livro.adicionar')}
        </button>
      </div>
    )

  return (
    <div className="ent-bib">
      <div className="ent-barra">
        <input type="search" className="ent-busca" value={f.busca} onChange={(e) => setF({ ...f, busca: e.target.value })} placeholder={t('ent.livro.buscar')} aria-label={t('ent.livro.buscar')} />
        <button type="button" className="btn btn-primary" onClick={onNova}>
          ＋ <span className="ent-so-desktop">{t('ent.livro.adicionar')}</span>
        </button>
      </div>
      <div className="ent-filtros">
        <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as StatusPessoal | '' })} aria-label={t('ent.col.status')}>
          <option value="">{t('ent.bib.todosStatus')}</option>
          {STATUS_PESSOAL.map((s) => (
            <option key={s} value={s}>
              {rotuloStatus('livro', s)}
            </option>
          ))}
        </select>
        <button type="button" className={`ent-chip ${f.favoritos ? 'on' : ''}`} aria-pressed={f.favoritos} onClick={() => setF({ ...f, favoritos: !f.favoritos })}>
          ♥ {t('ent.bib.favoritos')}
        </button>
        <select
          value={ordem}
          onChange={(e) => {
            setOrdem(e.target.value as OrdemLivros)
            try {
              localStorage.setItem('rickos:ent:ordemLivros', e.target.value)
            } catch {
              /* sem storage */
            }
          }}
          aria-label={t('ent.bib.ordem')}
        >
          {ORDENS_LIVROS.map((o) => (
            <option key={o} value={o}>
              ↕ {o === 'autor' ? t('ent.livro.ordemAutor') : t(`ent.bib.ordem.${o}` as MessageKey)}
            </option>
          ))}
        </select>
        {ativo && (
          <button type="button" className="ent-limpar" onClick={() => setF(FILTRO_LIVROS_VAZIO)}>
            {t('ent.bib.limpar')}
          </button>
        )}
        <span className="ent-contagem">{t('ent.livro.contagem', { count: lista.length })}</span>
      </div>

      {lista.length ? (
        <div className="ent-lista ent-livros" role="table">
          {lista.map((o) => {
            const d = datas(o)
            return (
              <div key={o.id} className="ent-livro" role="row" onClick={() => onAbrir(o.id)}>
                <div className="ent-linha-titulo">
                  <span className="t" title={o.titulo}>
                    {o.titulo}
                  </span>
                  <span className="s">
                    {o.autor ?? t('ent.livro.semAutor')}
                    {d && ` · ${d}`}
                  </span>
                </div>
                <span className="ent-livro-prog">{resumoDaObra(o.tipo, o.status, o.ciclo)}</span>
                <span className={`ent-linha-c ent-status s-${o.status}`}>{rotuloStatus('livro', o.status)}</span>
                <span className="ent-linha-c nota">
                  <Estrelas valor={o.nota} pequeno />
                </span>
                <span className="ent-linha-c acoes">
                  <BotaoFavorito ativo={o.favorito} onClick={() => void atualizar(o.id, { favorito: !o.favorito })} />
                  <AtualizarLivro obra={o} />
                </span>
              </div>
            )
          })}
        </div>
      ) : (
        <p className="ent-sem-resultado">{t('ent.bib.semResultado')}</p>
      )}
    </div>
  )
}
