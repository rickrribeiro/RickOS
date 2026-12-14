// Fase 6A.2 · hook "onde parei": transcript localizado pelo servidor e credencial restrita do hook. Testes NEGATIVOS: a operação não
// autorizada é recusada antes de qualquer efeito (nada gravado no banco, nada lido ou escrito fora, nenhuma IA).
// Tudo sintético: HOME, pasta de dados, repositórios git, transcripts e "segredos" criados no teste; motor de IA falso.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'

const POSIX = process.platform !== 'win32'
const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-caminhos-')))
const HOME = path.join(raiz, 'home')
const DADOS = path.join(raiz, 'dados')
process.env.HOME = HOME
process.env.RICKOS_DATA_DIR = DADOS
delete process.env.CLAUDE_CONFIG_DIR
const PROJETOS = path.join(HOME, 'Projects')
const ALFA = path.join(PROJETOS, 'alfa')
const FORA = path.join(raiz, 'fora')
const SEGREDO = 'SEGREDO-SINTETICO-6A2'
const SESSAO = '0f1e2d3c-4b5a-4697-8877-665544332211'
const SESSAO_OUTRA = '11111111-2222-4333-8444-555555555555'

function repositorio(dir: string): void {
  fs.mkdirSync(dir, { recursive: true })
  const git = (...a: string[]) =>
    execFileSync('git', a, { cwd: dir, env: { ...process.env, GIT_AUTHOR_NAME: 'Teste', GIT_AUTHOR_EMAIL: 'teste@example.com', GIT_COMMITTER_NAME: 'Teste', GIT_COMMITTER_EMAIL: 'teste@example.com', GIT_CONFIG_NOSYSTEM: '1' }, stdio: 'ignore' })
  git('init', '-q', '-b', 'main')
  fs.writeFileSync(path.join(dir, 'ROADMAP_RICKOS.md'), '# Roadmap\n\n- [ ] #1 item sintético\n')
  git('add', '.')
  git('commit', '-q', '-m', 'commit sintético')
}

const transcript = (cwd: string, pedido: string): string =>
  [
    { type: 'user', timestamp: '2026-12-01T10:00:00.000Z', cwd, gitBranch: 'main', message: { role: 'user', content: pedido } },
    { type: 'assistant', timestamp: '2026-12-01T10:01:00.000Z', cwd, message: { role: 'assistant', content: [{ type: 'text', text: 'Resposta sintética.' }] } }
  ]
    .map((l) => JSON.stringify(l))
    .join('\n') + '\n'

fs.mkdirSync(path.join(HOME, '.ssh'), { recursive: true })
fs.writeFileSync(path.join(HOME, '.ssh', 'id_sintetico'), SEGREDO)
fs.mkdirSync(FORA, { recursive: true })
fs.writeFileSync(path.join(FORA, 'segredo.txt'), SEGREDO)
repositorio(ALFA)
repositorio(path.join(raiz, 'outro-repo'))
const TRANSCRIPTS = path.join(HOME, '.claude', 'projects', '-sintetico-alfa')
fs.mkdirSync(TRANSCRIPTS, { recursive: true })
fs.writeFileSync(path.join(TRANSCRIPTS, `${SESSAO}.jsonl`), transcript(ALFA, 'Implementar a tela sintética'))


/* eslint-disable @typescript-eslint/consistent-type-imports */
let repo: typeof import('../repo')
let hook: typeof import('../../services/claudeHook')
let seg: typeof import('../../seguranca')
const prompts: string[] = []
let alfaId = 0

before(async () => {
  const { definirMotorDeTeste } = await import('../../ia/motores')
  definirMotorDeTeste((motor) => ({
    id: motor,
    async executar(req) {
      prompts.push(req.prompt)
      return JSON.stringify({ whereLeftOff: 'Parou na tela sintética.', nextStep: null })
    }
  }))
  repo = await import('../repo')
  hook = await import('../../services/claudeHook')
  seg = await import('../../seguranca')
  alfaId = (await repo.createProject('Alfa', null, null, '#123456', null, ALFA)).id
})
after(async () => {
  const { definirMotorDeTeste } = await import('../../ia/motores')
  definirMotorDeTeste(null)
})


