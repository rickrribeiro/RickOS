/**
 * Captura de abas do Safari (LK-308): SÓ no processo principal do app desktop no macOS. Exposta ao renderer pelo
 * preload (`window.desktop.safari`); não existe canal RPC nem rota HTTP: a PWA, o celular ou um cliente remoto não
 * têm como controlar o Safari. Cada chamada confere que veio da própria interface do rickOS.
 */
import { execFile } from 'node:child_process'
import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import {
  planejarFechamento, validarIdsJanelas, validarPedidos, type AbaSafari, type ErroSafari, type JanelaSafari, type MotivoMantida, type PedidoFechar,
  type ResultadoSafari
} from '../../shared/links/safari'
import { JXA_ESTADO, JXA_FECHAR, JXA_LER, JXA_MOSTRAR } from './safariJxa'

const TIMEOUT_MS = 20_000

export type Executor = (script: string, args: string[]) => Promise<string>

/** Erro do osascript → motivo para a interface (-1743 = Automação negada; -600 = app não está rodando). */
export function classificarErroOsascript(stderr: string, mensagem: string, morto: boolean): ErroSafari {
  if (morto) return 'timeout'
  const t = `${stderr} ${mensagem}`
  if (/-1743|not authori[sz]ed|não autorizado/i.test(t)) return 'permissao'
  if (/-600|isn.t running|não está em execução/i.test(t)) return 'safari_fechado'
  return 'falha'
}

/** osascript com o script constante; argumentos só como argv (JSON). */
export const executarOsascript: Executor = (script, args) =>
  new Promise((ok, falha) => {
    execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script, ...args], { timeout: TIMEOUT_MS, maxBuffer: 32 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return falha(new Error(classificarErroOsascript(String(stderr), err.message, !!(err as { killed?: boolean }).killed)))
      ok(String(stdout).trim())
    })
  })

function erroDe(e: unknown): ErroSafari {
  const m = e instanceof Error ? e.message : ''
  return (['timeout', 'permissao', 'safari_fechado'] as const).includes(m as never) ? (m as ErroSafari) : 'falha'
}

export function criarSafari(exec: Executor = executarOsascript): {
  estado: () => Promise<ResultadoSafari<{ rodando: boolean; janelas: JanelaSafari[] }>>
  ler: (ids: unknown) => Promise<ResultadoSafari<{ abas: AbaSafari[]; faltando: number[] }>>
  mostrar: (id: unknown) => Promise<ResultadoSafari<null>>
  fechar: (pedidos: unknown) => Promise<ResultadoSafari<{ fechadas: PedidoFechar[]; mantidas: Array<{ pedido: PedidoFechar; motivo: MotivoMantida }> }>>
} {
  const ler = async (ids: number[]): Promise<{ rodando: boolean; abas: AbaSafari[]; faltando: number[] }> => JSON.parse(await exec(JXA_LER, [JSON.stringify(ids)]))
  return {
    async estado() {
      try {
        return { ok: true, dados: JSON.parse(await exec(JXA_ESTADO, [])) }
      } catch (e) {
        return { ok: false, erro: erroDe(e) }
      }
    },
    async ler(v) {
      const ids = validarIdsJanelas(v)
      if (!ids) return { ok: false, erro: 'janela_inexistente' }
      try {
        const r = await ler(ids)
        if (!r.rodando) return { ok: false, erro: 'safari_fechado' }
        return { ok: true, dados: { abas: r.abas, faltando: r.faltando } }
      } catch (e) {
        return { ok: false, erro: erroDe(e) }
      }
    },
    async mostrar(v) {
      const ids = validarIdsJanelas([v])
      if (!ids) return { ok: false, erro: 'janela_inexistente' }
      try {
        const r = JSON.parse(await exec(JXA_MOSTRAR, [JSON.stringify(ids[0])]))
        return r.ok ? { ok: true, dados: null } : { ok: false, erro: 'safari_fechado' }
      } catch (e) {
        return { ok: false, erro: erroDe(e) }
      }
    },
    async fechar(v) {
      const pedidos = validarPedidos(v)
      if (!pedidos) return { ok: false, erro: 'falha' }
      try {
        // estado ATUAL das janelas envolvidas, lido agora (não o da captura)
        const atual = await ler([...new Set(pedidos.map((p) => p.janelaId))])
        const estado = new Map<number, AbaSafari[]>()
        for (const a of atual.abas) estado.set(a.janelaId, [...(estado.get(a.janelaId) ?? []), a])
        const plano = planejarFechamento(estado, pedidos)
        const fechadas: PedidoFechar[] = []
        const mantidas = [...plano.manter]
        if (plano.fechar.length) {
          const r = JSON.parse(await exec(JXA_FECHAR, [JSON.stringify(plano.fechar)])) as Array<{ i: number; fechada: boolean; motivo?: MotivoMantida }>
          for (const x of r) {
            const f = plano.fechar[x.i]
            const pedido = { janelaId: f.janelaId, url: f.url, titulo: f.titulo }
            if (x.fechada) fechadas.push(pedido)
            else mantidas.push({ pedido, motivo: x.motivo ?? 'falha' })
          }
        }
        return { ok: true, dados: { fechadas, mantidas } }
      } catch (e) {
        return { ok: false, erro: erroDe(e) }
      }
    }
  }
}

/** Registra os canais IPC (só macOS). `origemUi` = origem da interface do rickOS (a única aceita). */
export function registrarSafari(origemUi: () => string): void {
  if (process.platform !== 'darwin') return
  const safari = criarSafari()
  const daInterface = (e: IpcMainInvokeEvent): boolean => {
    try {
      return new URL(e.senderFrame?.url ?? '').origin === new URL(origemUi()).origin
    } catch {
      return false
    }
  }
  const recusa = { ok: false as const, erro: 'indisponivel' as const }
  ipcMain.handle('desktop:safari:estado', (e) => (daInterface(e) ? safari.estado() : recusa))
  ipcMain.handle('desktop:safari:ler', (e, ids: unknown) => (daInterface(e) ? safari.ler(ids) : recusa))
  ipcMain.handle('desktop:safari:mostrar', (e, id: unknown) => (daInterface(e) ? safari.mostrar(id) : recusa))
  ipcMain.handle('desktop:safari:fechar', (e, pedidos: unknown) => (daInterface(e) ? safari.fechar(pedidos) : recusa))
}
