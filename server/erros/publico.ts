/** API pública dos erros em runtime (Fase 7.1): quem registra uma falha usa só isto. */
export { registrarErro, type ContextoDoErro } from './registro'
export { registrarFalhaDeRpc, registrarFalhaOperacional } from './classificar'