describe('hook · evento de sessão e transcript', () => {
  it('sessão inválida, transcript de outro arquivo e pasta fora de projeto: recusados sem ler nada', async () => {
    assert.equal((await hook.handleClaudeSession({ cwd: ALFA, sessionId: '../../.ssh/id_sintetico' })).reason, 'sessão inválida')
    assert.equal((await hook.handleClaudeSession({ cwd: ALFA })).reason, 'sessão inválida')
    assert.equal((await hook.handleClaudeSession({ cwd: ALFA, sessionId: SESSAO, transcriptPath: path.join(HOME, '.ssh', 'id_sintetico') })).reason, 'transcript não confere')
    assert.equal((await hook.handleClaudeSession({ cwd: ALFA, sessionId: SESSAO_OUTRA, transcriptPath: path.join(FORA, 'segredo.txt') })).reason, 'transcript não encontrado')
    assert.equal((await hook.handleClaudeSession({ cwd: FORA, sessionId: SESSAO })).reason, 'pasta não pertence a nenhum projeto')
    assert.equal((await hook.handleClaudeSession({ cwd: `${ALFA}-irmao`, sessionId: SESSAO })).reason, 'pasta não pertence a nenhum projeto')
    assert.equal(prompts.length, 0)
  })

  it('transcript que é symlink para fora da raiz: não é lido (nada vai para a IA)', { skip: !POSIX }, async () => {
    fs.symlinkSync(path.join(FORA, 'segredo.txt'), path.join(TRANSCRIPTS, `${SESSAO_OUTRA}.jsonl`))
    const r = await hook.handleClaudeSession({ cwd: ALFA, sessionId: SESSAO_OUTRA })
    assert.equal(r.accepted, true, 'o arquivo existe; a recusa é na leitura, em segundo plano')
    await esperarStatus(/erro: .*link simbólico/)
    assert.ok(!prompts.some((p) => p.includes(SEGREDO)))
    fs.unlinkSync(path.join(TRANSCRIPTS, `${SESSAO_OUTRA}.jsonl`))
  })

  it('caminho legítimo: servidor localiza o transcript pelo id; cliente pode mandar o mesmo caminho', async () => {
    const r = await hook.handleClaudeSession({ cwd: ALFA, sessionId: SESSAO, transcriptPath: path.join(TRANSCRIPTS, '.', `${SESSAO}.jsonl`) })
    assert.deepEqual(r, { accepted: true, project: 'Alfa' })
    await esperarStatus(/^ok$/)
    assert.equal((await repo.getProject(alfaId))!.whereLeftOff, 'Parou na tela sintética.')
    assert.equal(prompts.length, 1)
    assert.ok(prompts[0].includes('Implementar a tela sintética'))
  })

  it('transcript de sessão de outro projeto não vira "onde parei" deste', async () => {
    const id = '99999999-8888-4777-8666-555555555555'
    fs.writeFileSync(path.join(TRANSCRIPTS, `${id}.jsonl`), transcript(path.join(raiz, 'outro-repo'), 'pedido de outro projeto'))
    await hook.handleClaudeSession({ cwd: ALFA, sessionId: id })
    await esperarStatus(/outro projeto/)
    assert.equal(prompts.length, 1, 'nenhuma IA nova')
  })
})

describe('hook · credencial restrita', () => {
  it('instalar emite token próprio (≠ chave de acesso, 0600); desinstalar o revoga; o boot limpa chave geral que sobrou', async () => {
    const arq = seg.arquivoTokenDoHook()
    await hook.installClaudeHook()
    const t1 = fs.readFileSync(arq, 'utf8').trim()
    assert.ok(t1.length >= 32)
    assert.notEqual(t1, seg.chaveDeAcesso())
    assert.equal(fs.statSync(arq).mode & 0o777, 0o600)
    assert.equal(seg.tokenDoHook(), t1)
    const script = fs.readFileSync(path.join(DADOS, 'hooks', 'rickos-claude-hook.mjs'), 'utf8')
    assert.ok(!script.includes(t1) && !script.includes(seg.chaveDeAcesso()), 'o script não carrega segredo')
    await hook.installClaudeHook()
    assert.notEqual(fs.readFileSync(arq, 'utf8').trim(), t1, 'reinstalar rotaciona')
    await hook.uninstallClaudeHook()
    assert.equal(fs.existsSync(arq), false, 'desinstalar remove o token')
    assert.equal(seg.tokenDoHook(), null)
    // formato antigo: hook.key com a chave GERAL e hook desinstalado (sobra das versões anteriores)
    fs.writeFileSync(arq, seg.chaveDeAcesso() + '\n', { mode: 0o600 })
    assert.equal(seg.tokenDoHook(), null, 'a chave geral nunca vale como token do hook')
    hook.atualizarHookSeInstalado()
    assert.equal(fs.existsSync(arq), false, 'sobra removida no boot')
    // hook instalado com hook.key antigo: o boot troca por um token restrito
    await hook.installClaudeHook()
    fs.writeFileSync(arq, seg.chaveDeAcesso() + '\n', { mode: 0o600 })
    hook.atualizarHookSeInstalado()
    const novo = seg.tokenDoHook()
    assert.ok(novo && novo !== seg.chaveDeAcesso())
    await hook.uninstallClaudeHook()
  })
})

async function esperarStatus(re: RegExp): Promise<void> {
  const { getSetting } = await import('../../configuracoes')
  for (let i = 0; i < 200; i++) {
    const s = await getSetting('projects_hook_last')
    const status = s ? (JSON.parse(s) as { status: string }).status : ''
    if (re.test(status)) return
    await new Promise((r) => setTimeout(r, 20))
  }
  const s = await getSetting('projects_hook_last')
  assert.fail(`status do hook não chegou em ${re}: ${s}`)
}
