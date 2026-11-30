import React, { useMemo, useRef, useState } from 'react'
import { STATUS_PESSOAL, TIPOS_OBRA, normalizarProgresso, type StatusPessoal, type TipoObra } from '../../../../shared/entretenimento'
import { montarPrevia, type AcaoLinha, type EdicaoLinha, type LinhaPrevia } from '../../../../shared/entretenimentoImportacao'
import { pickFile } from '../../../api/files'
import { t, type MessageKey } from '../../../i18n'
import { novoReqId, rotuloStatus, rotuloTipo, rotuloTipos, textoProgresso } from '../lib/rotulos'
import { useEntStore } from '../store/entStore'
import { Confirmar, Modal } from './ui'

type Filtro = 'revisar' | 'todas' | 'ignoradas'
const EXCECOES: LinhaPrevia['estado'][] = ['revisar', 'existente', 'repetida', 'erro']

/**
 * Importar coleção (CSV). A prévia é calculada aqui com a mesma função pura do servidor e só LÊ;
 * nada é gravado antes do "Importar" confirmado. A tela abre nas exceções (o resto já está certo).
 */
export function ImportarColecao({ onClose }: { onClose: () => void }): React.ReactElement {
  const obras = useEntStore((s) => s.obras)
  const franquias = useEntStore((s) => s.franquias)
  const carregar = useEntStore((s) => s.carregar)
  const [arquivo, setArquivo] = useState<{ nome: string; texto: string } | null>(null)
  const [edicoes, setEdicoes] = useState<Record<number, EdicaoLinha>>({})
  const [acoes, setAcoes] = useState<Record<number, AcaoLinha>>({})
  const [filtro, setFiltro] = useState<Filtro>('revisar')
  const [confirma, setConfirma] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [feito, setFeito] = useState<Awaited<ReturnType<Window['api']['ent']['importar']>> | null>(null)
  const reqId = useRef(novoReqId())

  const previa = useMemo(() => {
    if (!arquivo) return null
    try {
      return montarPrevia(arquivo.texto, obras, franquias, edicoes, acoes)
    } catch {
      return null
    }
  }, [arquivo, obras, franquias, edicoes, acoes])

  async function escolher(): Promise<void> {
    setErro(null)
    const f = await pickFile('.csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain')
    if (!f) return
    if (f.size > 2 * 1024 * 1024) return setErro(t('ent.imp.grande'))
    const texto = await f.text()
    const p = montarPrevia(texto, obras, franquias)
    if (p.semTitulo) return setErro(t('ent.imp.semTitulo'))
    setArquivo({ nome: f.name, texto })
    setEdicoes({})
    setAcoes({})
    setFiltro(p.linhas.some((l) => EXCECOES.includes(l.estado)) ? 'revisar' : 'todas')
  }

  if (feito)
    return (
      <Modal titulo={t('ent.imp.titulo')} onClose={onClose}>
        <p className="ent-confirma">{t('ent.imp.feito', { criadas: feito.criadas, atualizadas: feito.atualizadas, franquias: feito.franquiasCriadas })}</p>
        {feito.backup && <p className="ent-vazio-p">{t('ent.imp.backup', { arquivo: feito.backup.split(/[\\/]/).pop() ?? '' })}</p>}
        <div className="modal-actions">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            {t('ent.acao.fechar')}
          </button>
        </div>
      </Modal>
    )

  if (!arquivo || !previa)
    return (
      <Modal titulo={t('ent.imp.titulo')} onClose={onClose}>
        <p className="ent-confirma">{t('ent.imp.explica')}</p>
        <p className="ent-vazio-p">{t('ent.imp.formato')}</p>
        {erro && <p className="ent-erro">{erro}</p>}
        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {t('ent.acao.cancelar')}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void escolher()}>
            {t('ent.imp.escolher')}
          </button>
        </div>
      </Modal>
    )

  const ls = previa.linhas
  const n = (f: (l: LinhaPrevia) => boolean): number => ls.filter(f).length
  const importar = n((l) => l.acao === 'importar')
  const atualizar = n((l) => l.acao === 'atualizar')
  const visiveis = ls.filter((l) => (filtro === 'todas' ? true : filtro === 'ignoradas' ? l.acao === 'ignorar' : EXCECOES.includes(l.estado)))
  const editar = (num: number, e: EdicaoLinha): void => setEdicoes((x) => ({ ...x, [num]: { ...x[num], ...e } }))

  return (
    <Modal titulo={t('ent.imp.titulo')} onClose={onClose} largo extra="ent-modal-imp">
      <div className="ent-imp">
        <div className="ent-imp-resumo">
          <b>{arquivo.nome}</b>
          <span>{t('ent.imp.linhas', { count: ls.length })}</span>
          <span className="ok">{t('ent.imp.nImportar', { count: importar })}</span>
          {atualizar > 0 && <span>{t('ent.imp.nAtualizar', { count: atualizar })}</span>}
          {n((l) => l.estado === 'revisar') > 0 && <span className="warn">{t('ent.imp.nRevisar', { count: n((l) => l.estado === 'revisar') })}</span>}
          {n((l) => l.estado === 'existente') > 0 && <span>{t('ent.imp.nExistentes', { count: n((l) => l.estado === 'existente') })}</span>}
          {n((l) => l.estado === 'repetida') > 0 && <span>{t('ent.imp.nRepetidas', { count: n((l) => l.estado === 'repetida') })}</span>}
          {n((l) => l.estado === 'erro') > 0 && <span className="warn">{t('ent.imp.nErros', { count: n((l) => l.estado === 'erro') })}</span>}
        </div>
        <div className="ent-imp-resumo s">
          {Object.entries(previa.porTipo).map(([tp, q]) => (
            <span key={tp}>
              {q} {rotuloTipos(tp as TipoObra).toLowerCase()}
            </span>
          ))}
          <span>·</span>
          {Object.entries(previa.porStatus).map(([st, q]) => (
            <span key={st}>
              {q} {rotuloStatus('anime', st as StatusPessoal).toLowerCase()}
            </span>
          ))}
        </div>
        {(previa.franquiasNovas.length > 0 || previa.franquiasExistentes.length > 0) && (
          <div className="ent-imp-resumo s">
            {previa.franquiasNovas.length > 0 && <span>{t('ent.imp.franquiasNovas', { lista: previa.franquiasNovas.join(', ') })}</span>}
            {previa.franquiasExistentes.length > 0 && <span>{t('ent.imp.franquiasExistentes', { lista: previa.franquiasExistentes.join(', ') })}</span>}
          </div>
        )}

        <div className="ent-seg" role="radiogroup">
          {(['revisar', 'todas', 'ignoradas'] as const).map((f) => (
            <button key={f} type="button" role="radio" aria-checked={filtro === f} className={filtro === f ? 'on' : ''} onClick={() => setFiltro(f)}>
              {t(`ent.imp.filtro.${f}` as MessageKey)}
            </button>
          ))}
        </div>

        {visiveis.length ? (
          <ul className="ent-imp-linhas">
            {visiveis.map((l) => (
              <Linha key={l.n} l={l} edicao={edicoes[l.n]} editar={(e) => editar(l.n, e)} acao={(a) => setAcoes((x) => ({ ...x, [l.n]: a }))} />
            ))}
          </ul>
        ) : (
          <p className="ent-vazio-p">{t('ent.imp.nadaAqui')}</p>
        )}
        {erro && <p className="ent-erro">{erro}</p>}
        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {t('ent.acao.cancelar')}
          </button>
          <button type="button" className="btn btn-primary" disabled={!importar && !atualizar} onClick={() => setConfirma(true)}>
            {t('ent.imp.confirmar', { count: importar + atualizar })}
          </button>
        </div>
      </div>
      {confirma && (
        <Confirmar
          perigo={false}
          acao={t('ent.imp.confirmarAcao')}
          texto={t('ent.imp.confirmaTexto', { criar: importar, atualizar, franquias: previa.franquiasNovas.length })}
          onClose={() => setConfirma(false)}
          onConfirm={async () => {
            try {
              const r = await window.api.ent.importar(arquivo.texto, edicoes, acoes, reqId.current)
              await carregar()
              setFeito(r)
            } catch (e) {
              reqId.current = novoReqId()
              setErro(e instanceof Error ? e.message : t('ent.erro.generico'))
            }
          }}
        />
      )}
    </Modal>
  )
}

