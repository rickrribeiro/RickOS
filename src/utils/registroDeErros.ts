import { clienteDe } from '../api/contratos'
import { veioDoServidor } from '../api/transport'
import { contratoErros, type OPERACOES_DO_FRONT } from '../../shared/contratos/erros'

/**
 * Falhas do front para o log local de erros (Fase 7.1, docs/operacao/erros-em-runtime.md). Fica de fora:
 *  - erro que o servidor devolveu (já registrado lá quando é defeito; validação não é bug);
 *  - sem rede, cancelamento, chunk que sumiu depois de uma atualização e o aviso benigno do ResizeObserver;
 *  - repetição: a mesma falha no máximo 1 vez por minuto, e no máximo 30 envios por carga da página.
 * O envio nunca gera outro envio: falha ao enviar é ignorada em silêncio (sem laço). O servidor refaz a
 * sanitização; aqui só se escolhe o que mandar e se corta o tamanho. Ligado pelo shell (src/iniciar.tsx →
 * `definirRegistroNoLog` de segundoPlano.ts): a plataforma do front não depende deste módulo.
 */
type Operacao = (typeof OPERACOES_DO_FRONT)[number]

const ESPERADOS = [
  /^Failed to fetch$/i,
  /^Load failed$/i,
  /^NetworkError when attempting to fetch resource/i,
  /^The (network connection|Internet connection) (was lost|appears to be offline)/i,
  /dynamically imported module|Importing a module script failed|Unable to preload CSS/i,
  /^ResizeObserver loop/i
]

const recentes = new Map<string, number>()
let cliente: ReturnType<typeof clienteDe<typeof contratoErros.canais>> | null = null
let enviados = 0
let enviando = false

export function falhaEsperadaNoFront(e: unknown): boolean {
  if (veioDoServidor(e)) return true
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  const nome = (e as { name?: unknown } | null)?.name
  if (nome === 'AbortError') return true
  const msg = e instanceof Error ? e.message : typeof e === 'string' ? e : ''
  return ESPERADOS.some((re) => re.test(msg))
}

function paginaAtual(): string | undefined {
  const m = /^#\/([a-z0-9-]{1,40})/i.exec(typeof location !== 'undefined' ? location.hash : '')
  return m ? m[1].toLowerCase() : undefined
}

export function registrarFalhaDoFront(operacao: Operacao, e: unknown): void {
  if (enviando || enviados >= 30) return
  try {
    if (falhaEsperadaNoFront(e)) return
    const classe = e instanceof Error ? e.name || 'Error' : typeof e
    const mensagem = (e instanceof Error ? e.message : typeof e === 'string' ? e : '').slice(0, 2_000)
    const chave = `${classe}|${mensagem.slice(0, 160)}`
    const agora = Date.now()
    if (agora - (recentes.get(chave) ?? 0) < 60_000) return
    recentes.set(chave, agora)
    if (recentes.size > 100) recentes.delete(recentes.keys().next().value as string)
    enviados++
    const codigo = (e as { code?: unknown } | null)?.code
    enviando = true
    cliente ??= clienteDe(contratoErros)
    cliente.registrar({
      operacao,
      classe: classe.slice(0, 80),
      mensagem,
      pilha: e instanceof Error && typeof e.stack === 'string' ? e.stack.slice(0, 16_000) : '',
      ...(paginaAtual() ? { pagina: paginaAtual() } : {}),
      ...(typeof codigo === 'string' || typeof codigo === 'number' ? { codigo: String(codigo).slice(0, 60) } : {})
    }).catch(() => undefined)
  } catch {
    // o registro nunca derruba nem repete nada
  } finally {
    enviando = false
  }
}
