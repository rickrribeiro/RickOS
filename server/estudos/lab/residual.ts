import fs from 'fs'
import path from 'path'
import { argsCodexCustom, binarioReal, camadasCodex, promptInputCodex, skillsDoCodex, versaoCli, type Camada } from './ambientes'
import { executarPrompt } from './executar'
import { INSTRUCOES_BASE_PADRAO } from './experimentos'
import { carregarInstrucoesBase } from './prompts'
import { DIR_BENCHMARK, gravar } from './registro'

/**
 * Contexto RESIDUAL de cada ambiente: o que o motor põe antes/ao redor do prompt.
 *  - Codex: `codex debug prompt-input` (sem chamar o modelo) com e sem as flags do custom.
 *  - Claude Code (só com --com-claude, faz 2 chamadas mínimas): tokens de entrada para um prompt
 *    de uma linha, native × custom. O CLI não expõe o texto do system prompt.
 */
const SONDA = 'Responda apenas: OK'

export async function residual(o: { comClaude: boolean }): Promise<{ resumo: string; arquivo: string }> {
  const data = new Date().toISOString().slice(0, 10)
  const cwd = path.join(process.env.RICKOS_DATA_DIR!, 'estudos', 'codex-vazio')
  fs.mkdirSync(cwd, { recursive: true })
  const codex = await binarioReal('codex')
  const ib = carregarInstrucoesBase(INSTRUCOES_BASE_PADRAO)
  const skills = await skillsDoCodex(codex, cwd)
  const custom = argsCodexCustom(ib.arquivo, skills)
  const nat = await promptInputCodex(codex, { modelo: '', effort: '', configArgs: [], cwd, prompt: SONDA })
  const cus = await promptInputCodex(codex, { modelo: '', effort: '', configArgs: custom, cwd, prompt: SONDA })
  const tab = (c: Camada[] | null): string =>
    c ? ['| Camada | Papel | Caracteres | Início |', '|---|---|---|---|', ...c.map((x) => `| ${x.tipo} | ${x.papel ?? '—'} | ${x.caracteres.toLocaleString('pt-BR')} | ${x.inicio.replace(/\|/g, '\\|')} |`)].join('\n') : '(falhou)'
  const soma = (c: Camada[] | null): number => (c ?? []).reduce((s, x) => s + x.caracteres, 0)
  const cn = nat ? camadasCodex(nat) : null
  const cc = cus ? camadasCodex(cus) : null
  const L = [
    `# Contexto residual por ambiente (${data})`,
    '',
    `Codex: ${await versaoCli(codex)}. Sonda: "${SONDA}". Diretório: o vazio do laboratório (\`<lab>/estudos/codex-vazio\`).`,
    '',
    `## Codex native — ${soma(cn).toLocaleString('pt-BR')} caracteres`,
    '',
    tab(cn),
    '',
    `## Codex custom — ${soma(cc).toLocaleString('pt-BR')} caracteres`,
    '',
    `Flags: \`${custom.join(' ').replace(/skills\.config=\[[^\]]*\]/, `skills.config=[${skills.length} skills desligadas]`)}\``,
    '',
    tab(cc),
    ''
  ]
  if (o.comClaude) {
    const claude = await binarioReal('claude')
    L.push(`## Claude Code (${await versaoCli(claude)}) — tokens de entrada para a mesma sonda`, '')
    for (const amb of ['native', 'custom'] as const) {
      const pasta = path.join(DIR_BENCHMARK, 'residual', `${data}-claude-${amb}`)
      const b = await executarPrompt({ pasta, motor: 'claude-code', modelo: '', effort: 'low', ambiente: amb, instrucoesBase: amb === 'custom' ? INSTRUCOES_BASE_PADRAO : null, entrada: SONDA, schema: null, timeoutMs: 120_000 })
      L.push(`- **${amb}**: ${b.metricas.tokensEntrada ?? '?'} tokens de entrada (cache ${b.metricas.tokensEntradaCache ?? '?'}), modelo ${b.efetivo.modelo ?? '?'}, argumentos \`${(b.efetivo.argumentos ?? []).filter((a) => !a.startsWith('<')).join(' ')}\``)
    }
    L.push('', 'O Claude Code não expõe o texto do system prompt; a diferença de tokens é a medida do contexto injetado.', '')
  }
  const md = L.join('\n')
  gravar(path.join(DIR_BENCHMARK, 'residual'), `${data}.md`, md)
  if (nat) gravar(path.join(DIR_BENCHMARK, 'residual'), `${data}-codex-native.json`, nat)
  if (cus) gravar(path.join(DIR_BENCHMARK, 'residual'), `${data}-codex-custom.json`, cus)
  return { resumo: md, arquivo: path.join('docs/studies/benchmark/residual', `${data}.md`) }
}
