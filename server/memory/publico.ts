/**
 * API pública da Memória Pessoal para outros módulos do servidor: só os canais de integração aprovados
 * (`integrations.ts`, que passam pela política deny-by-default de `policy.ts`). Nada além disso sai da memória.
 */
export { newsDigestContext, newsRadarContext } from './integrations'
