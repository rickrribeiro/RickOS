#!/usr/bin/env node
// Verificação complementar de privacidade (o repositório é PÚBLICO). NÃO substitui ler o diff.
//
//   npm run check:privacy                     # o que está no stage (git diff --cached)
//   npm run check:privacy -- --range origin/main..HEAD   # tudo o que ainda não foi publicado
//
// Falha (exit 1): arquivos que nunca podem ser versionados e padrões de segredo/dado pessoal genéricos.
// Aviso (exit 0): coisas que pedem um olhar humano (IPs privados, imagens, URLs reais em testes).
// Os padrões são GENÉRICOS de propósito: nenhuma lista de dados reais do usuário entra aqui.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const args = process.argv.slice(2)
const iRange = args.indexOf('--range')
const range = iRange >= 0 ? args[iRange + 1] : null
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })

const base = range ? ['diff', range] : ['diff', '--cached']
const arquivos = git(...base, '--name-only', '--diff-filter=ACMR').split('\n').filter(Boolean)
const patch = git(...base, '--diff-filter=ACMR', '-U0', '--no-color', '--', '.', ':(exclude)package-lock.json')

const falhas = []
const avisos = []

// 1. Arquivos que nunca podem ir para o Git.
const PROIBIDOS = [
  [/\.(db|sqlite|sqlite3|db-journal|db-wal)$/i, 'banco de dados'],
  [/(^|\/)(pre-migracao|backup|snapshot)[^/]*\.(db|sqlite)/i, 'backup de banco'],
  [/\.(har|pem|p12|key|keychain)$/i, 'captura de rede ou chave'],
  [/(^|\/)\.env(\.|$)(?!example)/i, 'variáveis de ambiente'],
  [/\.jsonl$/i, 'transcript/log em JSONL'],
  [/(^|\/)docs\/screenshots\//, 'screenshots com dados pessoais (fora do git por regra)'],
  [/(^|\/)(bookmarks|favoritos|onetab)[^/]*\.(html|txt|json)$/i, 'exportação de navegador'],
  [/(^|\/)(PERSONALMEMORY|demo)\//, 'pasta pessoal ignorada']
]
for (const f of arquivos) {
  for (const [re, motivo] of PROIBIDOS) if (re.test(f)) falhas.push(`${f}: ${motivo}`)
  if (/\.(png|jpe?g|gif|webp|heic|mp4|mov|pdf)$/i.test(f)) avisos.push(`${f}: mídia/PDF — confirme que é sintética`)
}

// 2. Linhas adicionadas.
const SEGREDOS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'chave privada'],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{30,}/, 'token do GitHub'],
  [/\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{24,}/, 'chave de API (sk-…)'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, 'chave do Google'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'chave da AWS'],
  [/\bxox[abposr]-[A-Za-z0-9-]{10,}/, 'token do Slack'],
  [/\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, 'JWT'],
  [/\b(?:api[_-]?key|secret|password|senha|token)\s*[:=]\s*['"][A-Za-z0-9+/_\-]{20,}['"]/i, 'credencial literal']
]
// Caminho absoluto de home com nome real (placeholders óbvios passam).
// O caminho começa a palavra ("src/modules/home/…" não é pasta pessoal).
const HOME = /(?<![\w.-])(?:\/Users|\/home)\/(?!(?:<[^>]+>|\$\{?USER\}?|\$HOME|usuario|seu-usuario|you|user|me|x|runner)\b)[A-Za-z0-9._-]+\//
const EMAIL = /\b[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+\.)+[A-Za-z]{2,}\b/g
const EMAIL_OK = /@(?:([a-z0-9-]+\.)*example\.(com|org|net)|([a-z0-9-]+\.)*(test|invalid|localhost|example)|users\.noreply\.github\.com|anthropic\.com)$/i
const IP_PRIVADO = /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3})\b/
const URL_RE = /\bhttps?:\/\/(?:[^\s/@"'`]*@)?([A-Za-z0-9.-]+)/g
// Reservados (RFC 2606/6761), sufixos internos e nomes de um rótulo só (exemplos de rede local) contam como sintéticos.
const HOST_SINTETICO = /(^|\.)(example\.(com|org|net)|test|invalid|localhost|example|local|internal|lan|home\.arpa|ts\.net)\.?$|^[a-z0-9-]+$|^(127\.|0\.0\.0\.0|\[?::1)/i

let arquivo = ''
let linha = 0
for (const l of patch.split('\n')) {
  if (l.startsWith('+++ ')) { arquivo = l.slice(6); continue }
  const h = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(l)
  if (h) { linha = Number(h[1]); continue }
  if (!l.startsWith('+') || l.startsWith('+++')) continue
  const txt = l.slice(1)
  const onde = `${arquivo}:${linha++}`
  if (arquivo === 'scripts/checar-privacidade.mjs') continue // os próprios padrões
  for (const [re, motivo] of SEGREDOS) if (re.test(txt)) falhas.push(`${onde}: ${motivo}`)
  if (HOME.test(txt)) falhas.push(`${onde}: caminho absoluto de home (use ~ ou um placeholder)`)
  for (const m of txt.matchAll(EMAIL)) if (!EMAIL_OK.test(m[0])) falhas.push(`${onde}: e-mail não sintético`)
  const ehTeste = /__tests__|fixtures?\//.test(arquivo)
  if (IP_PRIVADO.test(txt) && !ehTeste) avisos.push(`${onde}: IP privado — é exemplo genérico?`)
  if (ehTeste) {
    for (const m of txt.matchAll(URL_RE)) {
      if (!HOST_SINTETICO.test(m[1]) && !/^\d+\.\d+\.\d+\.\d+$/.test(m[1])) avisos.push(`${onde}: URL de domínio real em teste (${m[1]}) — prefira example.com`)
    }
  }
}

// 3. gitleaks (regras amplas de segredos), quando instalado. Saída sempre redigida: só regra e local.
//    Sem gitleaks: aviso, não falha (a verificação acima continua valendo).
const temGitleaks = spawnSync('gitleaks', ['version'], { encoding: 'utf8' }).status === 0
if (temGitleaks) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'checar-privacidade-'))
  const rel = path.join(tmp, 'gitleaks.json')
  const modo = range ? ['git', '.', `--log-opts=${range}`] : ['git', '.', '--staged']
  const r = spawnSync('gitleaks', [...modo, '--redact=100', '--no-banner', '--log-level', 'error', '--report-format', 'json', '--report-path', rel, '--exit-code', '0'], { encoding: 'utf8' })
  try {
    if (r.status !== 0) falhas.push(`gitleaks não terminou (status ${r.status}); rode de novo`)
    else for (const a of JSON.parse(fs.readFileSync(rel, 'utf8'))) falhas.push(`${a.File}:${a.StartLine}: gitleaks ${a.RuleID}${a.Commit ? ` (commit ${a.Commit.slice(0, 8)})` : ''}`)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
} else avisos.push('gitleaks não instalado: só os padrões internos foram verificados (brew install gitleaks)')

const escopo = range ? `intervalo ${range}` : 'stage'
for (const f of falhas) console.error(`✗ ${f}`)
for (const a of avisos) console.warn(`⚠ ${a}`)
console.log(`checar-privacidade (${escopo}): ${arquivos.length} arquivo(s), ${falhas.length} falha(s), ${avisos.length} aviso(s). Revise o diff mesmo assim.`)
process.exit(falhas.length ? 1 : 0)
