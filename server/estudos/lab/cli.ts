/**
 * Laboratório de qualidade pedagógica de Estudos. Uso: `npm run estudos:lab -- <comando> [opções]`.
 * Veja docs/studies/AI-BENCHMARK.md. Roda SEMPRE num banco temporário (nunca toca seus dados) e não
 * altera configurações globais do Codex nem do Claude Code: tudo vai por argumento de linha de comando.
 */
import fs from 'fs'
import os from 'os'
import path from 'path'

process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-estudos-lab-'))

const AJUDA = `Laboratório de Estudos — comandos:
  listar                                   cenários, operações, variantes, planos, prompts
  validar                                  confere fixtures, prompts experimentais e fichas (sem IA)
  residual [--com-claude]                  mede o contexto que cada motor injeta (native × custom)
  rodar --variante <A..E|R1-…|R2A-…|R2B-…|R2C-…> --cenario <id> --operacao <curriculo|aula|tutor|pratica>
        [--rodada <nome>] [--seco] [--modelo m] [--effort e] [--ambiente native|custom]
        [--instrucoes-base nome] [--prompt producao|<versao>] [--contrato schema-producao|markdown-livre|curriculo-v0|json-markdown]
        [--aula-referencia <aula.md>]     (R2C: a MESMA aula congelada para todos os motores)
        [--sobrescrever]                  (substitui de propósito uma execução já concluída; sem isso, recusa)
  plano <r1-ambiente|r2a-aula|r2b-contrato|r2c-material|matriz-aula|matriz-curriculo> [--rodada <nome>] [--seco]
        [--cenario id] [--operacao op] [--variante v1,v2] [--aula-referencia <aula.md>]
  importar --rodada <nome> --cenario <id> --operacao <op> --arquivo <resposta.md> --fonte <ChatGPT> --modelo <como aparecia>
        [--prompt <prompt.md>] [--data AAAA-MM-DD] [--obs texto]
  cegar --rodada <nome> [--semente s]      pacote de avaliação cega (amostras + fichas)
  juiz --rodada <nome> [--motor codex|claude-code] [--modelo m] [--effort e]   sugestões de nota por modelo (não substituem as suas)
  relatorio --rodada <nome> [--revelar]    relatório comparativo da rodada
  exportar --rodada <nome> --operacao <op> [--notas <achados.md>]
                                           pacote para avaliação externa (aula de referência, prompt, métricas, respostas,
                                           rubricas, indicadores, achados preliminares, limitações), sem contexto dos motores
  envelope --rodada <nome>                 inspeciona o contrato JSON {conteudoMarkdown} (validade, schema, extração, escapes, truncamento)
  verificar --rodada <nome> --caso <arquivo.json|nome em verificacoes/> [--terraform <binário>] [--seco]
                                           executa exemplos Terraform isolados (sandbox sem rede; só terraform_data)
  integrar-avaliacao --rodada <nome> --arquivo <caminho no pacote R3>
                                           registra a avaliação externa integral (justificativas, evidências conferidas) em avaliacoes/<rodada>.externa-integral.json
  r3 <comando>                             R3 · Curriculum Engine (Curriculum Architect/Reviewer V1): \`r3 ajuda\``

function opcoes(argv: string[]): { pos: string[]; o: Record<string, string | true> } {
  const pos: string[] = []
  const o: Record<string, string | true> = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith('--')) {
      const k = a.slice(2)
      const v = argv[i + 1]
      if (v != null && !v.startsWith('--')) {
        o[k] = v
        i++
      } else o[k] = true
    } else pos.push(a)
  }
  return { pos, o }
}

const hoje = (): string => new Date().toISOString().slice(0, 10)

/** Aula de referência congelada (R2C): lida uma vez e enviada igual a todos os motores. */
function aulaRef(arquivo: string | undefined): { arquivo: string; texto: string } | null {
  if (!arquivo) return null
  const abs = path.resolve(arquivo)
  if (!fs.existsSync(abs)) throw new Error(`Aula de referência não encontrada: ${arquivo}`)
  const texto = fs.readFileSync(abs, 'utf8').replace(/^<!--[\s\S]*?-->\n*/, '')
  if (!texto.trim()) throw new Error('Aula de referência vazia.')
  return { arquivo: abs, texto }
}

