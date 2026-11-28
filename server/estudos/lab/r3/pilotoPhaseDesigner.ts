import fs from 'fs'
import os from 'os'
import path from 'path'
import crypto from 'crypto'

/**
 * Piloto do Phase Designer: UMA execução real (Codex gpt-6.2-sol/medium, ambiente custom do v2, busca
 * desabilitada, schema estrito do pacote), num banco temporário do laboratório. Sem segunda chamada,
 * sem reparo, sem integração ao currículo.
 *
 *   npx tsx server/estudos/lab/r3/pilotoPhaseDesigner.ts --entrada <dir> --saida <dir> [--seco]
 *
 * <entrada>: variaveis-base.json, mapa-provisorio.json, contrato-fase-hcl.json (fixture do piloto).
 */
process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-estudos-lab-'))
const sha = (b: string | Buffer): string => crypto.createHash('sha256').update(b).digest('hex')

async function main(): Promise<void> {
  const arg = (n: string): string | undefined => {
    const i = process.argv.indexOf(n)
    return i >= 0 ? process.argv[i + 1] : undefined
  }
  const entrada = path.resolve(arg('--entrada') ?? '')
  const saida = path.resolve(arg('--saida') ?? '')
  const seco = process.argv.includes('--seco')
  if (!fs.existsSync(path.join(entrada, 'contrato-fase-hcl.json'))) throw new Error('--entrada sem a fixture')
  if (!seco && fs.existsSync(path.join(saida, 'resposta-bruta.txt'))) throw new Error('Já existe uma execução real nesta pasta: o piloto tem uma única geração.')
  fs.mkdirSync(saida, { recursive: true })
  const pd = await import('./phaseDesigner')
  const { executarPrompt } = await import('../executar')
  const { conferirPacote } = await import('./pacote')
  const conf = conferirPacote(pd.DIR_PACOTE_PHASE_DESIGNER)
  if (!conf.ok) throw new Error('Pacote do piloto não confere com o SHA256SUMS.')
  const m = pd.montarPiloto(entrada)
  const schema = pd.schemaParaMotor()
  const grava = (n: string, c: unknown): void => fs.writeFileSync(path.join(saida, n), typeof c === 'string' ? c : JSON.stringify(c, null, 2))
  grava('variaveis.json', m.variaveis)
  const b = await executarPrompt({
    pasta: saida,
    motor: 'codex',
    modelo: 'gpt-6.2-sol',
    effort: 'medium',
    ambiente: 'custom',
    instrucoesBase: 'neutra-v1',
    entrada: m.prompt,
    schema,
    timeoutMs: 45 * 60_000,
    seco,
    buscaWeb: 'desabilitada'
  })
  const ler = (f: string): unknown => JSON.parse(fs.readFileSync(path.join(entrada, f), 'utf8'))
  const registro = {
    formato: 'rickos-estudos-lab/phase-designer-piloto/1',
    quando: new Date().toISOString(),
    status: b.status,
    erro: b.erro,
    pacote: { ok: conf.ok, arquivos: conf.arquivos.map((a) => ({ arquivo: a.arquivo, sha256: a.obtido })) },
    template: m.template,
    escapes: m.escapes,
    schemaEnviado: { sha256: sha(JSON.stringify(schema)), observacao: 'schema do pacote sem $comment (mesma regra dos contratos v2), via --output-schema' },
    entrada: Object.fromEntries(['variaveis-base.json', 'mapa-provisorio.json', 'contrato-fase-hcl.json'].map((f) => [f, sha(fs.readFileSync(path.join(entrada, f)))])),
    prompt: { sha256: sha(m.prompt), caracteres: m.prompt.length },
    efetivo: b.efetivo,
    metricas: b.metricas
  }
  grava('registro.json', registro)
  if (b.status === 'seco') {
    console.log(JSON.stringify({ seco: true, prompt: registro.prompt, argumentos: b.efetivo.argumentos }, null, 2))
    return
  }
  grava('resposta-bruta.txt', b.bruta)
  const v = pd.validarFase(b.bruta, ler('contrato-fase-hcl.json') as never, ler('mapa-provisorio.json') as never, schema)
  grava('validacao.json', { nota: 'Validação determinística e estrutural: não é garantia pedagógica.', ...v })
  if (v.json.valido && !v.schema.length) grava('fase.md', pd.faseEmMarkdown(JSON.parse(b.bruta), ler('contrato-fase-hcl.json') as never, v))
  console.log(JSON.stringify({ status: b.status, erro: b.erro, metricas: b.metricas, efetivo: { modelo: b.efetivo.modelo, effort: b.efetivo.effort, cli: b.efetivo.cli }, erros: v.erros.length, avisos: v.avisos.length, forma: v.metricas }, null, 2))
}

main()
  .then(() => {
    fs.rmSync(process.env.RICKOS_DATA_DIR!, { recursive: true, force: true })
    process.exit(0)
  })
  .catch((e) => {
    console.error(e)
    fs.rmSync(process.env.RICKOS_DATA_DIR!, { recursive: true, force: true })
    process.exit(1)
  })
