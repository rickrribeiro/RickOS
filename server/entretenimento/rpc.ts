import { PASSOS, type Passo } from '../../shared/entretenimento'
import { broadcast } from '../events'
import { tt } from '../i18n'
import * as repo from './repo'

/**
 * Canais `ent:*` do Entretenimento. Nenhum deles chama IA: as ações de IA (E04+) terão canais
 * próprios, disparados só por botão.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handle = (channel: string, fn: (event: unknown, ...args: any[]) => unknown) => void

const mudou = (kind: string, obraId?: number): void => broadcast('ent:updated', { kind, obraId: obraId ?? null })

const passo = (v: unknown): Passo => {
  if (!(PASSOS as readonly string[]).includes(String(v))) throw new repo.EntError(tt('ent.erro.passoInvalido'))
  return v as Passo
}

export function registerEntretenimentoRpc(handle: Handle): void {
  // leituras
  handle('ent:listar', () => repo.listarObras())
  handle('ent:obter', (_e, id: number) => repo.obterObra(id))
  handle('ent:franquias', () => repo.listarFranquias())
  handle('ent:historico', (_e, filtro?: repo.FiltroHistorico) => repo.listarHistorico(filtro ?? {}))

  // obras
  handle('ent:criar', async (_e, input: repo.ObraInput) => {
    const o = await repo.criarObra(input ?? ({} as repo.ObraInput))
    mudou('obra', o.id)
    return o
  })
  handle('ent:atualizar', async (_e, id: number, patch: Parameters<typeof repo.atualizarObra>[1]) => {
    const o = await repo.atualizarObra(id, patch ?? {})
    mudou('obra', o.id)
    return o
  })
  handle('ent:excluir', async (_e, id: number) => {
    await repo.excluirObra(id)
    mudou('obra', id)
  })

  // progresso e ciclos
  handle('ent:progresso', async (_e, id: number, progresso: Parameters<typeof repo.definirProgresso>[1], opts?: { correcao?: boolean }) => {
    const o = await repo.definirProgresso(id, progresso ?? {}, { correcao: !!opts?.correcao })
    mudou('progresso', o.id)
    return o
  })
  handle('ent:avancar', async (_e, id: number, p: Passo) => {
    const o = await repo.avancarProgresso(id, passo(p))
    mudou('progresso', o.id)
    return o
  })
  handle('ent:novoCiclo', async (_e, id: number) => {
    const o = await repo.novoCiclo(id)
    mudou('progresso', o.id)
    return o
  })

  // franquias
  handle('ent:criarFranquia', async (_e, input: repo.FranquiaInput) => {
    const f = await repo.criarFranquia(input ?? ({} as repo.FranquiaInput))
    mudou('franquia')
    return f
  })
  handle('ent:atualizarFranquia', async (_e, id: number, patch: Partial<repo.FranquiaInput>) => {
    const f = await repo.atualizarFranquia(id, patch ?? {})
    mudou('franquia')
    return f
  })
  handle('ent:excluirFranquia', async (_e, id: number) => {
    await repo.excluirFranquia(id)
    mudou('franquia')
  })

  // lançamentos conhecidos (manuais)
  handle('ent:registrarLancamento', async (_e, obraId: number, input: repo.LancamentoInput) => {
    const l = await repo.registrarLancamento(obraId, input, 'manual')
    mudou('lancamento', obraId)
    return l
  })
  handle('ent:excluirLancamento', async (_e, id: number) => {
    await repo.excluirLancamento(id)
    mudou('lancamento')
  })
}
