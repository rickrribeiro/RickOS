/**
 * O que vira registro de erro (Fase 7.1). Regra determinística, sem IA: condição esperada não é bug.
 *
 * Nunca registrado:
 *  - cancelamento (AbortError, ABORT_ERR);
 *  - rede indisponível ou instável (ENOTFOUND, ECONNREFUSED, ETIMEDOUT, ECONNRESET, EAI_AGAIN, `fetch failed`
 *    causado por um desses): é a condição offline normal, e a saúde da integração já a mostra;
 *  - recusa de contrato, de operação só local e de caminho (o cliente mandou algo inválido);
 *  - IA desligada no interruptor global (server/ia/interruptor.ts): é escolha do usuário.
 *
 * Nos canais RPC, `Error` simples também não: é como os handlers devolvem validação e regra de negócio ao usuário
 * (`throw new Error(tt(...))`). Ficam as falhas com cara de defeito: TypeError, RangeError, ReferenceError,
 * SyntaxError, erros do SQLite e de sistema de arquivos/processo (com `code`) e qualquer subclasse própria.
 * Limite conhecido: um `throw new Error('...')` inesperado dentro de um handler RPC não é registrado.
 */

const REDE = new Set(['ENOTFOUND', 'ECONNREFUSED', 'ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'ENETDOWN', 'EPIPE', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET', 'UND_ERR_HEADERS_TIMEOUT'])
const RECUSAS = new Set(['ErroDeContrato', 'OperacaoSoLocal', 'CaminhoRecusado', 'IaDesligada'])

const codigo = (e: unknown): string | undefined => {
  const c = (e as { code?: unknown } | null)?.code
  return typeof c === 'string' ? c : undefined
}

export function cancelamento(e: unknown): boolean {
  return (e as { name?: unknown } | null)?.name === 'AbortError' || codigo(e) === 'ABORT_ERR'
}

export function falhaDeRede(e: unknown): boolean {
  for (let x: unknown = e, i = 0; x && i < 3; x = (x as { cause?: unknown }).cause, i++) {
    const c = codigo(x)
    if (c && REDE.has(c)) return true
    if (x instanceof TypeError && /^fetch failed$/i.test(x.message)) {
      const causa = (x as { cause?: unknown }).cause
      if (!causa || falhaDeRede(causa)) return true
    }
  }
  return false
}

const recusa = (e: unknown): boolean => e instanceof Error && (RECUSAS.has(e.constructor?.name) || RECUSAS.has(e.name))

/** Falha de job, de integração ou do processo: registra tudo menos o esperado. */
export function registrarFalhaOperacional(e: unknown): boolean {
  return !cancelamento(e) && !falhaDeRede(e) && !recusa(e)
}

/** Falha de canal RPC: só o que tem cara de defeito (ver o topo). */
export function registrarFalhaDeRpc(e: unknown): boolean {
  if (!registrarFalhaOperacional(e)) return false
  if (!(e instanceof Error)) return true
  if (codigo(e)) return true
  return Object.getPrototypeOf(e) !== Error.prototype
}
