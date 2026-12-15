#!/usr/bin/env node
// rickOS · captura de payloads REAIS de hooks para validar os adaptadores da Central de Decisões (Fase 6B, item C).
// Você roda à mão; nada aqui chama modelo pago sozinho.
//
//   node scripts/decisoes/capturar-payloads.mjs preparar [--motor claude|codex|ambos]
//       cria um repositório TEMPORÁRIO sintético com hooks de PROJETO (nunca globais) que gravam cada payload já
//       sanitizado em <tmp>/.captura/payloads.jsonl. Imprime o roteiro: abrir o agente lá, mandar os prompts
//       sintéticos, interromper uma vez, sair.
//   node scripts/decisoes/capturar-payloads.mjs resumo <pasta>
//       gera <pasta>/.captura/resumo-sanitizado.json (eventos, chaves, formas dos valores): é o que pode ser
//       compartilhado para virar fixture validado.
//   node scripts/decisoes/capturar-payloads.mjs limpar <pasta>
//
// Sanitização na ORIGEM: o gravador nunca escreve o payload bruto. Chaves são mantidas; valores viram forma
// (<texto:N>, <caminho>, <id>, <numero>, <objeto:{chaves}>), exceto enumerações curtas conhecidas (nome do evento,
// source, reason, notification_type, agent_type, permission_mode, booleanos).
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const EVENTOS = {
  claude: ['SessionStart', 'SessionEnd', 'UserPromptSubmit', 'Stop', 'StopFailure', 'Interrupt', 'SubagentStart', 'SubagentStop', 'Notification', 'PreToolUse', 'PostToolUse'],
  codex: ['SessionStart', 'SessionEnd', 'UserPromptSubmit', 'Stop', 'PermissionRequest', 'SubagentStart', 'SubagentStop', 'PreToolUse', 'PostToolUse']
}

const GRAVADOR = `#!/usr/bin/env node
// gravador de captura: sanitiza ANTES de escrever; sai sempre com 0 e não escreve no stdout
import { appendFileSync } from 'node:fs'
const ENUM = new Set(['hook_event_name', 'source', 'reason', 'notification_type', 'agent_type', 'permission_mode', 'type', 'subtype', 'matcher'])
const ID = /^(session_id|agent_id|turn_id|tool_use_id|.*_id)$/
const forma = (k, v, prof) => {
  if (v === null) return null
  if (typeof v === 'boolean') return v
  if (typeof v === 'number') return '<numero>'
  if (typeof v === 'string') {
    if (ENUM.has(k) && /^[A-Za-z_.-]{1,40}$/.test(v)) return v
    if (ID.test(k)) return '<id:' + v.length + '>'
    if (v.startsWith('/') || /^[A-Za-z]:\\\\/.test(v) || v.startsWith('~')) return '<caminho>'
    return '<texto:' + v.length + '>'
  }
  if (Array.isArray(v)) return prof > 1 ? '<lista:' + v.length + '>' : v.slice(0, 3).map((x) => forma('', x, prof + 1))
  if (typeof v === 'object') {
    if (prof > 1) return '<objeto:{' + Object.keys(v).sort().join(',') + '}>'
    return Object.fromEntries(Object.keys(v).sort().map((c) => [c, forma(c, v[c], prof + 1)]))
  }
  return '<' + typeof v + '>'
}
let bruto = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (d) => (bruto += d))
process.stdin.on('end', () => {
  try {
    const motor = process.argv[2]
    const p = JSON.parse(bruto || '{}')
    appendFileSync(new URL('./payloads.jsonl', import.meta.url), JSON.stringify({ motor, em: new Date().toISOString(), payload: forma('', p, 0) }) + '\\n')
  } catch {}
  process.exit(0)
})
`

const [, , comando, alvo] = process.argv
const arg = (n) => (process.argv.indexOf(n) > 0 ? process.argv[process.argv.indexOf(n) + 1] : undefined)

