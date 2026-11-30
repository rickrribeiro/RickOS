import { PASSOS, type Passo } from '../../shared/entretenimento'
import { broadcast } from '../events'
import { tt } from '../i18n'
import { definirCapa, limparCapa, removerCapa, type AlvoCapa } from './capas'
import * as importacao from './importacao'
import * as radar from './radar'
import * as repo from './repo'

/**
 * Canais `ent:*` do Entretenimento. Nenhum deles chama IA nem busca nada na internet: as ações de
 * IA e de metadados externos (E04+) terão canais próprios, disparados só por botão.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handle = (channel: string, fn: (event: unknown, ...args: any[]) => unknown) => void

const mudou = (kind: string, obraId?: number | null): void => broadcast('ent:updated', { kind, obraId: obraId ?? null })

const passo = (v: unknown): Passo => {
  if (!(PASSOS as readonly string[]).includes(String(v))) throw new repo.EntError(tt('ent.erro.passoInvalido'))
  return v as Passo
}

/**
 * Idempotência por pedido: o cliente manda um `reqId` em cada escrita que cria algo (cadastro,
 * +1, progresso). Repetir o mesmo `reqId` (duplo clique, reenvio após falha de rede) devolve o
 * MESMO resultado, sem gravar de novo.
 */
const JANELA_MS = 2 * 60_000
const pedidos = new Map<string, { em: number; r: Promise<unknown> }>()
export function umaVez<T>(reqId: unknown, fn: () => Promise<T>): Promise<T> {
  if (typeof reqId !== 'string' || !/^[\w-]{8,64}$/.test(reqId)) return fn()
  const agora = Date.now()
  for (const [k, v] of pedidos) if (agora - v.em > JANELA_MS) pedidos.delete(k)
  const existente = pedidos.get(reqId)
  if (existente) return existente.r as Promise<T>
  const r = fn()
  pedidos.set(reqId, { em: agora, r })
  // falhou: libera o reqId para uma nova tentativa de verdade
  r.catch(() => pedidos.delete(reqId))
  return r
}

