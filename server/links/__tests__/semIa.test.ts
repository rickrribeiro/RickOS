// CA-IA-0 / CA-IA-10 — nenhuma operação da L1 chama IA nem faz requisição de rede.
// Exercita TODOS os canais `links:*` registrados, com o gateway de IA e o fetch global espionados.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import * as camadaSql from '../../database/sql'

process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-links-semia-'))

let chamadasIa = 0
let chamadasRede = 0
const fetchOriginal = globalThis.fetch
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const canais = new Map<string, (event: unknown, ...args: any[]) => unknown>()
const chamar = (canal: string, ...args: unknown[]): Promise<unknown> => {
  const fn = canais.get(canal)
  if (!fn) throw new Error(`canal não registrado: ${canal}`)
  return Promise.resolve(fn({}, ...args))
}

before(async () => {
  const motores = await import('../../ia/motores')
  motores.definirMotorDeTeste(() => ({
    id: 'codex',
    async executar() {
      chamadasIa++
      return '{}'
    }
  }))
  globalThis.fetch = (async () => {
    chamadasRede++
    throw new Error('rede proibida neste teste')
  }) as typeof fetch
  const { registerLinksRpc } = await import('../rpc')
  registerLinksRpc((canal, fn) => canais.set(canal, fn))
})

after(() => {
  globalThis.fetch = fetchOriginal
})