function Linha({ l, edicao, editar, acao }: { l: LinhaPrevia; edicao?: EdicaoLinha; editar: (e: EdicaoLinha) => void; acao: (a: AcaoLinha) => void }): React.ReactElement {
  const tipo = l.input?.tipo ?? edicao?.tipo ?? 'anime'
  const prog = l.input?.progresso ? textoProgresso(tipo, normalizarProgresso(tipo, l.input.progresso)) : null
  const motivo =
    l.estado === 'existente'
      ? t('ent.imp.motivo.existente', { titulo: l.existente?.titulo ?? '' })
      : l.estado === 'repetida'
        ? t('ent.imp.motivo.repetida', { n: l.repeteLinha ?? '?' })
        : l.estado === 'erro'
          ? t('ent.imp.motivo.erro', { campos: l.erros.map((e) => t(`ent.imp.campo.${e}` as MessageKey)).join(', ') })
          : l.revisar
  return (
    <li className={`ent-imp-linha e-${l.estado} ${l.acao === 'ignorar' ? 'ignorada' : ''}`}>
      <div className="ent-imp-campos">
        <span className="ent-imp-n" title={l.origem ?? undefined}>
          {l.origemLinha ? `L${l.origemLinha}` : `#${l.n}`}
        </span>
        <input value={edicao?.titulo ?? l.input?.titulo ?? ''} onChange={(e) => editar({ titulo: e.target.value })} aria-label={t('ent.form.titulo')} />
        <select value={tipo} onChange={(e) => editar({ tipo: e.target.value as TipoObra })} aria-label={t('ent.form.tipo')}>
          {TIPOS_OBRA.map((x) => (
            <option key={x} value={x}>
              {rotuloTipo(x)}
            </option>
          ))}
        </select>
        <select value={l.input?.status ?? edicao?.status ?? 'quero'} onChange={(e) => editar({ status: e.target.value as StatusPessoal })} aria-label={t('ent.form.status')}>
          {STATUS_PESSOAL.map((s) => (
            <option key={s} value={s}>
              {rotuloStatus(tipo, s)}
            </option>
          ))}
        </select>
        <input value={edicao?.franquia ?? l.franquia ?? ''} placeholder={t('ent.form.semFranquia')} onChange={(e) => editar({ franquia: e.target.value })} aria-label={t('ent.form.franquia')} disabled={tipo === 'livro'} />
        <select value={l.acao} onChange={(e) => acao(e.target.value as AcaoLinha)} aria-label={t('ent.imp.acao')} disabled={l.estado === 'erro'}>
          <option value="importar">{l.estado === 'existente' || l.estado === 'repetida' ? t('ent.imp.acao.separado') : t('ent.imp.acao.importar')}</option>
          {l.existente && <option value="atualizar">{t('ent.imp.acao.atualizar')}</option>}
          <option value="ignorar">{t('ent.imp.acao.ignorar')}</option>
        </select>
      </div>
      <div className="ent-imp-info">
        {prog && <span>{prog}</span>}
        {l.input?.linkContinuar && <span>🔗</span>}
        {l.input?.notas && <span title={l.input.notas}>{l.input.notas.length > 70 ? `${l.input.notas.slice(0, 70)}…` : l.input.notas}</span>}
        {motivo && <span className="motivo">{motivo}</span>}
        {l.origem && <span className="origem" title={t('ent.imp.origem')}>“{l.origem}”</span>}
      </div>
    </li>
  )
}
