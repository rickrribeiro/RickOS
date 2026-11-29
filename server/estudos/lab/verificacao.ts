import { execFile } from 'child_process'
import crypto from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { DIR_LAB } from './cenarios'
import { gravar, pastaRodada, redigir, slug } from './registro'

/**
 * Verificação ISOLADA de exemplos Terraform (configurações e gabaritos das respostas, ou casos
 * escritos pelo laboratório para conferir um achado).
 *
 * Controles, nesta ordem:
 * 1. Análise estática: recusa provisioners (local-exec/remote-exec), data sources que executam
 *    programas ou acessam rede (external, http), providers externos (required_providers), módulos,
 *    backends e blocos cloud. Só o provider integrado (`terraform_data`, outputs, locals, variáveis)
 *    passa.
 * 2. Diretório temporário próprio; HOME, TMPDIR, TF_DATA_DIR e o arquivo de configuração do CLI
 *    apontam para ele; `-plugin-dir` vazio impede instalar providers; checkpoint desligado.
 * 3. `sandbox-exec` (macOS): sem rede e sem escrita fora do diretório temporário.
 *
 * O binário do Terraform NÃO é baixado aqui: vem de `--terraform` ou RICKOS_LAB_TERRAFORM (ou do PATH).
 * Tudo o que foi executado (argv, código de saída, duração, saídas, arquivos com SHA-256, versão e
 * SHA-256 do binário, perfil do sandbox) fica em <rodada>/validacoes/<caso>/registro.json.
 */
export type ComandoTf = 'validate' | 'plan' | 'apply' | 'output' | 'fmt'

export interface PassoCaso {
  titulo: string
  /** Arquivos .tf deste passo (substituem os do passo anterior). */
  arquivos: Record<string, string>
  comandos: ComandoTf[]
  /** O que se espera: sucesso do último comando e/ou ações do plano por endereço. */
  esperado?: { sucesso?: boolean; acoes?: Record<string, string[]>; saidaContem?: string[] }
}

export interface CasoVerificacao {
  formato: 'rickos-estudos-lab/verificacao/1'
  nome: string
  descricao: string
  /** De onde veio cada trecho: "escrito pelo laboratório" ou "copiado de <execução>/resposta.md" (com as adaptações declaradas). */
  origem: string
  passos: PassoCaso[]
}