export function registerEntretenimentoRpc(handle: Handle): void {
  radar.definirAviso((ids) => mudou('radar', ids?.length === 1 ? ids[0] : null))
  // leituras
  handle('ent:listar', () => repo.listarObras())
  handle('ent:obter', (_e, id: number) => repo.obterObra(id))
  handle('ent:franquias', () => repo.listarFranquias())
  handle('ent:historico', (_e, filtro?: repo.FiltroHistorico) => repo.listarHistorico(filtro ?? {}))
  handle('ent:estatisticas', (_e, filtro?: repo.FiltroHistorico) => repo.estatisticas(filtro ?? {}))
  handle('ent:paginaHistorico', (_e, filtro?: repo.FiltroHistorico) => repo.paginaHistorico(filtro ?? {}))

  // obras
  handle('ent:criar', (_e, input: repo.ObraInput, reqId?: string) =>
    umaVez(reqId, async () => {
      const o = await repo.criarObra(input ?? ({} as repo.ObraInput))
      mudou('obra', o.id)
      return o
    })
  )
  handle('ent:atualizar', async (_e, id: number, patch: Parameters<typeof repo.atualizarObra>[1]) => {
    const o = await repo.atualizarObra(id, patch ?? {})
    mudou('obra', o.id)
    return o
  })
  handle('ent:excluir', async (_e, id: number) => {
    await limparCapa(await repo.excluirObra(id))
    mudou('obra', id)
  })

  // progresso e ciclos
  handle('ent:progresso', (_e, id: number, progresso: Parameters<typeof repo.definirProgresso>[1], opts?: { correcao?: boolean }, reqId?: string) =>
    umaVez(reqId, async () => {
      const r = await repo.definirProgresso(id, progresso ?? {}, { correcao: !!opts?.correcao })
      mudou('progresso', r.obra.id)
      return r
    })
  )
  handle('ent:avancar', (_e, id: number, p: Passo, reqId?: string) =>
    umaVez(reqId, async () => {
      const r = await repo.avancarProgresso(id, passo(p))
      mudou('progresso', r.obra.id)
      return r
    })
  )
  handle('ent:desfazer', async (_e, token: string) => {
    const o = await repo.desfazer(token)
    mudou('progresso', o.id)
    return o
  })
  handle('ent:novoCiclo', (_e, id: number, reqId?: string) =>
    umaVez(reqId, async () => {
      const o = await repo.novoCiclo(id)
      mudou('progresso', o.id)
      return o
    })
  )

  handle('ent:editarCiclo', async (_e, cicloId: number, datas: { iniciadoEm?: string; terminadoEm?: string }) => {
    const o = await repo.editarCiclo(cicloId, datas ?? {})
    mudou('progresso', o.id)
    return o
  })

  // franquias
  handle('ent:criarFranquia', (_e, input: repo.FranquiaInput, reqId?: string) =>
    umaVez(reqId, async () => {
      const f = await repo.criarFranquia(input ?? ({} as repo.FranquiaInput))
      mudou('franquia')
      return f
    })
  )
  handle('ent:atualizarFranquia', async (_e, id: number, patch: Partial<repo.FranquiaInput>) => {
    const f = await repo.atualizarFranquia(id, patch ?? {})
    mudou('franquia')
    return f
  })
  handle('ent:excluirFranquia', async (_e, id: number) => {
    await limparCapa(await repo.excluirFranquia(id))
    mudou('franquia')
  })

  // capas (enviadas pelo usuário; nunca geradas nem baixadas sozinhas)
  handle('ent:definirCapa', async (_e, alvo: AlvoCapa, id: number, base64: string) => {
    const nome = await definirCapa(alvo, id, base64)
    mudou(alvo === 'obra' ? 'obra' : 'franquia', alvo === 'obra' ? id : null)
    return nome
  })
  handle('ent:removerCapa', async (_e, alvo: AlvoCapa, id: number) => {
    await removerCapa(alvo, id)
    mudou(alvo === 'obra' ? 'obra' : 'franquia', alvo === 'obra' ? id : null)
  })

  // Radar: IA SÓ por clique (ent:verificar). Abrir a aba, cadastrar ou mexer no progresso nunca consulta.
  handle('ent:radarEstado', () => radar.estadoRadar())
  handle('ent:radarPlano', (_e, escopo: Parameters<typeof radar.planoRadar>[0]) => radar.planoRadar(escopo ?? { tipo: 'todas' }))
  handle('ent:verificar', (_e, escopo: Parameters<typeof radar.verificarNovidades>[0], reqId?: string) => umaVez(reqId, () => radar.verificarNovidades(escopo ?? { tipo: 'todas' })))
  handle('ent:novidades', (_e, filtro?: { dispensadas?: boolean }) => radar.listarNovidades(filtro ?? {}))
  handle('ent:marcarNovidade', async (_e, id: number, status: Parameters<typeof radar.marcarNovidade>[1]) => {
    await radar.marcarNovidade(id, status)
    mudou('radar')
  })
  handle('ent:adicionarRelacionada', (_e, id: number, input: repo.ObraInput, reqId?: string) =>
    umaVez(reqId, async () => {
      const o = await radar.adicionarRelacionada(id, input)
      mudou('obra', o.id)
      return o
    })
  )

  // importação (CSV): a prévia só lê; importar grava após confirmação, numa transação, com backup antes
  handle('ent:importarPrevia', (_e, texto: string, edicoes?: Parameters<typeof importacao.previaImportacao>[1], acoes?: Parameters<typeof importacao.previaImportacao>[2]) =>
    importacao.previaImportacao(texto, edicoes ?? {}, acoes ?? {})
  )
  handle('ent:importar', (_e, texto: string, edicoes?: Parameters<typeof importacao.importar>[1], acoes?: Parameters<typeof importacao.importar>[2], reqId?: string) =>
    umaVez(reqId, async () => {
      const r = await importacao.importar(texto, edicoes ?? {}, acoes ?? {})
      mudou('importacao')
      return r
    })
  )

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
