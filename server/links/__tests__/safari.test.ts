// LK-308 — plano de fechamento de abas (puro). Abas e URLs sintéticas.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { planejarFechamento, validarIdsJanelas, validarPedidos, type AbaSafari, type PedidoFechar } from '../../../shared/links/safari'

const aba = (janelaId: number, posicao: number, n: string, titulo = `T${n}`): AbaSafari => ({ janelaId, posicao, url: `https://example.com/${n}`, titulo })
const pedido = (janelaId: number, n: string, titulo = `T${n}`): PedidoFechar => ({ janelaId, url: `https://example.com/${n}`, titulo })
const estado = (...abas: AbaSafari[]): Map<number, AbaSafari[]> => {
  const m = new Map<number, AbaSafari[]>()
  for (const a of abas) m.set(a.janelaId, [...(m.get(a.janelaId) ?? []), a])
  return m
}

describe('plano de fechamento', () => {
  it('fecha só as pedidas, da maior posição para a menor', () => {
    const p = planejarFechamento(estado(aba(1, 0, 'a'), aba(1, 1, 'b'), aba(1, 2, 'c'), aba(1, 3, 'd')), [pedido(1, 'a'), pedido(1, 'c')])
    assert.deepEqual(p.fechar.map((f) => f.posicao), [2, 0])
    assert.deepEqual(p.manter, [])
  })
  it('aba movida/reordenada: identifica por URL+título, não pela posição', () => {
    // capturada na posição 0, agora está na 2
    const p = planejarFechamento(estado(aba(1, 0, 'x'), aba(1, 1, 'y'), aba(1, 2, 'a')), [pedido(1, 'a')])
    assert.deepEqual(p.fechar, [{ janelaId: 1, posicao: 2, url: 'https://example.com/a', titulo: 'Ta' }])
  })
  it('aba que mudou de URL ou título, ou que sumiu, fica aberta', () => {
    const p = planejarFechamento(estado(aba(1, 0, 'a', 'Outro título'), aba(1, 1, 'z')), [pedido(1, 'a'), pedido(1, 'b')])
    assert.deepEqual(p.fechar, [])
    assert.deepEqual(p.manter.map((m) => m.motivo), ['mudou_ou_fechada', 'mudou_ou_fechada'])
  })
  it('duplicadas: mais abas iguais do que pedidos → ambíguo, nenhuma fecha', () => {
    const p = planejarFechamento(estado(aba(1, 0, 'a'), aba(1, 1, 'a'), aba(1, 2, 'z')), [pedido(1, 'a')])
    assert.deepEqual(p.fechar, [])
    assert.deepEqual(p.manter.map((m) => m.motivo), ['duplicada_ambigua'])
  })
  it('duplicadas: todas pedidas (todas salvas) → fecha todas', () => {
    const p = planejarFechamento(estado(aba(1, 0, 'a'), aba(1, 1, 'a'), aba(1, 2, 'z')), [pedido(1, 'a'), pedido(1, 'a')])
    assert.deepEqual(p.fechar.map((f) => f.posicao), [1, 0])
  })
  it('janela fechada: tudo mantido (nada a fazer)', () => {
    const p = planejarFechamento(estado(aba(2, 0, 'a')), [pedido(1, 'a')])
    assert.deepEqual(p.manter.map((m) => m.motivo), ['janela_fechada'])
  })
  it('nunca esvazia a janela: a última aba fica aberta', () => {
    const p = planejarFechamento(estado(aba(1, 0, 'a'), aba(1, 1, 'b')), [pedido(1, 'a'), pedido(1, 'b')])
    assert.equal(p.fechar.length, 1)
    assert.deepEqual(p.manter.map((m) => m.motivo), ['ultima_aba_da_janela'])
  })
  it('janelas independentes', () => {
    const p = planejarFechamento(estado(aba(1, 0, 'a'), aba(1, 1, 'b'), aba(2, 0, 'a'), aba(2, 1, 'c')), [pedido(1, 'a'), pedido(2, 'c')])
    assert.deepEqual(p.fechar.map((f) => [f.janelaId, f.posicao]), [[1, 0], [2, 1]])
  })
})

describe('validação de argumentos do renderer', () => {
  it('ids de janela', () => {
    assert.deepEqual(validarIdsJanelas([3, 3, 7]), [3, 7])
    for (const v of [[], 'x', [0], [-1], [1.5], ['1'], Array(51).fill(1), null]) assert.equal(validarIdsJanelas(v), null)
  })
  it('pedidos de fechamento', () => {
    assert.deepEqual(validarPedidos([{ janelaId: 1, url: 'https://example.com/a', titulo: '' }]), [{ janelaId: 1, url: 'https://example.com/a', titulo: '' }])
    for (const v of [[], [{ janelaId: 1, url: '', titulo: '' }], [{ janelaId: 'x', url: 'u', titulo: '' }], [{ janelaId: 1, url: 'u', titulo: 1 }], [{ janelaId: 1, url: 'u'.repeat(9000), titulo: '' }], 'x']) {
      assert.equal(validarPedidos(v), null)
    }
  })
})

