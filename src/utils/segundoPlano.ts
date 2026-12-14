import { create } from 'zustand'

/**
 * Operações disparadas sem `await` na interface (recarregar uma lista, salvar em segundo plano, um clique que chama a
 * store). Uma falha nelas não pode sumir em silêncio: `emSegundoPlano` registra no console e mostra um aviso curto
 * (FalhasEmSegundoPlano, no shell). Sem rede o aviso não aparece: a reconexão já é sinalizada pelo transporte.
 * Rejeições que escapam sem passar por aqui caem no mesmo aviso (`instalarCapturaGlobal`).
 */
export interface FalhaEmSegundoPlano {
  id: number
  mensagem: string
  vezes: number
}

interface Estado {
  falhas: FalhaEmSegundoPlano[]
  dispensar: (id: number) => void
}

type RegistroNoLog = (operacao: 'segundo-plano' | 'rejeicao-nao-tratada' | 'erro-global', e: unknown) => void
let registrarNoLog: RegistroNoLog | null = null
/** O shell liga o log local de erros (src/utils/registroDeErros.ts, Fase 7.1); sem ele, só o aviso e o console. */
export function definirRegistroNoLog(f: RegistroNoLog | null): void {
  registrarNoLog = f
}

const VISIVEL_MS = 8_000
const MAXIMO = 3
let proximo = 1

export const useFalhasEmSegundoPlano = create<Estado>((set) => ({
  falhas: [],
  dispensar: (id) => set((s) => ({ falhas: s.falhas.filter((f) => f.id !== id) }))
}))

function mensagemDe(e: unknown): string {
  if (e instanceof Error) return e.message
  if (typeof e === 'string') return e
  return String(e)
}

/** Mostra (agrupando a mesma mensagem) e some sozinho. Também vai para o log local de erros (Fase 7.1). */
export function reportarFalha(e: unknown, operacao: 'segundo-plano' | 'rejeicao-nao-tratada' = 'segundo-plano'): void {
  console.error('[segundo plano]', e)
  registrarNoLog?.(operacao, e)
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return
  const mensagem = mensagemDe(e).slice(0, 300) || '—'
  const { falhas } = useFalhasEmSegundoPlano.getState()
  const igual = falhas.find((f) => f.mensagem === mensagem)
  if (igual) {
    useFalhasEmSegundoPlano.setState({ falhas: falhas.map((f) => (f === igual ? { ...f, vezes: f.vezes + 1 } : f)) })
    return
  }
  const id = proximo++
  useFalhasEmSegundoPlano.setState({ falhas: [...falhas, { id, mensagem, vezes: 1 }].slice(-MAXIMO) })
  setTimeout(() => useFalhasEmSegundoPlano.getState().dispensar(id), VISIVEL_MS)
}

/** Dispara sem esperar, com a falha tratada (aviso + console). Aceita o retorno de qualquer função (promise ou não). */
export function emSegundoPlano(p: unknown): void {
  if (p && typeof (p as Promise<unknown>).then === 'function') (p as Promise<unknown>).then(undefined, (e: unknown) => reportarFalha(e))
}

let instalada = false
/**
 * Rejeição não tratada em qualquer lugar do front cai no mesmo aviso (uma vez por carga da página). Exceção síncrona
 * não tratada (evento `error`) só vai para o log local de erros: o comportamento visível dela não muda.
 */
export function instalarCapturaGlobal(): void {
  if (instalada || typeof window === 'undefined') return
  instalada = true
  window.addEventListener('unhandledrejection', (ev) => {
    ev.preventDefault()
    reportarFalha(ev.reason, 'rejeicao-nao-tratada')
  })
  window.addEventListener('error', (ev) => {
    // erro de carga de recurso (img/script) não tem `error`: não é exceção do código
    if (ev.error !== undefined && ev.error !== null) registrarNoLog?.('erro-global', ev.error)
  })
}
