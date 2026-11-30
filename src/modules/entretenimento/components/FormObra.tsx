import React, { useMemo, useRef, useState } from 'react'
import { PROGRESSO_VAZIO, STATUS_EXTERNO, STATUS_PESSOAL, TIPOS_OBRA, UNIDADES_LIVRO, ehSeriado, unidadeDoLivro, type ObraInput, type ObraResumo, type Progresso, type StatusExterno, type StatusPessoal, type TipoObra } from '../../../../shared/entretenimento'
import { t, type MessageKey } from '../../../i18n'
import { rotuloExterno, rotuloStatus, rotuloTipo } from '../lib/rotulos'
import { useEntStore } from '../store/entStore'
import { Modal } from './ui'

const num = (s: string): number | null => (s.trim() === '' ? null : Number(s))
const txt = (n: number | null | undefined): string => (n == null ? '' : String(n))

/** Campos de "onde parei" de cada tipo (nada de capítulo em filme nem de episódio em mangá). */
export function CamposProgresso({ tipo, valor, onChange }: { tipo: TipoObra; valor: Partial<Progresso>; onChange: (p: Partial<Progresso>) => void }): React.ReactElement {
  const set = (k: keyof Progresso, v: unknown): void => onChange({ ...valor, [k]: v, desconhecido: k === 'desconhecido' ? (v as boolean) : false })
  const desconhecido = !!valor.desconhecido
  return (
    <div className="ent-campos-prog">
      {ehSeriado(tipo) && (
        <>
          <label>
            {t('ent.form.temporada')}
            <input type="number" min={1} inputMode="numeric" value={txt(valor.temporada)} onChange={(e) => set('temporada', num(e.target.value))} disabled={desconhecido} />
          </label>
          <label>
            {t('ent.form.episodio')}
            <input type="number" min={0} inputMode="numeric" value={txt(valor.episodio)} onChange={(e) => set('episodio', num(e.target.value))} disabled={desconhecido} />
          </label>
          <label>
            {t('ent.form.absoluto')}
            <input type="number" min={0} inputMode="numeric" value={txt(valor.episodioAbsoluto)} onChange={(e) => set('episodioAbsoluto', num(e.target.value))} disabled={desconhecido} />
          </label>
          <label className="ent-check">
            <input type="checkbox" checked={!!valor.temporadaConcluida} onChange={(e) => set('temporadaConcluida', e.target.checked)} disabled={desconhecido} />
            {t('ent.form.temporadaConcluida')}
          </label>
        </>
      )}
      {tipo === 'manga' && (
        <label className="largo">
          {t('ent.form.capitulo')}
          <input value={valor.capitulo ?? ''} onChange={(e) => set('capitulo', e.target.value)} placeholder={t('ent.form.capituloDica')} disabled={desconhecido} />
        </label>
      )}
      {tipo === 'livro' && <CamposLivro valor={valor} set={set} desconhecido={desconhecido} />}
      {tipo === 'filme' && (
        <label className="ent-check">
          <input type="checkbox" checked={!!valor.assistido} onChange={(e) => set('assistido', e.target.checked)} />
          {t('ent.form.assistido')}
        </label>
      )}
      {tipo !== 'filme' && (
        <label className="ent-check largo">
          <input type="checkbox" checked={desconhecido} onChange={(e) => set('desconhecido', e.target.checked)} />
          {t('ent.form.naoSei')}
        </label>
      )}
    </div>
  )
}

/** Livro: escolhe a unidade (páginas, capítulos ou %) e pede só os campos dela. Total de páginas é opcional. */
function CamposLivro({ valor, set, desconhecido }: { valor: Partial<Progresso>; set: (k: keyof Progresso, v: unknown) => void; desconhecido: boolean }): React.ReactElement {
  const u = valor.unidade ?? unidadeDoLivro({ ...PROGRESSO_VAZIO, ...valor })
  return (
    <>
      <div className="largo">
        <div className="ent-seg ent-seg-unidade" role="radiogroup" aria-label={t('ent.livro.unidade')}>
          {UNIDADES_LIVRO.map((x) => (
            <button key={x} type="button" role="radio" aria-checked={u === x} className={u === x ? 'on' : ''} onClick={() => set('unidade', x)}>
              {t(`ent.unidade.${x}` as MessageKey)}
            </button>
          ))}
        </div>
      </div>
      {u === 'pagina' && (
        <>
          <label>
            {t('ent.livro.pagina')}
            <input type="number" min={0} inputMode="numeric" value={txt(valor.pagina)} onChange={(e) => set('pagina', num(e.target.value))} disabled={desconhecido} />
          </label>
          <label>
            {t('ent.livro.total')}
            <input type="number" min={1} inputMode="numeric" value={txt(valor.totalPaginas)} onChange={(e) => set('totalPaginas', num(e.target.value))} placeholder={t('ent.livro.totalDica')} />
          </label>
        </>
      )}
      {u === 'capitulo' && (
        <label>
          {t('ent.form.capitulo')}
          <input value={valor.capitulo ?? ''} onChange={(e) => set('capitulo', e.target.value)} disabled={desconhecido} />
        </label>
      )}
      {u === 'percentual' && (
        <label>
          {t('ent.livro.percentual')}
          <input type="number" min={0} max={100} step="0.1" inputMode="decimal" value={txt(valor.percentual)} onChange={(e) => set('percentual', num(e.target.value))} disabled={desconhecido} />
        </label>
      )}
    </>
  )
}

