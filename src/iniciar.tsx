import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { AuthGate } from './components/AuthGate'
import { createApi } from './api/createApi'
import { subscribe } from './api/transport'
import { applySkin } from './styles/skin'
import { useLocaleStore } from './i18n'
import { playNotificationSound, wireNotificationSoundUnlock } from './utils/notificationSound'
import { definirRegistroNoLog, instalarCapturaGlobal } from './utils/segundoPlano'
import { registrarFalhaDoFront } from './utils/registroDeErros'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import './index.css'
import './styles/responsive.css'
import './styles/skin-devlytics.css'
import './styles/palettes.css'
import './styles/palettes'

// Same API on desktop and web: everything goes to the rickOS server over HTTP.
window.api = createApi() as unknown as Window['api']

applySkin()
wireNotificationSoundUnlock()
definirRegistroNoLog(registrarFalhaDoFront)
instalarCapturaGlobal()

/** Só depois de haver sessão: eventos do servidor (SSE) e o idioma salvo no servidor. */
function iniciarComSessao(): void {
  // Server push: notifications (rules engine, agents) and DB swaps (import/restore).
  subscribe('notify', (p) => {
    const { title, body, source } = p as { title: string; body: string; source?: string }
    // O som é nosso (popups vão silenciosos): Claude esperando ação toca um som diferente.
    playNotificationSound(source === 'claude' && title.startsWith('🤚') ? 'attention' : 'default')
    if (window.desktop) {
      window.desktop.notify(title, body)
      return
    }
    if (!('Notification' in window)) return
    if (Notification.permission === 'granted') new Notification(title, { body, silent: true })
    else if (Notification.permission === 'default') {
      void Notification.requestPermission().then((perm) => {
        if (perm === 'granted') new Notification(title, { body, silent: true })
      })
    }
  })
  subscribe('db:replaced', () => window.location.reload())

  // Idioma: o cache local vale de imediato; o servidor (tabela settings) é a fonte da verdade.
  void useLocaleStore.getState().syncFromServer()
  window.addEventListener('focus', () => void useLocaleStore.getState().syncFromServer())
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AuthGate onSessao={iniciarComSessao}>
      <App />
    </AuthGate>
  </React.StrictMode>
)
