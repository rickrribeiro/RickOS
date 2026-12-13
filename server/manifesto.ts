import type { Canais, Contrato } from '../shared/contratos/rpc'
import type { Identidades, ManifestoBase } from '../shared/modulos/registro'
import type { Handle } from './contratos'
import type { MigracaoDeModulo } from './database/migracoesDeModulos'

/**
 * Manifesto de módulo no SERVIDOR (Fase 3, entrega 3.5; docs/arquitetura/modulos.md): o que o módulo traz para o
 * processo do servidor. Estático: um arquivo `server/<modulo>/manifesto.ts`, registrado em `server/modulos.ts`.
 */
export interface JobDeModulo {
  /** Único entre todos os módulos. */
  id: string
  descricao: string
  /** Liga o job quando o agendador começa; devolve como desligar. Não roda nos testes (`semAgendador`). */
  iniciar(): () => void
}

export interface ManifestoServidor extends ManifestoBase {
  /** Contratos públicos que o módulo implementa (`shared/contratos/rpc.ts`). */
  contratos?: readonly Contrato<string, Canais>[]
  /** Registra os handlers RPC do módulo (contratos e, no legado, canais soltos). */
  registrarRpc?: (handle: Handle) => void
  jobs?: readonly JobDeModulo[]
  /** Migrações do módulo (server/database/migracoesDeModulos.ts), na ordem; ids estáveis, nunca editadas depois de aplicadas. */
  migracoes?: readonly MigracaoDeModulo[]
  /** API pública do módulo para outros módulos do servidor (ADR-A02), relativa à raiz. */
  apiPublica?: string
}

export const definirModuloServidor = <const M extends ManifestoServidor>(m: M): M => m

export const identidadesServidor = (m: ManifestoServidor): Identidades => ({
  contrato: (m.contratos ?? []).map((c) => c.ns),
  job: (m.jobs ?? []).map((j) => j.id),
  migracao: (m.migracoes ?? []).map((x) => `${m.id}:${x.id}`)
})