function preparar() {
  const motores = arg('--motor') === 'claude' ? ['claude'] : arg('--motor') === 'codex' ? ['codex'] : ['claude', 'codex']
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-captura-')))
  fs.mkdirSync(path.join(dir, '.captura'))
  const gravador = path.join(dir, '.captura', 'gravar.mjs')
  fs.writeFileSync(gravador, GRAVADOR, { mode: 0o755 })
  fs.writeFileSync(path.join(dir, 'README.md'), '# Projeto sintético de captura\n\nNada aqui é real.\n')
  fs.writeFileSync(path.join(dir, 'soma.js'), 'export const soma = (a, b) => a + b\n')
  fs.writeFileSync(path.join(dir, '.gitignore'), '.captura/\n.claude/settings.local.json\n')
  execFileSync('git', ['init', '-q'], { cwd: dir })
  execFileSync('git', ['-c', 'user.name=captura', '-c', 'user.email=captura@example.invalid', 'add', '.'], { cwd: dir })
  execFileSync('git', ['-c', 'user.name=captura', '-c', 'user.email=captura@example.invalid', 'commit', '-q', '-m', 'sintetico'], { cwd: dir })
  const cmd = (m) => `node ${JSON.stringify(gravador)} ${m}`
  if (motores.includes('claude')) {
    // nível de projeto, arquivo LOCAL (não versionado): nunca ~/.claude/settings.json
    const hooks = Object.fromEntries(EVENTOS.claude.map((e) => [e, [{ hooks: [{ type: 'command', command: cmd('claude'), timeout: 5 }] }]]))
    fs.mkdirSync(path.join(dir, '.claude'))
    fs.writeFileSync(path.join(dir, '.claude', 'settings.local.json'), JSON.stringify({ hooks }, null, 2) + '\n')
  }
  if (motores.includes('codex')) {
    // nível de projeto; o Codex pede revisão de confiança em /hooks: confirme você, o script não força nada
    const hooks = Object.fromEntries(EVENTOS.codex.map((e) => [e, [{ hooks: [{ type: 'command', command: cmd('codex'), timeout: 5 }] }]]))
    fs.mkdirSync(path.join(dir, '.codex'))
    fs.writeFileSync(path.join(dir, '.codex', 'hooks.json'), JSON.stringify({ hooks }, null, 2) + '\n')
  }
  console.log(`Repositório sintético: ${dir}

Roteiro (cada passo é uma chamada ao modelo feita POR VOCÊ; nada roda sozinho):
  1. cd ${JSON.stringify(dir)} && ${motores.join(' ou ')}
     (Codex: aprove os hooks do projeto em /hooks, se ele pedir; nada é forçado)
  2. Prompt: "Leia soma.js e diga o que faz." (sessão, turno, fim de turno)
  3. Prompt: "Crie um arquivo ola.txt com a palavra ola." (pedido de permissão → notificação)
  4. Prompt: "Use um subagente para listar os arquivos." (subagente)
  5. Mande um prompt longo e interrompa com Esc (interrupção)
  6. Saia (/exit ou Ctrl+D) (fim de sessão)
  7. node scripts/decisoes/capturar-payloads.mjs resumo ${JSON.stringify(dir)}
  8. Compartilhe só ${path.join(dir, '.captura', 'resumo-sanitizado.json')}; depois: limpar ${JSON.stringify(dir)}`)
}

function resumo(dir) {
  const arq = path.join(dir, '.captura', 'payloads.jsonl')
  const linhas = fs.existsSync(arq) ? fs.readFileSync(arq, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []
  const por = {}
  for (const { motor, payload } of linhas) {
    const k = `${motor}:${payload?.hook_event_name ?? '<sem nome>'}`
    por[k] ??= { ocorrencias: 0, chaves: new Set(), exemplos: [] }
    por[k].ocorrencias++
    for (const c of Object.keys(payload ?? {})) por[k].chaves.add(c)
    if (por[k].exemplos.length < 2) por[k].exemplos.push(payload)
  }
  const saida = Object.fromEntries(Object.entries(por).map(([k, v]) => [k, { ocorrencias: v.ocorrencias, chaves: [...v.chaves].sort(), exemplos: v.exemplos }]))
  const out = path.join(dir, '.captura', 'resumo-sanitizado.json')
  fs.writeFileSync(out, JSON.stringify({ geradoEm: new Date().toISOString(), aviso: 'valores sanitizados na origem; confira antes de compartilhar', eventos: saida }, null, 2) + '\n')
  console.log(`${Object.keys(saida).length} evento(s) distintos em ${linhas.length} payload(s) → ${out}`)
}

function limpar(dir) {
  const real = fs.realpathSync(dir)
  if (!path.basename(real).startsWith('rickos-captura-') || path.dirname(real) !== fs.realpathSync(os.tmpdir())) {
    console.error('recusado: só apago pastas criadas por "preparar" (rickos-captura-* no diretório temporário)')
    process.exit(2)
  }
  fs.rmSync(real, { recursive: true, force: true })
  console.log(`removido: ${real}`)
}

if (comando === 'preparar') preparar()
else if (comando === 'resumo' && alvo) resumo(alvo)
else if (comando === 'limpar' && alvo) limpar(alvo)
else {
  console.error('uso: capturar-payloads.mjs preparar [--motor claude|codex|ambos] | resumo <pasta> | limpar <pasta>')
  process.exit(2)
}
