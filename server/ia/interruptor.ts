import { getSetting } from '../configuracoes'
import { tt } from '../i18n'

/**
 * Interruptor global de IA (Configurações → IA). Desligado, nenhum transporte de IA executa: cada um da lista
 * `TRANSPORTE` do guardrail (server/ia/__tests__/guardrails.test.ts) chama `exigirIaLigada()` antes de abrir CLI,
 * SDK ou HTTP. Exceção: `aiconv/usageLimits.ts`, que só lê os limites de uso e não envia prompt.
 * O que não depende de IA (regras de Automações, sincronizações, backup…) segue igual.
 */
export const CHAVE_IA_DESLIGADA = 'ia_desligada'

export async function iaDesligada(): Promise<boolean> {
  return (await getSetting(CHAVE_IA_DESLIGADA)) === '1'
}

/** Condição esperada, não defeito: o registro de erros em runtime a ignora (server/erros/classificar.ts). */
export class IaDesligada extends Error {
  constructor() {
    super(tt('services.iaDesligada'))
    this.name = 'IaDesligada'
  }
}

export async function exigirIaLigada(): Promise<void> {
  if (await iaDesligada()) throw new IaDesligada()
}