async function main(): Promise<void> {
  const [cmd, ...resto] = process.argv.slice(2)
  const { pos, o } = opcoes(resto)
  const s = (k: string): string | undefined => (typeof o[k] === 'string' ? (o[k] as string) : undefined)
  const exigir = (k: string): string => {
    const v = s(k)
    if (!v) throw new Error(`Falta --${k}.\n\n${AJUDA}`)
    return v
  }
  const cen = await import('./cenarios')
  const exp = await import('./experimentos')
  const pr = await import('./prompts')

  if (!cmd || cmd === 'ajuda' || cmd === '--help') return console.log(AJUDA)

  if (cmd === 'listar') {
    console.log('Cenários:', cen.listarCenarios().join(', '))
    console.log('Operações:', cen.OPERACOES.join(', '))
    console.log('Variantes:')
    for (const v of Object.values(exp.VARIANTES)) console.log(`  ${v.id.padEnd(17)} ${v.rotulo}`)
    for (const v of Object.values(exp.INDISPONIVEIS)) console.log(`  ${v.id.padEnd(17)} ${v.rotulo} — ${v.indisponivel}`)
    console.log('Planos:')
    for (const [k, p] of Object.entries(exp.PLANOS)) console.log(`  ${k.padEnd(17)} ${p.descricao}`)
    console.log('Prompts experimentais:', pr.versoesDePrompt().join(', '), '| contratos:', pr.CONTRATOS.join(', '))
    console.log('Contextos estruturados (prompts V1):', (await import('./contexto')).listarContextos().join(', ') || '—')
    return
  }

  if (cmd === 'validar') {
    let erros = 0
    for (const id of cen.listarCenarios()) {
      try {
        const c = cen.carregarCenario(id)
        for (const op of cen.OPERACOES) pr.montarPromptExperimental(c, op, exp.PROMPT_EXPERIMENTAL_ATUAL, op === 'curriculo' ? 'curriculo-v0' : 'markdown-livre')
        console.log(`✅ ${id}`)
      } catch (e) {
        erros++
        console.log(`❌ ${id}: ${(e as Error).message}`)
      }
    }
    const ctx = await import('./contexto')
    for (const arq of ctx.listarContextos()) {
      const id = arq.replace('.contexto-', '-')
      try {
        const { contexto, cenario } = ctx.carregarContexto(id)
        const opc = { contexto: { id, dados: contexto } }
        pr.montarPromptExperimental(cenario, 'aula', exp.PROMPT_V1, 'markdown-livre', opc)
        pr.montarPromptExperimental(cenario, 'aula', exp.PROMPT_V1_JSON, 'json-markdown', opc)
        pr.montarPromptExperimental(cenario, 'pratica', exp.PROMPT_V1, 'markdown-livre', { ...opc, aulaReferencia: '(aula de validação)' })
        console.log(`✅ ${id} (contexto) + ${exp.PROMPT_V1} (aula, pratica) + ${exp.PROMPT_V1_JSON} (aula; origem e diff conferidos)`)
      } catch (e) {
        erros++
        console.log(`❌ ${id}: ${(e as Error).message}`)
      }
    }
    const rod = s('rodada')
    if (rod) {
      const { lerFichas } = await import('./avaliacao')
      for (const f of lerFichas(rod)) console.log(`${f.erros.length ? '❌' : '✅'} ${f.arquivo}${f.erros.length ? `: ${f.erros.join('; ')}` : ` (${f.total})`}`)
    }
    process.exitCode = erros ? 1 : 0
    return
  }

  if (cmd === 'residual') {
    const { residual } = await import('./residual')
    const r = await residual({ comClaude: !!o['com-claude'] })
    console.log(r.resumo)
    console.log(`\nregistro: ${r.arquivo}`)
    return
  }

  if (cmd === 'rodar') {
    const { executarVariante } = await import('./executar')
    const v = exp.variante(exigir('variante'), {
      modelo: s('modelo'),
      effort: s('effort'),
      ambiente: s('ambiente') as 'native' | 'custom' | undefined,
      instrucoesBase: s('instrucoes-base'),
      prompt: s('prompt'),
      contrato: s('contrato') as 'markdown-livre' | undefined
    })
    const c = cen.carregarCenario(exigir('cenario'))
    const op = exigir('operacao') as import('./cenarios').Operacao
    if (!cen.OPERACOES.includes(op)) throw new Error(`Operação inválida: ${op}`)
    const rodada = s('rodada') ?? `${hoje()}-avulsa`
    console.log(`→ ${c.id} · ${op} · ${v.id}${o.seco ? ' (seco)' : ''}…`)
    const r = await executarVariante({ rodada, cenario: c, operacao: op, variante: v, seco: !!o.seco, aulaReferencia: aulaRef(s('aula-referencia')), sobrescrever: !!o.sobrescrever })
    console.log(`  ${r.reg.status}${r.reg.erro ? `: ${r.reg.erro}` : ''} · ${r.reg.metricas.duracaoMs ?? '—'} ms · ${path.relative(process.cwd(), r.pasta)}`)
    return
  }

  if (cmd === 'plano') {
    const { executarVariante } = await import('./executar')
    const nome = pos[0]
    const p = exp.PLANOS[nome]
    if (!p) throw new Error(`Plano desconhecido: ${nome}. Disponíveis: ${Object.keys(exp.PLANOS).join(', ')}`)
    const rodada = s('rodada') ?? `${hoje()}-${nome}`
    const cenarios = s('cenario') ? [s('cenario')!] : p.cenarios
    const ops = s('operacao') ? [s('operacao') as import('./cenarios').Operacao] : p.operacoes
    const filtro = s('variante')?.split(',').map((x) => x.trim()).filter(Boolean)
    const variantes = filtro?.length ? p.variantes.filter((x) => filtro.includes(x)) : p.variantes
    if (filtro?.length && variantes.length !== filtro.length) throw new Error(`Variantes fora do plano ${nome}: ${filtro.filter((x) => !p.variantes.includes(x)).join(', ')}`)
    const aula = aulaRef(s('aula-referencia'))
    // Falha antes de chamar qualquer modelo se uma variante exigir a aula de referência
    for (const vid of variantes) if (exp.variante(vid).exigeAulaReferencia && !aula) throw new Error(`O plano ${nome} exige --aula-referencia <aula.md>: todos os motores recebem a MESMA aula congelada.`)
    for (const cid of cenarios) {
      const c = cen.carregarCenario(cid)
      for (const op of ops) {
        for (const vid of variantes) {
          const v = exp.variante(vid)
          console.log(`→ ${c.id} · ${op} · ${v.id}${o.seco ? ' (seco)' : ''}…`)
          const r = await executarVariante({ rodada, cenario: c, operacao: op, variante: v, seco: !!o.seco, aulaReferencia: aula, sobrescrever: !!o.sobrescrever })
          console.log(`  ${r.reg.status}${r.reg.erro ? `: ${r.reg.erro}` : ''} · ${r.reg.metricas.duracaoMs ?? '—'} ms`)
        }
      }
    }
    const { gerarRelatorio } = await import('./relatorio')
    gerarRelatorio(rodada)
    console.log(`\nrodada: ${path.relative(process.cwd(), path.join((await import('./registro')).pastaRodada(rodada), 'relatorio.md'))}`)
    return
  }

  if (cmd === 'importar') {
    const { importarResposta } = await import('./importar')
    const r = importarResposta({
      rodada: exigir('rodada'),
      cenario: exigir('cenario'),
      operacao: exigir('operacao') as import('./cenarios').Operacao,
      arquivo: path.resolve(exigir('arquivo')),
      fonte: exigir('fonte'),
      modelo: exigir('modelo'),
      prompt: s('prompt') ? path.resolve(s('prompt')!) : null,
      data: s('data') ?? null,
      observacao: s('obs') ?? null,
      sobrescrever: !!o.sobrescrever
    })
    console.log(`importada: ${path.relative(process.cwd(), r.pasta)}`)
    return
  }

  if (cmd === 'cegar') {
    const { gerarPacoteCego } = await import('./avaliacao')
    const r = gerarPacoteCego(exigir('rodada'), s('semente'))
    console.log(`${r.amostras} amostras em ${r.grupos} grupos: ${path.relative(process.cwd(), path.join((await import('./registro')).pastaRodada(s('rodada')!), 'cego'))}/`)
    return
  }

  if (cmd === 'juiz') {
    const { rodarJuiz } = await import('./juiz')
    const n = await rodarJuiz(exigir('rodada'), { motor: (s('motor') as 'codex' | 'claude-code') ?? 'codex', modelo: s('modelo') ?? 'gpt-6.2-astra', effort: s('effort') ?? 'high' })
    console.log(`${n} fichas do juiz geradas (sugestões; não substituem a avaliação humana).`)
    return
  }

  if (cmd === 'relatorio') {
    const { gerarRelatorio } = await import('./relatorio')
    const rodada = exigir('rodada')
    gerarRelatorio(rodada, { revelar: !!o.revelar })
    console.log(path.relative(process.cwd(), path.join((await import('./registro')).pastaRodada(rodada), 'relatorio.md')))
    return
  }

  if (cmd === 'exportar') {
    const { exportarParaAvaliacao } = await import('./exportar')
    const notas = s('notas') ? fs.readFileSync(path.resolve(s('notas')!), 'utf8') : null
    const r = exportarParaAvaliacao(exigir('rodada'), exigir('operacao') as import('./cenarios').Operacao, { notas })
    console.log(`${r.respostas} respostas: ${path.relative(process.cwd(), r.arquivo)}`)
    return
  }

  if (cmd === 'envelope') {
    const { inspecionarRodada, envelopeEmTexto } = await import('./envelope')
    const r = inspecionarRodada(exigir('rodada'))
    console.log(envelopeEmTexto(r.itens))
    console.log(`\n${path.relative(process.cwd(), r.arquivo)}`)
    return
  }

  if (cmd === 'integrar-avaliacao') {
    const { integrarAvaliacao } = await import('./integral')
    const { arquivo, r } = integrarAvaliacao(exigir('rodada'), exigir('arquivo'))
    const ev = r.conferenciaEvidencias
    console.log(`${r.amostras.length} amostras · notas ${r.conferenciaNotas.ok ? 'iguais às registradas' : `DIVERGEM: ${r.conferenciaNotas.divergencias.join('; ')}`} · pesos ${r.conferenciaPesos.ok ? 'ok' : r.conferenciaPesos.divergencias.join('; ')}`)
    console.log(`evidências: ${ev.total} · ${Object.entries(ev.porLocalizacao).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
    for (const d of r.divergencias) console.log(`  ⚠ ${d}`)
    console.log(path.relative(process.cwd(), arquivo))
    return
  }

  if (cmd === 'r3') {
    const { comandoR3 } = await import('./r3/cli')
    return comandoR3(pos, o)
  }

  if (cmd === 'verificar') {
    const v = await import('./verificacao')
    const caso = v.carregarCaso(exigir('caso'))
    const r = await v.verificarCaso(exigir('rodada'), caso, { terraform: s('terraform'), seco: !!o.seco })
    console.log(`${caso.nome}: ${r.status}${r.conferido == null ? '' : r.conferido ? ' · confere com o esperado' : ' · NÃO confere com o esperado'} · ${path.relative(process.cwd(), path.join(r.pasta, 'registro.json'))}`)
    if (r.status === 'recusado' || r.conferido === false) process.exitCode = 1
    return
  }

  throw new Error(`Comando desconhecido: ${cmd}\n\n${AJUDA}`)
}

main()
  .then(() => {
    fs.rmSync(process.env.RICKOS_DATA_DIR!, { recursive: true, force: true })
    process.exit(process.exitCode ?? 0)
  })
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  })
