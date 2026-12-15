import React, { useEffect, useState } from 'react'
import { UNAUTHORIZED_EVENT, entrar, sessaoAtiva } from '../api/transport'
import { t } from '../i18n'
import { emSegundoPlano } from '../utils/segundoPlano'

/**
 * O servidor sempre exige uma sessão. No desktop, o app abre a sessão sozinho (o main do Electron
 * usa a chave local). No navegador e no celular, cole a chave de acesso uma vez: ela vira um cookie
 * de sessão (HttpOnly) e NÃO fica guardada no navegador.
 */
let sessaoIniciada = false

export function AuthGate({ children, onSessao }: { children: React.ReactNode; onSessao?: () => void }): React.ReactElement {
  const [estado, setEstado] = useState<'verificando' | 'ok' | 'login'>('verificando')
  const [value, setValue] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    emSegundoPlano(sessaoAtiva().then((ok) => {
      if (ok && !sessaoIniciada) {
        sessaoIniciada = true
        onSessao?.()
      }
      setEstado(ok ? 'ok' : 'login')
    }))
    const on = (): void => setEstado('login')
    window.addEventListener(UNAUTHORIZED_EVENT, on)
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, on)
  }, [])

  if (estado === 'ok') return <>{children}</>
  if (estado === 'verificando') return <div className="auth-gate" />

  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const r = await entrar(value.trim())
    if (r === 'ok') window.location.reload()
    else setError(r === 'bloqueado' ? t('auth.bloqueado') : t('auth.invalidToken'))
  }

  return (
    <div className="auth-gate">
      <form className="auth-card" onSubmit={submit}>
        <div className="auth-logo">🧭 RickOS</div>
        <p className="auth-hint">{t('auth.hint')}</p>
        <input className="input" type="password" autoFocus autoComplete="off" placeholder={t('auth.placeholder')} value={value} onChange={(e) => setValue(e.target.value)} />
        {error && <div className="auth-error">{error}</div>}
        <button className="btn btn-primary" type="submit" disabled={!value.trim()}>
          {t('auth.signIn')}
        </button>
        <p className="auth-hint">{t('auth.ondeEstaChave')}</p>
      </form>
    </div>
  )
}
