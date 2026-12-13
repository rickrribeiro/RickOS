import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, it } from 'node:test'
import { isolateDb, resetMemory } from './helpers'
import { aplicarBriefing } from '../../../shared/briefingEstudo'
import * as camadaSql from '../../database/sql'

/**
 * Briefing do estudo guiado a partir da Memória Pessoal (`estudos.briefing`): busca determinística,
 * "Ampliar com IA" (motor falso; a suíte nunca chama LLM pago), classes, conflitos, política e
 * preservação do que o usuário digitou.
 */
isolateDb('memory-study-briefing')

/* eslint-disable @typescript-eslint/consistent-type-imports */
let repo: typeof import('../repo')
let ai: typeof import('../ai')
let br: typeof import('../studyBriefing')
let dbm: typeof import('../../database/db')
const OWNER = 'me'

let prompts: string[] = []
let responder: () => string = () => '{"sugestoes":[]}'
const ids: Record<string, number> = {}

before(async () => {
  repo = await import('../repo')
  ai = await import('../ai')
  br = await import('../studyBriefing')
  dbm = await import('../../database/db')
  ai.setMemoryAi({
    id: 'mock',
    async complete(system, prompt) {
      prompts.push(`${system}\n${prompt}`)
      return responder()
    }
  })
})
after(() => ai.setMemoryAi(null))

const catId = async (slug: string): Promise<number> => (await repo.listCategories(OWNER)).find((c) => c.slug === slug)!.id
const mem = async (k: string, slug: string, content: string, type?: import('../../../shared/memory').MemoryType, title?: string): Promise<void> => {
  ids[k] = (await repo.createMemory(OWNER, { content, title, categoryId: await catId(slug), type })).id
}

beforeEach(async () => {
  await resetMemory()
  await repo.ensureSeeded(OWNER)
  prompts = []
  responder = () => '{"sugestoes":[]}'
  await mem('dev', 'profissional', 'Engenheiro de software há 10 anos, com arquitetura de backends em Go e Node.', 'EXPERIENCE', 'Engenharia de software')
  await mem('k8s', 'profissional', 'Opero clusters Kubernetes na AWS em produção.', 'EXPERIENCE', 'Kubernetes e AWS')
  await mem('ansible', 'profissional', 'Automatizei provisionamento com Ansible e pipelines de CI/CD.', 'EXPERIENCE', 'Ansible e CI/CD')
  await mem('tf', 'educacao', 'Já usei Terraform para criar buckets S3 num projeto pessoal.', 'FACT', 'Terraform num projeto pessoal')
  await mem('jogo', 'profissional', 'Desenvolvi o servidor multiplayer de um jogo em tempo real com WebSockets.', 'EXPERIENCE', 'Servidor de jogo multiplayer')
  await mem('idiomas', 'educacao', 'Estudo mandarim há seis meses.', 'LEARNING', 'Mandarim')
  await mem('ident', 'identidade', 'Falo português nativo e inglês fluente; moro em Pasárgada.', 'FACT', 'Identidade e idiomas')
  await mem('estilo', 'preferencias', 'Aprendo melhor com exemplos práticos e textos do que com vídeos.', 'PREFERENCE', 'Como aprendo')
  await mem('saude', 'saude', 'Tenho a condição fictícia Z-42 e estudo melhor de manhã; também uso Terraform no trabalho.', 'FACT', 'Saúde e foco')
})

const pedido = (nome: string, objetivo = '', tipo: 'engenharia' | 'idioma' = 'engenharia', idiomaAlvo: string | null = null) => ({ nome, tipoEstudo: tipo, idiomaAlvo, pedido: `Quero aprender ${nome}`, objetivo })

