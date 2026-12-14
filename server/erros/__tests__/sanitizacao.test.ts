import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { fingerprint, moldeDaMensagem, redigirMensagem, reduzirErro, reduzirPilha, registroValido } from '../../../shared/erros/registro'

/**
 * Erros em runtime (Fase 7.1): sanitização e fingerprint, só com segredos e dados FICTÍCIOS. A linha gravada nunca
 * pode conter nenhum dos valores sensíveis abaixo, nem quando estão aninhados em propriedades do erro ou na causa.
 */
// Montados em tempo de execução: o código-fonte não carrega nada com forma de segredo ou de caminho pessoal
// (o check:privacy recusaria, com razão, um literal assim no repositório público).
const CHAVE = ['sk', 'teste', '0123456789abcdefghijklmnop'].join('-')
const SENHA = ['hunter2', 'ficticia'].join('-')
const PAT = ['ghp', 'ficticio0123456789ABCDEFGHIJ'].join('_')
const HOME = ['', 'Users', 'fulano-ficticio'].join('/')
const JWT = ['eyJhbGciOiJIUzI1NiJ9', 'ficticio', 'assinatura'].join('.')
const PASS = ['pass', 'word'].join('')
const APIKEY = ['api', 'key'].join('_')
const SEGREDOS = [
  CHAVE,
  SENHA,
  PAT,
  'fulano.ficticio@example.com',
  `${HOME}/Projetos/cliente-secreto`,
  'cliente-secreto',
  'tarefa: comprar presente surpresa',
  'R$ 12.345,67',
  '4111 1111 1111 1111',
  'https://privado.example.invalid/doc?token=abc',
  'SELECT * FROM finance_transactions WHERE description = \'aluguel do apê\'',
  'aluguel do apê',
  `Bearer ${JWT}`
]

function erroCheioDeSegredos(): Error {
  const causa = new Error(`falha ao ler ${HOME}/Projetos/cliente-secreto/notas.md com ${PASS}=${SENHA}`)
  const e = new TypeError(
    `Request failed: Authorization: Bearer ${JWT} ${APIKEY}=${CHAVE} para fulano.ficticio@example.com em https://privado.example.invalid/doc?token=abc "tarefa: comprar presente surpresa" valor R$ 12.345,67 cartão 4111 1111 1111 1111 token ${PAT}`,
    { cause: causa }
  )
  Object.assign(e, {
    config: { headers: { Authorization: `Bearer ${JWT}` } },
    response: { data: { token: CHAVE, aninhado: { mais: { senha: SENHA } } } },
    sql: "SELECT * FROM finance_transactions WHERE description = 'aluguel do apê'",
    payload: { titulo: 'tarefa: comprar presente surpresa' }
  })
  e.stack = `TypeError: ${e.message}\n    at sincronizar (${HOME}/Projetos/cliente-secreto/server/chats/sync.ts:120:7)\n    at async Promise.all (index 0)\n    at fetch (file://${HOME}/x/node_modules/undici/lib/fetch.js:10:2)\n    at ${HOME}/.nvm/lib/node.js:5:1\n    at handler (http://192.168.0.10:4318/assets/index-a1B2c3D4.js?v=token-ficticio:1:23456)`
  return e
}

