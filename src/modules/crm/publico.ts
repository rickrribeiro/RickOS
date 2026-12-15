import { useContactStore } from './store/contactStore'

/** API pública dos Contatos (CRM) para outros módulos: a lista de contatos e a recarga (só leitura). */
export function useContatos(): { contacts: ReturnType<typeof useContactStore.getState>['contacts']; refresh: () => Promise<void> } {
  const contacts = useContactStore((s) => s.contacts)
  const refresh = useContactStore((s) => s.refresh)
  return { contacts, refresh }
}