describe('orquestração no processo principal (executor falso, sem Safari)', () => {
  it('erros do osascript viram motivos claros', async () => {
    const { classificarErroOsascript } = await import('../../../electron/main/safari')
    assert.equal(classificarErroOsascript('execution error: Not authorized to send Apple events to Safari. (-1743)', '', false), 'permissao')
    assert.equal(classificarErroOsascript("Safari got an error: Application isn't running. (-600)", '', false), 'safari_fechado')
    assert.equal(classificarErroOsascript('', 'Command failed', true), 'timeout')
    assert.equal(classificarErroOsascript('qualquer', 'outra', false), 'falha')
  })
  it('estado, Safari fechado e argumentos inválidos', async () => {
    const { criarSafari, JXA_ESTADO } = { ...(await import('../../../electron/main/safari')), ...(await import('../../../electron/main/safariJxa')) }
    const s = criarSafari(async (script) => (script === JXA_ESTADO ? JSON.stringify({ rodando: false, janelas: [] }) : JSON.stringify({ rodando: false, abas: [], faltando: [] })))
    assert.deepEqual(await s.estado(), { ok: true, dados: { rodando: false, janelas: [] } })
    assert.deepEqual(await s.ler([1]), { ok: false, erro: 'safari_fechado' })
    assert.deepEqual(await s.ler('tudo'), { ok: false, erro: 'janela_inexistente' })
    assert.deepEqual(await s.fechar([{ janelaId: 'x' }]), { ok: false, erro: 'falha' })
    const negado = criarSafari(async () => {
      throw new Error('permissao')
    })
    assert.deepEqual(await negado.estado(), { ok: false, erro: 'permissao' })
  })
  it('fechar: relê o estado atual, planeja e reporta cada aba (fechada, mudou, ambígua, falha)', async () => {
    const { criarSafari } = await import('../../../electron/main/safari')
    const { JXA_LER, JXA_FECHAR } = await import('../../../electron/main/safariJxa')
    let planoRecebido: unknown = null
    const s = criarSafari(async (script, args) => {
      if (script === JXA_LER) {
        return JSON.stringify({
          rodando: true,
          faltando: [],
          abas: [aba(1, 0, 'a'), aba(1, 1, 'b'), aba(1, 2, 'c'), aba(1, 3, 'd'), aba(1, 4, 'd'), aba(1, 5, 'z')]
        })
      }
      if (script === JXA_FECHAR) {
        planoRecebido = JSON.parse(args[0])
        // simula: a aba "c" mudou entre o plano e o fechamento
        return JSON.stringify((planoRecebido as Array<{ url: string }>).map((p, i) => ({ i, fechada: !p.url.endsWith('/c'), motivo: p.url.endsWith('/c') ? 'mudou_antes_de_fechar' : undefined })))
      }
      throw new Error('falha')
    })
    const r = await s.fechar([pedido(1, 'a'), pedido(1, 'c'), pedido(1, 'd'), pedido(1, 'sumiu')])
    assert.ok(r.ok)
    if (!r.ok) return
    assert.deepEqual(r.dados.fechadas.map((f) => f.url), ['https://example.com/a'])
    assert.deepEqual(r.dados.mantidas.map((m) => m.motivo).sort(), ['duplicada_ambigua', 'mudou_antes_de_fechar', 'mudou_ou_fechada'])
    assert.deepEqual((planoRecebido as Array<{ posicao: number }>).map((p) => p.posicao), [2, 0], 'maior posição primeiro')
  })
})

describe('restrição ao desktop', () => {
  it('osascript/JXA só existe no processo principal do Electron (nenhum RPC ou rota do servidor, nada no front)', async () => {
    const fs = await import('node:fs')
    const path = await import('node:path')
    const raiz = path.join(__dirname, '..', '..', '..')
    const achados: string[] = []
    const varrer = (d: string): void => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name)
        if (e.isDirectory()) varrer(p)
        else if (/\.(ts|tsx)$/.test(e.name) && /osascript|Application\(['"]Safari/.test(fs.readFileSync(p, 'utf8'))) achados.push(path.relative(raiz, p))
      }
    }
    for (const d of ['server', 'src', 'shared']) varrer(path.join(raiz, d))
    assert.deepEqual(achados.filter((f) => !f.includes('__tests__')), [])
  })
})