describe('erros · sanitização', () => {
  it('nenhum segredo fictício aparece no erro reduzido, nem aninhado em propriedades ou na causa', () => {
    const linha = JSON.stringify(reduzirErro(erroCheioDeSegredos()))
    for (const s of SEGREDOS) assert.ok(!linha.includes(s), `vazou: ${s}`)
    assert.ok(!linha.includes('fulano-ficticio'))
    assert.ok(!linha.includes('192.168.0.10'))
    assert.ok(!linha.includes('config') && !linha.includes('response') && !linha.includes('payload'))
  })

  it('pilha vira referência de código; o resto é <externo>', () => {
    const p = reduzirPilha(erroCheioDeSegredos().stack)
    assert.equal(p[0], 'sincronizar @ server/chats/sync.ts:120:7')
    assert.ok(p.includes('fetch @ node_modules/undici/lib/fetch.js:10:2'))
    assert.ok(p.includes('<anônima> @ <externo>'))
    assert.ok(p.includes('handler @ assets/index-a1B2c3D4.js:1:23456'))
    // Safari/Firefox
    assert.deepEqual(reduzirPilha('carregar@http://127.0.0.1:5317/src/modules/todo/store.ts:10:5\n@[native code]'), ['carregar @ src/modules/todo/store.ts:10:5', '<anônima> @ <externo>'])
  })

  it('objeto lançado (payload) nunca é serializado; getter que lança não derruba', () => {
    const r = reduzirErro({ token: CHAVE, dados: { senha: SENHA } })
    assert.deepEqual(r, { classe: 'Objeto', codigo: null, mensagem: '', pilha: [], causa: null })
    const armadilha = new Error('x')
    Object.defineProperty(armadilha, 'message', {
      get() {
        throw new Error('getter')
      }
    })
    assert.equal(reduzirErro(armadilha).classe, 'desconhecida')
  })

  it('mensagens técnicas úteis continuam legíveis', () => {
    assert.equal(redigirMensagem("Cannot read properties of undefined (reading 'title')"), "Cannot read properties of undefined (reading 'title')")
    assert.equal(redigirMensagem('SQLITE_CONSTRAINT: UNIQUE constraint failed: todos.id'), 'SQLITE_CONSTRAINT: UNIQUE constraint failed: todos.id')
    assert.equal(redigirMensagem(`Unexpected token 'o', "nota com conteúdo pessoal" is not valid JSON`), `Unexpected token 'o', "<texto>" is not valid JSON`)
    assert.equal(redigirMensagem('HTTP 404 em <rota>'), 'HTTP 404 em <rota>')
  })

  it('código só no formato estável; controles e caracteres invisíveis somem; tamanho limitado', () => {
    const e = Object.assign(new Error('a\u0000b‮c\nd'), { code: 'SQLITE_BUSY' })
    const r = reduzirErro(e)
    assert.equal(r.codigo, 'SQLITE_BUSY')
    assert.equal(r.mensagem, 'a b c d')
    assert.equal(reduzirErro(Object.assign(new Error('x'), { code: 'senha secreta' })).codigo, null)
    assert.ok(redigirMensagem('x'.repeat(10_000)).length <= 300)
  })
})

describe('erros · fingerprint', () => {
  const base = { origem: 'backend' as const, modulo: 'tarefas', operacao: 'todos:list', classe: 'TypeError', codigo: null }
  const pilha = ['listar @ server/tarefas/repo.ts:10:3', 'handler @ server/tarefas/rpc.ts:20:1']

  it('ignora valores dinâmicos e linha/coluna; separa lugares diferentes do código com a mesma mensagem', () => {
    const a = fingerprint({ ...base, mensagem: "Cannot read properties of undefined (reading 'id') 123", pilha })
    const b = fingerprint({ ...base, mensagem: "Cannot read properties of undefined (reading 'id') 456", pilha: ['listar @ server/tarefas/repo.ts:14:9', 'handler @ server/tarefas/rpc.ts:22:1'] })
    assert.equal(a, b)
    const c = fingerprint({ ...base, mensagem: "Cannot read properties of undefined (reading 'id') 123", pilha: ['outra @ server/tarefas/outro.ts:1:1'] })
    assert.notEqual(a, c)
    assert.notEqual(a, fingerprint({ ...base, operacao: 'todos:create', mensagem: "Cannot read properties of undefined (reading 'id') 123", pilha }))
  })

  it('no front minificado, o hash do build e o nome mangled não mudam o fingerprint', () => {
    const f = { ...base, origem: 'frontend' as const, modulo: 'todo', operacao: 'segundo-plano', mensagem: 'x is not a function' }
    assert.equal(fingerprint({ ...f, pilha: ['a @ assets/index-a1B2c3D4.js:1:100'] }), fingerprint({ ...f, pilha: ['qz @ assets/index-Zz9Yy8Xx.js:1:200'] }))
  })

  it('molde da mensagem não tem números nem textos', () => {
    assert.equal(moldeDaMensagem("falhou 3 vezes em 'x' <n>"), 'falhou <v> vezes em <v>')
  })

  it('linha lida do disco é conferida antes de usar', () => {
    assert.equal(registroValido({ v: 1 }), false)
    assert.equal(registroValido('{"v":1}'), false)
  })
})