interface Props {
  /** Obra existente (edição) ou nada (cadastro). */
  obra?: ObraResumo
  /** Cadastro já dentro de uma franquia. */
  franquiaId?: number | null
  /** Tipo já escolhido ao abrir (ex.: Livro, dentro da aba Livros). */
  tipoInicial?: TipoObra
  onClose: () => void
  onSalvo?: (o: ObraResumo) => void
}

const NOVA = -1

export function FormObra({ obra, franquiaId, tipoInicial, onClose, onSalvo }: Props): React.ReactElement {
  const franquias = useEntStore((s) => s.franquias)
  const criar = useEntStore((s) => s.criar)
  const atualizar = useEntStore((s) => s.atualizar)
  const criarFranquia = useEntStore((s) => s.criarFranquia)
  const editando = !!obra
  const [titulo, setTitulo] = useState(obra?.titulo ?? '')
  const [tipo, setTipo] = useState<TipoObra>(obra?.tipo ?? tipoInicial ?? 'anime')
  const [autor, setAutor] = useState(obra?.autor ?? '')
  const [status, setStatus] = useState<StatusPessoal>(obra?.status ?? 'quero')
  const [franquia, setFranquia] = useState<number | null>(obra ? obra.franquiaId : (franquiaId ?? null))
  const [nomeFranquia, setNomeFranquia] = useState('')
  const [progresso, setProgresso] = useState<Partial<Progresso>>({})
  const [mais, setMais] = useState(editando)
  const [alternativos, setAlternativos] = useState((obra?.titulosAlternativos ?? []).join('\n'))
  const [ano, setAno] = useState(txt(obra?.ano))
  const [generos, setGeneros] = useState((obra?.generos ?? []).join(', '))
  const [externo, setExterno] = useState<StatusExterno>(obra?.statusExterno ?? 'desconhecido')
  const [link, setLink] = useState(obra?.linkContinuar ?? '')
  const [prioridade, setPrioridade] = useState(obra?.prioridade ?? 0)
  const [monitorar, setMonitorar] = useState(obra?.monitorar ?? true)
  const [continuacao, setContinuacao] = useState(obra?.interesseContinuacao ?? false)
  const [notas, setNotas] = useState(obra?.notas ?? '')
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const enviando = useRef(false)
  const ordenadas = useMemo(() => [...franquias].sort((a, b) => a.titulo.localeCompare(b.titulo)), [franquias])
  const livro = tipo === 'livro'
  const pedeProgresso = !editando && (status === 'andamento' || status === 'pausado' || status === 'abandonado' || (status === 'concluido' && tipo !== 'filme'))

  async function salvar(e?: React.FormEvent): Promise<void> {
    e?.preventDefault()
    if (enviando.current) return // duplo Enter/clique
    if (!titulo.trim()) return setErro(t('ent.form.erroTitulo'))
    enviando.current = true
    setSalvando(true)
    setErro(null)
    try {
      let fid = livro ? null : franquia
      if (fid === NOVA) {
        if (!nomeFranquia.trim()) throw new Error(t('ent.form.nomeFranquia'))
        fid = (await criarFranquia({ titulo: nomeFranquia.trim() })).id
        setFranquia(fid)
      }
      const detalhes: Partial<ObraInput> = {
        franquiaId: fid,
        titulosAlternativos: alternativos.split('\n').map((s) => s.trim()).filter(Boolean),
        ano: num(ano),
        generos: generos.split(',').map((s) => s.trim()).filter(Boolean),
        autor: livro ? autor.trim() || null : undefined,
        statusExterno: livro ? undefined : externo,
        linkContinuar: link.trim() || null,
        prioridade,
        monitorar: livro ? false : monitorar,
        interesseContinuacao: livro ? false : continuacao,
        notas: notas.trim() || null
      }
      const o = editando ? await atualizar(obra.id, { titulo, ...detalhes }) : await criar({ titulo, tipo, status, ...detalhes, progresso: pedeProgresso ? progresso : undefined })
      onSalvo?.(o)
      onClose()
    } catch (err) {
      setErro(err instanceof Error ? err.message : t('ent.erro.generico'))
    } finally {
      enviando.current = false
      setSalvando(false)
    }
  }

  return (
    <Modal titulo={editando ? t('ent.form.editarObra') : t('ent.form.novaObra')} onClose={onClose} largo>
      <form className="ent-form" onSubmit={salvar}>
        <label className="largo">
          {t('ent.form.titulo')}
          <input autoFocus value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={200} />
        </label>
        {!editando && (
          <div className="largo">
            <div className="ent-rotulo">{t('ent.form.tipo')}</div>
            <div className="ent-seg" role="radiogroup">
              {TIPOS_OBRA.map((x) => (
                <button key={x} type="button" role="radio" aria-checked={tipo === x} className={tipo === x ? 'on' : ''} onClick={() => setTipo(x)}>
                  {rotuloTipo(x)}
                </button>
              ))}
            </div>
          </div>
        )}
        {!editando && (
          <label>
            {t('ent.form.status')}
            <select value={status} onChange={(e) => setStatus(e.target.value as StatusPessoal)}>
              {STATUS_PESSOAL.map((s) => (
                <option key={s} value={s}>
                  {rotuloStatus(tipo, s)}
                </option>
              ))}
            </select>
          </label>
        )}
        {livro && (
          <label className={editando ? 'largo' : ''}>
            {t('ent.livro.autor')}
            <input value={autor} onChange={(e) => setAutor(e.target.value)} maxLength={200} placeholder={t('ent.livro.autorDica')} />
          </label>
        )}
        {!livro && (
        <label className={editando ? 'largo' : ''}>
          {t('ent.form.franquia')}
          <select value={franquia ?? ''} onChange={(e) => setFranquia(e.target.value === '' ? null : Number(e.target.value))}>
            <option value="">{t('ent.form.semFranquia')}</option>
            {ordenadas.map((f) => (
              <option key={f.id} value={f.id}>
                {f.titulo}
              </option>
            ))}
            <option value={NOVA}>{t('ent.form.novaFranquia')}</option>
          </select>
        </label>
        )}
        {!livro && franquia === NOVA && (
          <label className="largo">
            {t('ent.form.nomeFranquia')}
            <input value={nomeFranquia} onChange={(e) => setNomeFranquia(e.target.value)} maxLength={200} autoFocus />
          </label>
        )}
        {pedeProgresso && (
          <div className="largo">
            <div className="ent-rotulo">{t('ent.form.onde')}</div>
            <CamposProgresso tipo={tipo} valor={progresso} onChange={setProgresso} />
          </div>
        )}

        <button type="button" className="ent-mais largo" onClick={() => setMais((m) => !m)} aria-expanded={mais}>
          {mais ? t('ent.form.menos') : t('ent.form.mais')}
        </button>
        {mais && livro && (
          <>
            <label className="largo">
              {t('ent.form.link')}
              <input type="url" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" />
            </label>
            <label>
              {t('ent.form.prioridade')}
              <select value={prioridade} onChange={(e) => setPrioridade(Number(e.target.value))}>
                {[0, 1, 2].map((p) => (
                  <option key={p} value={p}>
                    {t(`ent.form.prioridade.${p}` as MessageKey)}
                  </option>
                ))}
              </select>
            </label>
            <label className="largo">
              {t('ent.form.notas')}
              <textarea rows={3} value={notas} onChange={(e) => setNotas(e.target.value)} />
            </label>
          </>
        )}
        {mais && !livro && (
          <>
            <label className="largo">
              {t('ent.form.alternativos')}
              <textarea rows={2} value={alternativos} onChange={(e) => setAlternativos(e.target.value)} placeholder={t('ent.form.alternativosDica')} />
            </label>
            <label>
              {t('ent.form.ano')}
              <input type="number" inputMode="numeric" min={1850} max={2100} value={ano} onChange={(e) => setAno(e.target.value)} />
            </label>
            <label>
              {t('ent.form.statusExterno')}
              <select value={externo} onChange={(e) => setExterno(e.target.value as StatusExterno)}>
                {STATUS_EXTERNO.map((s) => (
                  <option key={s} value={s}>
                    {rotuloExterno(s)}
                  </option>
                ))}
              </select>
            </label>
            <label className="largo">
              {t('ent.form.generos')}
              <input value={generos} onChange={(e) => setGeneros(e.target.value)} placeholder={t('ent.form.generosDica')} />
            </label>
            <label className="largo">
              {t('ent.form.link')}
              <input type="url" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" />
            </label>
            <label>
              {t('ent.form.prioridade')}
              <select value={prioridade} onChange={(e) => setPrioridade(Number(e.target.value))}>
                {[0, 1, 2].map((p) => (
                  <option key={p} value={p}>
                    {t(`ent.form.prioridade.${p}` as MessageKey)}
                  </option>
                ))}
              </select>
            </label>
            <div className="ent-checks">
              <label className="ent-check" title={t('ent.form.monitorarDica')}>
                <input type="checkbox" checked={monitorar} onChange={(e) => setMonitorar(e.target.checked)} />
                {t('ent.form.monitorar')}
              </label>
              <label className="ent-check">
                <input type="checkbox" checked={continuacao} onChange={(e) => setContinuacao(e.target.checked)} />
                {t('ent.form.continuacao')}
              </label>
            </div>
            <label className="largo">
              {t('ent.form.notas')}
              <textarea rows={3} value={notas} onChange={(e) => setNotas(e.target.value)} />
            </label>
          </>
        )}
        {erro && <p className="ent-erro largo">{erro}</p>}
        <div className="modal-actions largo">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {t('ent.acao.cancelar')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={salvando}>
            {editando ? t('ent.acao.salvar') : t('ent.acao.adicionar')}
          </button>
        </div>
      </form>
    </Modal>
  )
}