describe('zero IA e zero rede em todas as operações da L1', () => {
  it('todos os canais registrados', async () => {
    const db = (await import('../../database/db'))
    ;(await camadaSql.conexao()).run("INSERT INTO projects (name) VALUES ('Projeto sintético')")
    const projeto = Number(Object.values((await camadaSql.conexao()).one('SELECT max(id) FROM projects') ?? {})[0])
    const usados = new Set<string>()
    const c = async <T>(canal: string, ...args: unknown[]): Promise<T> => {
      usados.add(canal)
      return (await chamar(canal, ...args)) as T
    }

    // cadastro, edição, abertura, marcação, arquivamento
    const l = await c<{ id: number }>('links:add', { url: 'example.com/a', tags: ['IA', 'Vídeo'], note: 'n', projectIds: [projeto] })
    await c('links:edit', l.id, { title: 'T', purpose: 'later', tags: ['Curso'] })
    await c('links:opened', [l.id])
    await c('links:mark', l.id, true)
    await c('links:archive', l.id, true)
    await c('links:archive', l.id, false)
    await c('links:get', l.id)
    await c('links:getMany', [l.id])
    // legados
    const leg = await c<{ id: number }>('links:create', 'Legado', 'https://example.com/legado', '["x"]')
    await c('links:update', leg.id, 'Legado 2', 'https://example.com/legado2', '["y"]')
    await c('links:setChecked', leg.id, 1)
    await c('links:markOpened', leg.id)
    await c('links:getAll')
    // busca, filtros, contagens (carregar a tela)
    await c('links:list', { termo: 'legado', tagsModo: 'todas' }, 'recentes', 50, 0)
    await c('links:ids', { marcados: true }, 'titulo')
    await c('links:counts')
    // tags
    const t1 = await c<{ id: number }>('links:tagCreate', 'Ferramenta')
    const t2 = await c<{ id: number }>('links:tagCreate', 'Ferramentas')
    await c('links:tagUpdate', t1.id, { color: '#ff0000' })
    await c('links:tags')
    await c('links:tagSuggest', { prefixo: 'fe' })
    await c('links:tagRedundancies')
    const pm = await c<{ token: string }>('links:tagMergePreview', [t2.id], t1.id)
    await c('links:tagMerge', [t2.id], t1.id, pm.token)
    await c('links:tagDelete', t1.id)
    // categorias
    const cat = await c<{ id: number }>('links:categoryCreate', { name: 'Trabalho' })
    await c('links:categoryCreateMany', [{ name: 'Estudos' }])
    await c('links:categoryUpdate', cat.id, { color: '#00ff00' })
    await c('links:categories')
    await c('links:categoryReorder', [cat.id])
    await c('links:edit', l.id, { categoryId: cat.id })
    const pc = await c<{ token: string }>('links:categoryPreview', cat.id, null)
    await c('links:categoryDelete', cat.id, { destinoId: null, token: pc.token })
    // lote
    for (const op of [
      { tipo: 'finalidade', valor: 'library' },
      { tipo: 'tags_adicionar', nomes: ['Lote'] },
      { tipo: 'projetos_adicionar', projectIds: [projeto] },
      { tipo: 'arquivar' },
      { tipo: 'restaurar' },
      { tipo: 'excluir' }
    ]) {
      const p = await c<{ token: string }>('links:bulkPreview', [l.id, leg.id], op)
      await c('links:bulkApply', [l.id, leg.id], op, p.token)
    }
    // importação (L3): prévia, correção, confirmação, reenvio, descarte
    const pv = await c<{ id: string }>('links:importPreview', 'https://example.com/imp-1\nhttps://example.com/imp-2 | Dois\nnão é url')
    await c('links:importCorrigir', pv.id, 0, 'https://example.com/imp-3')
    await c('links:importAplicar', pv.id, { reqId: 'req-semia-0001', destino: 'inbox' })
    await c('links:importAplicar', pv.id, { reqId: 'req-semia-0001', destino: 'inbox' })
    const pv2 = await c<{ id: string }>('links:importPreviewItens', [{ url: 'https://example.com/aba', titulo: 'Aba', grupo: 'Janela 1' }])
    await c('links:importDescartar', pv2.id)
    await c('links:exportar', { escopo: 'tudo', modo: 'integral' })
    // L4 e filtros salvos (L2b)
    const H = '2026-06-10'
    const rec = await c<{ id: number }>('links:add', { url: 'https://example.com/rec', purpose: 'primary', recurrence: { tipo: 'diaria', inicio: H } })
    await c('links:opened', [rec.id], H)
    await c('links:paraHoje', H)
    await c('links:recorrenciaResolver', rec.id, 'pular', H)
    await c('links:recorrenciaAdiar', rec.id, '2026-06-12', H)
    await c('links:filaAdicionar', [rec.id])
    await c('links:filaReordenar', [rec.id])
    await c('links:fila')
    await c('links:filaRemover', [rec.id])
    await c('links:consumoConcluir', rec.id, 'manter')
    await c('links:radar', H, { inbox_antigo: 30 })
    await c('links:radarAdiar', rec.id, 'recorrencia', '2026-06-20', H)
    const fs1 = await c<{ id: number }>('links:filtroSalvoCriar', 'Sintético', { termo: 'x' }, true)
    await c('links:filtroSalvoAtualizar', fs1.id, { pinned: false })
    await c('links:filtrosSalvos')
    await c('links:filtrosSalvosReordenar', [fs1.id])
    await c('links:filtroSalvoExcluir', fs1.id)
    // L5: coleções e sessões
    const col = await c<{ id: number }>('links:colecaoCriar', { name: 'Col' }, [rec.id])
    await c('links:colecaoAtualizar', col.id, { favorite: true })
    await c('links:colecoes')
    await c('links:colecoesReordenar', [col.id])
    await c('links:colecaoAdicionar', col.id, [rec.id])
    await c('links:colecaoReordenarMembros', col.id, [rec.id])
    await c('links:colecaoMembros', col.id)
    await c('links:colecoesDoLink', rec.id)
    await c('links:colecaoRemover', col.id, [rec.id])
    await c('links:colecaoDosMarcados', { name: 'Marcados' })
    const ses = await c<{ id: number }>('links:sessaoCriar', { name: 'S', source: 'safari', itens: [{ url: 'https://example.com/s1', title: 'S1', windowIndex: 0 }] })
    await c('links:sessaoDeLinks', 'S2', null, [rec.id])
    const itensS = await c<Array<{ id: number }>>('links:sessaoItens', ses.id)
    await c('links:sessaoParaLinks', ses.id, [itensS[0].id], 'inbox')
    await c('links:sessaoParaColecao', ses.id, [itensS[0].id], col.id)
    await c('links:sessaoAtualizar', ses.id, { name: 'S renomeada', arquivada: true })
    await c('links:sessoes', true)
    await c('links:sessaoExcluir', ses.id)
    await c('links:colecaoExcluir', col.id)
    // L7 (sem IA) e L8
    await c('links:enriquecerEstimar', [rec.id])
    await c('links:relacionados', rec.id)
    await c('links:resumoRemover', rec.id)
    await c('links:estudos')
    await c('links:estudosDoLink', rec.id)
    await c('links:estudosDefinir', rec.id, [])
    await assert.rejects(c('links:estudoVincular', [rec.id], 999999))
    await c('links:estudoDesvincular', rec.id, 1)
    await c('links:tarefaCriar', rec.id, 'Tarefa sintética', null)
    await c('links:tarefasDoLink', rec.id)
    await c('links:consulta', { tipo: 'buscar', texto: 'rec' })
    // buscar título (L3) com link interno: recusado antes de qualquer rede
    const interno = await c<{ id: number }>('links:add', { url: 'http://10.0.0.1/painel' })
    const rt = await c<{ ok: boolean; motivo?: string }>('links:buscarTitulo', { id: interno.id })
    assert.deepEqual(rt, { ok: false, motivo: 'interno', id: interno.id, atualizadoEm: rt && (rt as { atualizadoEm?: string }).atualizadoEm })
    await c('links:buscarTitulos', [interno.id])
    const outro = await c<{ id: number }>('links:add', { url: 'https://example.com/b' })
    await c('links:remove', outro.id)
    await c('links:delete', (await c<{ id: number }>('links:add', { url: 'https://example.com/c' })).id)

    // os canais de IA explícita (LK-307) são testados à parte (ia.test.ts): só rodam por pedido do usuário
    // canais de IA explícita (LK-307, L7) têm teste próprio (ia.test.ts, enriquecimento.test.ts): só rodam por pedido do usuário
    const naoExercitados = [...canais.keys()].filter((k) => !usados.has(k) && !k.startsWith('links:ia') && k !== 'links:enriquecer' && k !== 'links:relacionarIa')
    assert.deepEqual(naoExercitados, [], 'todo canal registrado deve estar neste teste')
    assert.equal(chamadasIa, 0, 'nenhuma chamada ao gateway de IA')
    assert.equal(chamadasRede, 0, 'nenhuma requisição de rede')
  })

  it('a interface do módulo (src/modules/links) não referencia nenhuma entrada de IA', () => {
    const raiz = path.join(__dirname, '..', '..', '..', 'src', 'modules', 'links')
    const arquivos: string[] = []
    const varrer = (d: string): void => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name)
        if (e.isDirectory()) varrer(p)
        else if (/\.(ts|tsx)$/.test(e.name)) arquivos.push(p)
      }
    }
    varrer(raiz)
    assert.ok(arquivos.length >= 10, 'arquivos do módulo encontrados')
    for (const f of arquivos) {
      const src = fs.readFileSync(f, 'utf8')
      assert.ok(!/window\.api\.ai\b|\bai\.(start|executar)\(|runJson|runText|iaChamadas|executarChamada/.test(src), path.relative(raiz, f))
    }
  })

  it('fora de ia.ts e enriquecimento.ts, o código do módulo não referencia o gateway de IA', () => {
    const dir = path.join(__dirname, '..')
    // só ia.ts (LK-307) e enriquecimento.ts (L7) falam com a IA, sempre por pedido explícito
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.ts') && x !== 'ia.ts' && x !== 'enriquecimento.ts')) {
      const src = fs.readFileSync(path.join(dir, f), 'utf8')
      assert.ok(!/executarChamada|montarChamada|criarMotor|runClaude|gerarComBusca|\bfetch\(/.test(src), f)
    }
  })
})
