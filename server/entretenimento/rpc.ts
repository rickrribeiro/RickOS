import { PASSOS, type Passo } from '../../shared/entretenimento'
import { contratoEnt } from '../../shared/entretenimentoContrato'
import { registrarContrato, type Handle } from '../contratos'
import { broadcast } from '../events'
import { tt } from '../i18n'
import { definirCapa, limparCapa, removerCapa, type AlvoCapa } from './capas'
import * as importacao from './importacao'
import * as radar from './radar'
import * as repo from './repo'

/**
 * Implementação dos canais `ent:*`, definidos no contrato `shared/entretenimentoContrato.ts` (nomes, argumentos já
 * validados, retorno, tipo, visibilidade). Só `verificar` chama IA (Radar), sempre por clique.
 */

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
  registrarContrato(handle, contratoEnt, {
    // leituras
    listar: () => repo.listarObras(),
    obter: (id) => repo.obterObra(id),
    franquias: () => repo.listarFranquias(),
    historico: (filtro) => repo.listarHistorico(filtro ?? {}),
    estatisticas: (filtro) => repo.estatisticas(filtro ?? {}),
    paginaHistorico: (filtro) => repo.paginaHistorico(filtro ?? {}),

    // obras
    criar: (input, reqId) =>
      umaVez(reqId, async () => {
        const o = await repo.criarObra(input)
        mudou('obra', o.id)
        return o
      }),
    atualizar: async (id, patch) => {
      const o = await repo.atualizarObra(id, patch)
      mudou('obra', o.id)
      return o
    },
    excluir: async (id) => {
      await limparCapa(await repo.excluirObra(id))
      mudou('obra', id)
    },

    // progresso e ciclos
    progresso: (id, progresso, opts, reqId) =>
      umaVez(reqId, async () => {
        const r = await repo.definirProgresso(id, progresso, { correcao: !!opts?.correcao })
        mudou('progresso', r.obra.id)
        return r
      }),
    avancar: (id, p, reqId) =>
      umaVez(reqId, async () => {
        const r = await repo.avancarProgresso(id, passo(p))
        mudou('progresso', r.obra.id)
        return r
      }),
    desfazer: async (token) => {
      const o = await repo.desfazer(token)
      mudou('progresso', o.id)
      return o
    },
    novoCiclo: (id, reqId) =>
      umaVez(reqId, async () => {
        const o = await repo.novoCiclo(id)
        mudou('progresso', o.id)
        return o
      }),
    editarCiclo: async (cicloId, datas) => {
      const o = await repo.editarCiclo(cicloId, datas)
      mudou('progresso', o.id)
      return o
    },

    // franquias
    criarFranquia: (input, reqId) =>
      umaVez(reqId, async () => {
        const f = await repo.criarFranquia(input)
        mudou('franquia')
        return f
      }),
    atualizarFranquia: async (id, patch) => {
      const f = await repo.atualizarFranquia(id, patch)
      mudou('franquia')
      return f
    },
    excluirFranquia: async (id) => {
      await limparCapa(await repo.excluirFranquia(id))
      mudou('franquia')
    },

    // capas (enviadas pelo usuário; nunca geradas nem baixadas sozinhas)
    definirCapa: async (alvo: AlvoCapa, id, base64) => {
      const nome = await definirCapa(alvo, id, base64)
      mudou(alvo === 'obra' ? 'obra' : 'franquia', alvo === 'obra' ? id : null)
      return nome
    },
    removerCapa: async (alvo: AlvoCapa, id) => {
      await removerCapa(alvo, id)
      mudou(alvo === 'obra' ? 'obra' : 'franquia', alvo === 'obra' ? id : null)
    },

    // Radar: IA SÓ por clique (verificar). Abrir a aba, cadastrar ou mexer no progresso nunca consulta.
    radarEstado: () => radar.estadoRadar(),
    radarPlano: (escopo) => radar.planoRadar(escopo),
    verificar: (escopo, reqId) => umaVez(reqId, () => radar.verificarNovidades(escopo)),
    novidades: (filtro) => radar.listarNovidades(filtro ?? {}),
    marcarNovidade: async (id, status) => {
      await radar.marcarNovidade(id, status)
      mudou('radar')
    },
    adicionarRelacionada: (id, input, reqId) =>
      umaVez(reqId, async () => {
        const o = await radar.adicionarRelacionada(id, input)
        mudou('obra', o.id)
        return o
      }),

    // importação (CSV): a prévia só lê; importar grava após confirmação, numa transação, com backup antes
    importarPrevia: (texto, edicoes, acoes) => importacao.previaImportacao(texto, edicoes ?? {}, acoes ?? {}),
    importar: (texto, edicoes, acoes, reqId) =>
      umaVez(reqId, async () => {
        const r = await importacao.importar(texto, edicoes, acoes)
        mudou('importacao')
        return r
      }),

    // lançamentos conhecidos (manuais)
    registrarLancamento: async (obraId, input) => {
      const l = await repo.registrarLancamento(obraId, input, 'manual')
      mudou('lancamento', obraId)
      return l
    },
    excluirLancamento: async (id) => {
      await repo.excluirLancamento(id)
      mudou('lancamento')
    }
  })
}
