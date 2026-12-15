import React, { useEffect, useState } from 'react'
import type { EstadoDoArquivoDeHook, HooksDoProjeto } from '../../../../shared/decisoes/contrato'
import { t } from '../../../i18n'

const ROTULO: Record<EstadoDoArquivoDeHook, string> = {
  get instalado() { return t('projects.hooksCentral.instalado') },
  get ausente() { return t('projects.hooksCentral.ausente') },
  get versionado() { return t('projects.hooksCentral.versionado') },
  get invalido() { return t('projects.hooksCentral.invalido') }
}

/**
 * Hooks da Central de Decisões na pasta do projeto (Código). Só no computador do servidor: de fora, o canal é
 * recusado e o bloco some.
 */
export function HooksDaCentral({ projetoId }: { projetoId: number }): React.ReactElement | null {
  const [st, setSt] = useState<HooksDoProjeto | null>(null)
  const [indisponivel, setIndisponivel] = useState(false)
  const [busy, setBusy] = useState(false)
  const [erro, setErro] = useState('')

  useEffect(() => {
    let vivo = true
    window.api.decisoes.hooksDoProjeto(projetoId).then((s) => vivo && setSt(s)).catch(() => vivo && setIndisponivel(true))
    return () => {
      vivo = false
    }
  }, [projetoId])

  async function rodar(fn: () => Promise<HooksDoProjeto>): Promise<void> {
    setBusy(true)
    setErro('')
    try {
      setSt(await fn())
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  if (indisponivel || !st?.pasta) return null
  const algum = st.claude === 'instalado' || st.codex === 'instalado'
  const linha = (nome: string, arquivo: string, e: EstadoDoArquivoDeHook): React.ReactElement => (
    <div className="ph-hook-status">
      <span className={`ph-deleg-status ${e === 'instalado' ? 'ok' : 'off'}`}>{nome}: {ROTULO[e]}</span>
      <code className="ph-muted">{arquivo}</code>
    </div>
  )

  return (
    <div className="ph-panel">
      <div className="ph-panel-title">{t('projects.hooksCentral.titulo')}</div>
      <p className="ph-muted">{t('projects.hooksCentral.explicacao')}</p>
      {linha('Claude Code', '.claude/settings.local.json', st.claude)}
      {linha('Codex', '.codex/hooks.json', st.codex)}
      {st.codex === 'instalado' && <p className="ph-muted">{t('projects.hooksCentral.codexConfianca')}</p>}
      {erro && <div className="ph-error">{erro}</div>}
      <div className="ph-row">
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => rodar(() => window.api.decisoes.configurarProjeto(projetoId))}>
          {algum ? t('projects.hooksCentral.atualizar') : t('projects.hooksCentral.configurar')}
        </button>
        {algum && (
          <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => rodar(() => window.api.decisoes.removerDoProjeto(projetoId))}>
            {t('projects.hooksCentral.remover')}
          </button>
        )}
      </div>
    </div>
  )
}
