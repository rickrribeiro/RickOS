import React, { useState } from 'react'
import type { PedidoBriefing, ResultadoBriefing, SugestaoBriefing } from '../../../../shared/briefingEstudo'
import { CAMPOS_BRIEFING } from '../../../../shared/briefingEstudo'
import { t } from '../../../i18n'

/**
 * "Preencher com minha base de conhecimento" (Memória Pessoal, política `estudos.briefing`).
 * Só sugere: cada sugestão mostra origem e classe e pode ser selecionada, editada ou rejeitada.
 * Nada é aplicado sem "Aplicar selecionadas"; nada vai às chamadas pedagógicas além do que o
 * formulário salvar. Busca sem IA; "Ampliar com IA" é uma chamada explícita.
 */
export function BriefingMemoria({ pedido, onAplicar }: { pedido: PedidoBriefing; onAplicar: (aprovadas: SugestaoBriefing[]) => void }): React.ReactElement {
  const [res, setRes] = useState<ResultadoBriefing | null>(null)
  const [itens, setItens] = useState<SugestaoBriefing[]>([])
  const [carregando, setCarregando] = useState<'busca' | 'ia' | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [aplicadas, setAplicadas] = useState(0)
  const semAssunto = !pedido.nome.trim()

  async function buscar(modo: 'busca' | 'ia'): Promise<void> {
    setErro(null)
    setCarregando(modo)
    try {
      const r = modo === 'ia' ? await window.api.memory.briefingEstudoIa(pedido) : await window.api.memory.briefingEstudo(pedido)
      setRes(r)
      setItens(r.sugestoes)
      setAplicadas(0)
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    } finally {
      setCarregando(null)
    }
  }

  const mudar = (chave: string, patch: Partial<SugestaoBriefing>): void => setItens((xs) => xs.map((x) => (x.chave === chave ? { ...x, ...patch } : x)))
  const selecionadas = itens.filter((x) => x.selecionada && x.texto.trim())

  function aplicar(): void {
    onAplicar(selecionadas)
    setAplicadas(selecionadas.length)
    setItens((xs) => xs.filter((x) => !x.selecionada))
  }

  return (
    <div className="mp-briefing">
      <div className="mp-acoes">
        <button type="button" className="btn btn-secondary btn-sm" disabled={semAssunto || !!carregando} onClick={() => buscar('busca')}>
          🧬 {t('mp.br.preencher')}
        </button>
        {res && res.permitido && (
          <button type="button" className="btn btn-secondary btn-sm" disabled={!!carregando} onClick={() => buscar('ia')} title={t('mp.br.ampliarDica')}>
            ✨ {t('mp.br.ampliar')}
          </button>
        )}
        {carregando && <span className="mp-status"><span className="mp-spin" aria-hidden /> {carregando === 'ia' ? t('mp.br.ampliando') : t('mp.br.buscando')}</span>}
      </div>
      <p className="mp-dica">{semAssunto ? t('mp.br.informeAssunto') : t('mp.br.dica')}</p>
      {erro && <p className="mp-erro">{erro}</p>}
      {res && !res.permitido && <p className="mp-aviso">{t('mp.br.desligado')}</p>}
      {res && res.permitido && !itens.length && !aplicadas && <p className="mp-dica">{res.modo === 'busca' ? t('mp.br.nadaBusca') : t('mp.br.nadaIa')}</p>}
      {aplicadas > 0 && <p className="mp-dica">✓ {t('mp.br.aplicadas', { count: aplicadas })}</p>}

      {CAMPOS_BRIEFING.map((campo) => {
        const doCampo = itens.filter((x) => x.campo === campo)
        if (!doCampo.length) return null
        return (
          <fieldset key={campo} className="mp-br-campo">
            <legend>{t(`mp.br.campo.${campo}` as 'mp.br.campo.experiencias')}</legend>
            {doCampo.map((s) => (
              <div key={s.chave} className={`mp-br-item ${s.selecionada ? '' : 'off'}`}>
                <div className="mp-br-linha">
                  <input type="checkbox" aria-label={t('mp.br.usar')} checked={s.selecionada} onChange={(e) => mudar(s.chave, { selecionada: e.target.checked })} />
                  <span className={`mp-br-classe mp-br-${s.classe}`}>{t(`mp.br.classe.${s.classe}` as 'mp.br.classe.declarado')}</span>
                  <textarea className="mp-br-texto" rows={2} value={s.texto} onChange={(e) => mudar(s.chave, { texto: e.target.value })} aria-label={t('mp.br.editar')} />
                  <button type="button" className="btn btn-link btn-sm" onClick={() => setItens((xs) => xs.filter((x) => x.chave !== s.chave))} title={t('mp.br.rejeitar')} aria-label={t('mp.br.rejeitar')}>✕</button>
                </div>
                {s.confirmar && <p className="mp-aviso">{s.confirmar}</p>}
                <p className="mp-dica mp-br-origem">
                  {t('mp.br.origem')}: {s.origem.map((o) => `${o.categoria ?? '—'} · ${o.titulo} (${o.atualizadaEm})`).join(' | ')}
                </p>
              </div>
            ))}
          </fieldset>
        )
      })}

      {itens.length > 0 && (
        <div className="mp-acoes">
          <button type="button" className="btn btn-primary btn-sm" disabled={!selecionadas.length} onClick={aplicar}>
            {t('mp.br.aplicar', { count: selecionadas.length })}
          </button>
          <span className="mp-dica">{t('mp.br.naoDominio')}</span>
        </div>
      )}
    </div>
  )
}