const PROIBIDOS: [RegExp, string][] = [
  [/\bprovisioner\s+"/, 'provisioner (executa comandos)'],
  [/\b(local|remote)-exec\b/, 'local-exec/remote-exec (executa comandos)'],
  [/\bdata\s+"(external|http)"/, 'data source external/http (executa programa ou acessa a rede)'],
  [/\brequired_providers\b/, 'required_providers (provider externo exigiria download)'],
  [/\bprovider\s+"/, 'bloco provider (só o provider integrado é permitido)'],
  [/\bmodule\s+"/, 'module (pode buscar código remoto)'],
  [/\bbackend\s+"/, 'backend (estado fora do diretório temporário)'],
  [/\bcloud\s*\{/, 'bloco cloud (HCP Terraform)'],
  [/\bresource\s+"(?!terraform_data")[a-z0-9_]+"/, 'resource de provider externo (só terraform_data é permitido)'],
  [/\bdata\s+"(?!terraform_remote_state")[a-z0-9_]+"/, 'data source de provider externo'],
  [/\bdata\s+"terraform_remote_state"/, 'terraform_remote_state (lê estado externo)'],
  [/\bfile\s*\(|\btemplatefile\s*\(|\bfileset\s*\(|\bpath\.(root|module|cwd)\b/, 'leitura de arquivos fora do caso'],
  [/\$\{?\s*env\b|\bTF_VAR_/, 'variáveis de ambiente']
]

/** Motivos de recusa (vazio = o caso pode rodar). */
export function analisarHcl(conteudo: string): string[] {
  return PROIBIDOS.filter(([re]) => re.test(conteudo)).map(([, motivo]) => motivo)
}

export function validarCaso(c: CasoVerificacao): string[] {
  const e: string[] = []
  if (c.formato !== 'rickos-estudos-lab/verificacao/1') e.push('formato deve ser rickos-estudos-lab/verificacao/1')
  if (!c.nome?.trim() || !c.origem?.trim()) e.push('nome e origem são obrigatórios')
  if (!Array.isArray(c.passos) || !c.passos.length) e.push('caso sem passos')
  for (const [i, p] of (c.passos ?? []).entries()) {
    const nomes = Object.keys(p.arquivos ?? {})
    if (!nomes.length) e.push(`passo ${i + 1}: sem arquivos`)
    for (const n of nomes) {
      if (!/^[a-z0-9_-]+\.tf$/i.test(n)) e.push(`passo ${i + 1}: nome de arquivo inválido ${n} (só *.tf, sem pastas)`)
      for (const m of analisarHcl(p.arquivos[n])) e.push(`passo ${i + 1} (${n}): recusado: ${m}`)
    }
    for (const k of p.comandos ?? []) if (!['validate', 'plan', 'apply', 'output', 'fmt'].includes(k)) e.push(`passo ${i + 1}: comando não permitido ${k}`)
  }
  return e
}

export function perfilSandbox(dir: string): string {
  const q = (s: string): string => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  return [
    '(version 1)',
    '(allow default)',
    '(deny network*)',
    '(deny file-write*)',
    `(allow file-write* (subpath "${q(dir)}") (literal "/dev/null") (literal "/dev/tty") (regex #"^/dev/fd/"))`
  ].join('\n')
}

function rodar(argv: string[], o: { cwd: string; env: NodeJS.ProcessEnv }): Promise<{ codigo: number; ms: number; stdout: string; stderr: string }> {
  const t0 = Date.now()
  return new Promise((resolve) => {
    execFile(argv[0], argv.slice(1), { cwd: o.cwd, env: o.env, timeout: 120_000, maxBuffer: 32 * 1024 * 1024 }, (err, stdout, stderr) => {
      const codigo = err ? (typeof (err as NodeJS.ErrnoException & { code?: unknown }).code === 'number' ? ((err as unknown as { code: number }).code) : 1) : 0
      resolve({ codigo, ms: Date.now() - t0, stdout: String(stdout), stderr: String(stderr) })
    })
  })
}

export function binarioTerraform(explicito?: string): string | null {
  const c = explicito || process.env.RICKOS_LAB_TERRAFORM
  if (c) return fs.existsSync(c) ? path.resolve(c) : null
  for (const d of (process.env.PATH ?? '').split(':')) {
    const p = path.join(d, 'terraform')
    if (d && fs.existsSync(p)) return p
  }
  return null
}

export function carregarCaso(arquivo: string): CasoVerificacao {
  const abs = fs.existsSync(arquivo) ? arquivo : path.join(DIR_LAB, 'verificacoes', arquivo.endsWith('.json') ? arquivo : `${arquivo}.json`)
  if (!fs.existsSync(abs)) throw new Error(`Caso de verificação não encontrado: ${arquivo}`)
  return JSON.parse(fs.readFileSync(abs, 'utf8')) as CasoVerificacao
}

export interface ResultadoVerificacao {
  status: 'recusado' | 'seco' | 'executado' | 'sem-terraform'
  conferido: boolean | null
  pasta: string
}

/** Executa (ou, com `seco`, só analisa e descreve) um caso no ambiente isolado. */
export async function verificarCaso(rodada: string, caso: CasoVerificacao, o: { terraform?: string; seco?: boolean } = {}): Promise<ResultadoVerificacao> {
  const pasta = path.join(pastaRodada(rodada), 'validacoes', slug(caso.nome))
  fs.rmSync(pasta, { recursive: true, force: true })
  const recusas = validarCaso(caso)
  const base = { formato: 'rickos-estudos-lab/verificacao-registro/1', caso: caso.nome, descricao: caso.descricao, origem: caso.origem, criadoEm: new Date().toISOString() }
  caso.passos.forEach((p, i) => {
    for (const [n, c] of Object.entries(p.arquivos ?? {})) gravar(path.join(pasta, `passo-${i + 1}`), n, c)
  })
  if (recusas.length) {
    gravar(pasta, 'registro.json', { ...base, status: 'recusado', motivos: recusas })
    return { status: 'recusado', conferido: null, pasta }
  }
  const bin = binarioTerraform(o.terraform)
  const sandbox = fs.existsSync('/usr/bin/sandbox-exec') ? '/usr/bin/sandbox-exec' : null
  const plano = caso.passos.map((p, i) => ({ passo: i + 1, titulo: p.titulo, comandos: ['init', ...p.comandos] }))
  if (o.seco || !bin || !sandbox) {
    const status = o.seco ? 'seco' : 'sem-terraform'
    const motivo = o.seco ? 'execução seca: nada foi executado' : !bin ? 'Terraform não encontrado: informe --terraform <binário> ou RICKOS_LAB_TERRAFORM. O laboratório não baixa binários.' : 'sandbox-exec indisponível: sem isolamento, o caso não roda.'
    gravar(pasta, 'registro.json', { ...base, status, motivo, analiseEstatica: 'aprovada', plano })
    return { status, conferido: null, pasta }
  }

  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-lab-hcl-')))
  const work = path.join(dir, 'caso')
  for (const d of [work, path.join(dir, 'home'), path.join(dir, 'tmp'), path.join(dir, 'sem-plugins')]) fs.mkdirSync(d, { recursive: true })
  fs.writeFileSync(path.join(dir, 'terraformrc'), '')
  const perfil = perfilSandbox(dir)
  const env: NodeJS.ProcessEnv = {
    PATH: '/usr/bin:/bin',
    HOME: path.join(dir, 'home'),
    TMPDIR: path.join(dir, 'tmp'),
    TF_CLI_CONFIG_FILE: path.join(dir, 'terraformrc'),
    TF_DATA_DIR: path.join(work, '.terraform'),
    TF_IN_AUTOMATION: '1',
    TF_INPUT: '0',
    CHECKPOINT_DISABLE: '1'
  }
  const sh = crypto.createHash('sha256').update(fs.readFileSync(bin)).digest('hex')
  const tf = (args: string[]): string[] => [sandbox, '-p', perfil, bin, ...args]
  const versao = await rodar(tf(['version', '-json']), { cwd: work, env })
  const passos: unknown[] = []
  let conferido = true
  try {
    for (const [i, p] of caso.passos.entries()) {
      for (const f of fs.readdirSync(work).filter((x) => x.endsWith('.tf'))) fs.rmSync(path.join(work, f))
      for (const [n, c] of Object.entries(p.arquivos)) fs.writeFileSync(path.join(work, n), c)
      const comandos: { argv: string[]; codigo: number; ms: number; stdout: string; stderr: string }[] = []
      const exec = async (args: string[]): Promise<{ codigo: number; stdout: string }> => {
        const r = await rodar(tf(args), { cwd: work, env })
        comandos.push({ argv: ['terraform', ...args.map((a) => a.split(dir).join('<caso>'))], codigo: r.codigo, ms: r.ms, stdout: redigir(r.stdout.split(dir).join('<caso>')), stderr: redigir(r.stderr.split(dir).join('<caso>')) })
        return r
      }
      await exec(['init', '-input=false', '-no-color', `-plugin-dir=${path.join(dir, 'sem-plugins')}`])
      let ultimo = { codigo: 0, stdout: '' }
      let acoes: Record<string, string[]> | null = null
      for (const k of p.comandos) {
        if (k === 'validate') ultimo = await exec(['validate', '-no-color'])
        else if (k === 'fmt') ultimo = await exec(['fmt', '-check', '-diff', '-no-color'])
        else if (k === 'apply') ultimo = await exec(['apply', '-input=false', '-no-color', '-auto-approve'])
        else if (k === 'output') ultimo = await exec(['output', '-json', '-no-color'])
        else if (k === 'plan') {
          const arq = path.join(work, `passo-${i + 1}.tfplan`)
          ultimo = await exec(['plan', '-input=false', '-no-color', `-out=${arq}`])
          if (ultimo.codigo === 0) {
            const show = await exec(['show', '-json', arq])
            try {
              const j = JSON.parse(show.stdout) as { resource_changes?: { address: string; change: { actions: string[] } }[] }
              acoes = Object.fromEntries((j.resource_changes ?? []).map((r) => [r.address, r.change.actions]))
            } catch {
              acoes = null
            }
          }
        }
      }
      const esp = p.esperado
      const confere: Record<string, boolean> = {}
      if (esp?.sucesso !== undefined) confere.sucesso = (ultimo.codigo === 0) === esp.sucesso
      if (esp?.acoes) for (const [addr, a] of Object.entries(esp.acoes)) confere[`acoes ${addr}`] = JSON.stringify(acoes?.[addr] ?? ['no-op']) === JSON.stringify(a)
      const todaSaida = comandos.map((c) => c.stdout + c.stderr).join('\n')
      for (const t of esp?.saidaContem ?? []) confere[`saída contém "${t}"`] = todaSaida.includes(t)
      if (Object.values(confere).some((x) => !x)) conferido = false
      passos.push({
        passo: i + 1,
        titulo: p.titulo,
        arquivos: Object.fromEntries(Object.entries(p.arquivos).map(([n, c]) => [n, crypto.createHash('sha256').update(c).digest('hex')])),
        comandos,
        acoesDoPlano: acoes,
        esperado: esp ?? null,
        confere
      })
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
  gravar(pasta, 'registro.json', {
    ...base,
    status: 'executado',
    conferido,
    terraform: { binario: redigir(bin), sha256: sh, versao: versao.stdout.trim() || versao.stderr.trim() },
    isolamento: { sandbox: 'sandbox-exec', perfil: perfil.split(dir).join('<caso>'), env: Object.keys(env), pluginDir: 'vazio', analiseEstatica: 'aprovada' },
    passos
  })
  return { status: 'executado', conferido, pasta }
}
