import { definirChamada } from '../definicao'

/**
 * Prova de conceito do "Sign in with ChatGPT": uma mensagem digitada pelo usuário vai DIRETO à
 * Responses API com o plano ChatGPT dele (motor `chatgpt`, sem Codex e sem API key). O prompt é o
 * próprio texto do usuário; nada de contexto pessoal, Memória Pessoal ou dados de outros módulos.
 * Modelo/effort escolhidos na tela da POC (modelos vêm da conta).
 * Usado em: server/ia/chatgpt/poc.ts (Configurações → Integrações → ChatGPT).
 */
export const iaChatgptPoc = definirChamada<{ prompt: string }>({
  id: 'ia.chatgptPoc',
  modulo: 'ia',
  tipo: 'executa',
  motor: 'chatgpt',
  modelo: { setting: 'chatgpt_poc_model', padrao: '' },
  effort: { setting: 'chatgpt_poc_effort', padrao: '' },
  arquivo: 'ia/chatgptPoc.ts',
  usadoEm: 'server/ia/chatgpt/poc.ts (Configurações → Integrações → ChatGPT)',
  template: '{{prompt}}',
  preparar: (p) => ({ prompt: p.prompt }),
  exemplo: { prompt: 'Explique em duas frases o que um plano do Terraform mostra antes de aplicar uma mudança.' }
})
