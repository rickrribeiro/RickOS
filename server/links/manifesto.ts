import { definirModuloServidor } from '../manifesto'
import { migrarLinksV2, migrarLinksV2Importacao, migrarLinksV2Rotina } from './migracao'
import { registerLinksRpc } from './rpc'

/**
 * Módulo `links` no servidor (docs/links/). Canais `links:*` (ainda sem contrato tipado: registro legado) e o código
 * das migrações centrais antigas 50–52 (Links V2), que db.ts executa pelo número sem importar o módulo.
 */
export const manifesto = definirModuloServidor({
  id: 'links',
  registrarRpc: registerLinksRpc,
  passosDeMigracaoLegada: { 50: migrarLinksV2, 51: migrarLinksV2Importacao, 52: migrarLinksV2Rotina }
})