describe('briefing do estudo guiado × Memória Pessoal', () => {
  it('Terraform (busca sem IA): traz o uso anterior de Terraform como conhecimento específico; nada sensível', async () => {
    const r = await br.buscarBriefing(pedido('Terraform', 'Revisar planos com segurança'))
    assert.equal(r.permitido, true)
    const porId = new Map(r.sugestoes.map((s) => [s.origem[0].id, s]))
    assert.equal(porId.get(ids.tf)?.campo, 'conhecimentoEspecifico')
    assert.equal(porId.get(ids.tf)?.classe, 'declarado')
    assert.ok(!porId.has(ids.saude), 'categoria PRIVATE fora da política')
    assert.ok(!porId.has(ids.idiomas))
    assert.equal(prompts.length, 0, 'busca determinística não chama IA')
  })

  it('Terraform (Ampliar com IA): manda só candidatas da política; ids inventados ou de fora são descartados; experiência ≠ domínio', async () => {
    responder = () =>
      JSON.stringify({
        sugestoes: [
          { campo: 'experiencias', texto: 'Opero Kubernetes na AWS em produção', classe: 'experiencia', memorias: [ids.k8s] },
          { campo: 'conhecimentosAdjacentes', texto: 'Ansible e CI/CD', classe: 'declarado', memorias: [ids.ansible] },
          { campo: 'conhecimentosAdjacentes', texto: 'Ansible e pipelines (repetida)', classe: 'declarado', memorias: [ids.ansible] },
          { campo: 'conhecimentoEspecifico', texto: 'Domino Terraform', classe: 'declarado', memorias: [9999] },
          { campo: 'conhecimentoEspecifico', texto: 'Uso Terraform no trabalho', classe: 'declarado', memorias: [ids.saude] },
          { campo: 'inventado', texto: 'x', classe: 'declarado', memorias: [ids.dev] }
        ]
      })
    const r = await br.ampliarBriefing(pedido('Terraform', 'Revisar planos'))
    assert.equal(prompts.length, 1)
    assert.ok(prompts[0].includes('Kubernetes na AWS'), 'candidata sem termo em comum entra (relevância 0)')
    assert.ok(!prompts[0].includes('Z-42'), 'memória PRIVATE nunca vai ao prompt')
    assert.ok(!prompts[0].includes('Pasárgada'), 'identidade fora da política')
    assert.deepEqual(r.sugestoes.map((s) => s.origem[0].id), [ids.k8s, ids.ansible])
    const exp = r.sugestoes[0]
    assert.equal(exp.classe, 'experiencia')
    const f = aplicarBriefing({ objetivo: '', jaSei: '', adjacentes: '', restricoes: '' }, [exp])
    assert.match(f.adjacentes, /não indica domínio/)
  })

  it('backend de jogos (busca): experiência de desenvolvimento e arquitetura vira "experiências"', async () => {
    const r = await br.buscarBriefing(pedido('Backend de jogos', 'Arquitetar servidores multiplayer'))
    const s = r.sugestoes.find((x) => x.origem[0].id === ids.jogo)
    assert.ok(s, 'servidor de jogo encontrado')
    assert.equal(s!.campo, 'experiencias')
    assert.equal(s!.classe, 'experiencia')
  })

  it('mandarim (busca): só o que é do idioma; nada de carreira técnica', async () => {
    const r = await br.buscarBriefing(pedido('Mandarim', 'Conversar no dia a dia', 'idioma', 'mandarim'))
    const origens = r.sugestoes.map((s) => s.origem[0].id)
    assert.ok(origens.includes(ids.idiomas))
    for (const k of ['dev', 'k8s', 'ansible', 'tf', 'jogo']) assert.ok(!origens.includes(ids[k]), `${k} não pertence a mandarim`)
  })

  it('mandarim (Ampliar): o prompt manda selecionar só o pertinente ao idioma', async () => {
    await br.ampliarBriefing(pedido('Mandarim', 'Conversar', 'idioma', 'mandarim'))
    assert.match(prompts[0], /Para um idioma, só o que importa para aprender esse idioma/)
    assert.match(prompts[0], /idioma-alvo: mandarim/)
  })

  it('assunto sem nada registrado: nenhuma sugestão, e a IA não pode inventar (sem ids → descartada)', async () => {
    const r = await br.buscarBriefing(pedido('Teoria musical', 'Ler partituras'))
    assert.deepEqual(r.sugestoes, [])
    responder = () => JSON.stringify({ sugestoes: [{ campo: 'experiencias', texto: 'Toca violão há anos', classe: 'experiencia', memorias: [] }] })
    const r2 = await br.ampliarBriefing(pedido('Teoria musical', 'Ler partituras'))
    assert.deepEqual(r2.sugestoes, [])
  })

  it('conflito (CONTRADICTS) e desatualização pedem confirmação e não vêm pré-selecionados; hipótese idem', async () => {
    await mem('nunca', 'educacao', 'Nunca usei Terraform de verdade.', 'FACT', 'Terraform: nunca usei')
    await repo.addRelation(OWNER, ids.nunca, ids.tf, 'CONTRADICTS')
    await mem('velho', 'educacao', 'Estou estudando Terraform 0.11 pelo curso da empresa.', 'LEARNING', 'Curso de Terraform')
    await mem('hip', 'aprendizados', 'Talvez eu já domine módulos de Terraform.', 'INFERENCE', 'Terraform (inferido)')
    await camadaSql.tx((db) => {
      db.run(`UPDATE memories SET stability = 'evolving', updatedAt = '2023-01-10T00:00:00.000Z' WHERE id = ${ids.velho}`)
      db.run(`UPDATE memories SET reliability = 'inferred', confirmedAt = '2026-11-01T00:00:00.000Z' WHERE id = ${ids.hip}`)
    })
    const r = await br.buscarBriefing(pedido('Terraform', 'Revisar planos'))
    const s = (k: string) => r.sugestoes.find((x) => x.origem[0].id === ids[k])!
    assert.match(s('tf').confirmar ?? '', /Conflita/)
    assert.match(s('nunca').confirmar ?? '', /Conflita/)
    assert.match(s('velho').confirmar ?? '', /2023-01/)
    assert.equal(s('hip').classe, 'hipotese')
    for (const k of ['tf', 'nunca', 'velho', 'hip']) assert.equal(s(k).selecionada, false, k)
  })

  it('formulário parcialmente preenchido: o que foi digitado fica igual; só acrescenta, sem duplicar', () => {
    const antes = { objetivo: 'Revisar planos com segurança', jaSei: 'Sei o básico de HCL', adjacentes: 'Git', restricoes: '' }
    const apr = [
      { campo: 'conhecimentoEspecifico' as const, texto: 'Já usei Terraform para criar buckets S3', classe: 'declarado' as const },
      { campo: 'conhecimentosAdjacentes' as const, texto: 'git', classe: 'declarado' as const },
      { campo: 'restricoes' as const, texto: 'Prefiro exemplos práticos', classe: 'declarado' as const },
      { campo: 'objetivosRelacionados' as const, texto: 'Migrar a infra do time', classe: 'declarado' as const }
    ]
    const f = aplicarBriefing(antes, apr)
    assert.ok(f.jaSei.startsWith('Sei o básico de HCL\n'))
    assert.equal(f.adjacentes, 'Git', 'linha já existente não duplica')
    assert.equal(f.restricoes, 'Prefiro exemplos práticos')
    assert.ok(f.objetivo.startsWith('Revisar planos com segurança\n'))
    assert.deepEqual(aplicarBriefing(f, apr), f, 'aplicar de novo não muda nada')
  })
})
