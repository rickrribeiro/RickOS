import crypto from 'crypto'
import { getSetting, setSetting } from './configuracoes'
import { escritasIndependentes } from './database/autocommit'
import { chamadaRemota, exigirChamadaLocal } from './seguranca'
import { SERVER_ONLY_KEYS } from './services/secrets'

/**
 * Configurações com efeito indireto (Fase 6B.0). Um valor gravado agora e USADO depois por um processo local
 * (programa do agente, ferramentas liberadas sem perguntar, pastas varridas ou onde o agente roda) não pode vir de um
 * cliente remoto: senão o celular, um proxy ou quem tiver a chave configura uma execução privilegiada para mais tarde.
 *
 *  - ESCRITA: só deste computador (`exigirChamadaLocal`, 403 por proxy ou rede); a escrita local registra o valor
 *    como confirmado.
 *  - USO: o valor só vale se foi confirmado localmente. Valor ANTIGO já gravado no banco não é presumido autorizado
 *    (pode ter vindo de um cliente remoto antes desta regra): até alguém salvá-lo de novo neste computador, quem usa
 *    recusa (comando do agente) ou cai no padrão (ferramentas, raízes de scan), com aviso.
 *
 * Guardado como hashes na própria tabela settings (`local_confirmado.<tipo>`; sem migração), nunca devolvido aos
 * clientes nem gravável por `settings:set`. Proteção contra configuração remota, NÃO contra um processo local que
 * escreva no banco: esse já tem o computador.
 */
export type TipoConfirmado = 'comando-de-agente' | 'ferramentas-permitidas' | 'raiz-de-scan' | 'pasta-remota' | 'valor-privilegiado' | 'prompt-sobrescrito'

export const PREFIXO_CONFIRMACAO = 'local_confirmado.'
/** Hashes guardados por tipo (os mais recentes). Prompts: um por chamada do catálogo, com folga para edições. */
const MAX: Partial<Record<TipoConfirmado, number>> = { 'prompt-sobrescrito': 512 }
const MAX_PADRAO = 64

const chave = (tipo: TipoConfirmado): string => `${PREFIXO_CONFIRMACAO}${tipo}`
const hash = (valor: string): string => crypto.createHash('sha256').update(valor.trim()).digest('hex')

async function lista(tipo: TipoConfirmado): Promise<string[]> {
  try {
    const v = JSON.parse((await getSetting(chave(tipo))) || '[]') as unknown
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

/** Registra o valor como confirmado NESTE computador. Recusa (OperacaoSoLocal → 403) se a chamada veio de fora. */
export async function confirmarLocal(tipo: TipoConfirmado, valor: string): Promise<void> {
  exigirChamadaLocal(`confirmar ${tipo}`)
  if (!valor.trim()) return
  const h = hash(valor)
  const atual = (await lista(tipo)).filter((x) => x !== h)
  // fato próprio e idempotente ("este valor foi digitado aqui"), gravado ANTES do valor que ele libera: se a gravação do
  // valor falhar depois, sobra só um hash que não libera nada que não tenha sido digitado neste computador
  await escritasIndependentes('confirmação local de configuração: idempotente, antes do valor', () => setSetting(chave(tipo), JSON.stringify([h, ...atual].slice(0, MAX[tipo] ?? MAX_PADRAO))))
}

export async function confirmadoLocalmente(tipo: TipoConfirmado, valor: string): Promise<boolean> {
  return (await lista(tipo)).includes(hash(valor))
}

/**
 * Chaves de `settings` com efeito indireto: `settings:set` exige chamada local e confirma o valor. O tipo diz qual
 * conferência o uso faz. `null`: só exige local (o uso confere a ESTRUTURA do valor, não a procedência).
 */
export const CONFIGURACOES_DE_EFEITO_INDIRETO: Readonly<Record<string, TipoConfirmado | null>> = {
  claude_command: 'comando-de-agente',
  codex_command: 'comando-de-agente',
  claude_allowed_tools: 'ferramentas-permitidas',
  git_scan_roots: 'raiz-de-scan',
  // pasta de configuração do Claude (outra conta): o uso aceita só ~/.claude ou ~/.claude-<nome> existentes
  flights_chrome_config_dir: null
}

/**
 * Chaves comuns em que só ALGUNS valores preparam execução privilegiada (6C.0). Gravar um desses valores exige chamada
 * local e confirma `chave=valor`; o uso confere com `valorPrivilegiadoAutorizado` e cai no comportamento seguro quando
 * o valor (inclusive legado) não foi confirmado aqui. Os outros valores continuam configuráveis de qualquer cliente.
 */
export const VALORES_PRIVILEGIADOS: Readonly<Record<string, (valor: string) => boolean>> = {
  // liga o Claude dirigindo o Chrome logado do usuário (claude --chrome)
  flights_chrome_assisted: (v) => v.trim() === '1',
  // delegação de agente sem tempo máximo
  projects_delegation_timeout_min: (v) => v.trim() !== '' && Number(v) === 0,
  // apaga prévias Git abandonadas de Estudos (server/estudos/previas.ts): exclusão de arquivos só por decisão local
  'estudos.limparPreviasAbandonadas': (v) => v.trim() === '1'
}

const valorPrivilegiado = (key: string, value: string): string => `${key}=${value.trim()}`

/** O valor salvo pode ser usado? Valor comum: sim. Valor privilegiado: só se confirmado neste computador. */
export async function valorPrivilegiadoAutorizado(key: string, value: string | null | undefined): Promise<boolean> {
  const privilegiado = VALORES_PRIVILEGIADOS[key]
  if (!privilegiado || value == null || !privilegiado(value)) return true
  return confirmadoLocalmente('valor-privilegiado', valorPrivilegiado(key, value))
}

/** Política do `settings:set`. Lança se a chave for interna ou se a chamada remota tentar uma chave de efeito indireto. */
export async function aoGravarConfiguracao(key: string, value: string): Promise<void> {
  if (key.startsWith(PREFIXO_CONFIRMACAO)) throw new OperacaoInterna()
  // credenciais só do servidor: têm canal próprio (chats:setConfig, news:setGeminiKey); settings:set não as troca
  if (SERVER_ONLY_KEYS.has(key)) throw new OperacaoInterna()
  const privilegiado = VALORES_PRIVILEGIADOS[key]
  if (privilegiado?.(value)) {
    exigirChamadaLocal(`configuração ${key}`)
    await confirmarLocal('valor-privilegiado', valorPrivilegiado(key, value))
    return
  }
  if (!(key in CONFIGURACOES_DE_EFEITO_INDIRETO)) return
  exigirChamadaLocal(`configuração ${key}`)
  const tipo = CONFIGURACOES_DE_EFEITO_INDIRETO[key]
  if (!tipo) return
  if (key === 'git_scan_roots') for (const r of separarRaizes(value)) await confirmarLocal(tipo, r)
  else await confirmarLocal(tipo, value)
}

export class OperacaoInterna extends Error {
  constructor() {
    super('chave interna do servidor')
    this.name = 'OperacaoInterna'
  }
}

export const separarRaizes = (raw: string): string[] =>
  raw
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean)

/** Para quem decide usar um valor só quando a CHAMADA atual é remota (ex.: pasta do projeto onde o agente roda). */
export const precisaConfirmacao = (): boolean => chamadaRemota()
