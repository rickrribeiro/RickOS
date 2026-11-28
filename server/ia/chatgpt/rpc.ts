import * as conta from './conta'
import * as poc from './poc'

/**
 * Canais `chatgpt:*` (Sign in with ChatGPT, prova de conceito). Nenhum devolve token: o estado é
 * público (conectado, e-mail, escopo do plano concedido) e as execuções só têm metadados + texto.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handle = (channel: string, fn: (event: unknown, ...args: any[]) => unknown) => void

const texto = (v: unknown, max: number): string => String(v ?? '').slice(0, max)
const slug = (v: unknown): string => {
  const s = texto(v, 80).trim()
  if (!/^[A-Za-z0-9._:-]{1,80}$/.test(s)) throw new Error('Modelo inválido.')
  return s
}
const ESFORCOS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']

export function registerChatgptRpc(handle: Handle): void {
  handle('chatgpt:estado', () => conta.estado())
  handle('chatgpt:conectar', () => conta.iniciarConexao())
  handle('chatgpt:cancelarConexao', () => conta.cancelarConexao())
  handle('chatgpt:desconectar', () => conta.desconectar())
  handle('chatgpt:modelos', () => conta.listarModelos())
  handle('chatgpt:testar', (_e, input: { modelo: string; effort?: string | null; prompt: string; verbosity?: string | null }) => {
    const prompt = texto(input?.prompt, 200_000)
    if (!prompt.trim()) throw new Error('Escreva a mensagem.')
    const effort = input?.effort && ESFORCOS.includes(input.effort) ? input.effort : null
    const verbosity = input?.verbosity === 'low' || input?.verbosity === 'medium' || input?.verbosity === 'high' ? input.verbosity : null
    return poc.testar({ modelo: slug(input?.modelo), effort, prompt, verbosity })
  })
  handle('chatgpt:cancelar', (_e, runId: string) => poc.cancelar(texto(runId, 64)))
  handle('chatgpt:execucoes', () => poc.execucoes())
}
