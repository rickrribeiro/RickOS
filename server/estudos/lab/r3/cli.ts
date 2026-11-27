import fs from 'fs'
import path from 'path'
import { pastaRodada } from '../registro'
import { carregarTemplateR3, CENARIOS_R3, montarPromptR3 } from './montar'
import { conferirPacote, importarPacote } from './pacote'
import { executarR3, PLANOS_R3, varianteR3, VARIANTES_R3 } from './executar'

export const AJUDA_R3 = `R3 · Curriculum Engine — \`npm run estudos:lab -- r3 <comando>\`:
  importar-pacote --origem <pasta extraída>   confere o SHA256SUMS e espelha o pacote em server/estudos/lab/r3/pacote/
  conferir                                    hashes do espelho, templates, schemas e os 5 fixtures renderizados (sem IA)
  rodar --plano <r3a|r3a2|r3b|r3-v11|r3-viabilidade> [--rodada nome] [--seco] [--cenario id] [--variante v1,v2] [--sobrescrever]
        r3a2: exige --variante com os finalistas escolhidos na avaliação da R3A
        r3b:  exige --amostras <pasta gerada por "r3 mutar"> com o plano revisado externamente
  preparar-r3b --rodada-r3a <r3a> --rodada <r3b>   congela as referências D (Terraform) e A (mandarim), traduz o plano externo e gera as amostras
  importar-derivado --arquivo <prompt.md> [--diff <arquivo.diff>] --procedencia <texto> --mudanca <texto> [--versao v]
                                              registra uma versão derivada do Curriculum Architect (V1 intacto), conferindo o diff
  mutar --referencia <curriculo.json congelado> --plano <mutacoes.json> --saida <pasta> [--semente s]
  exportar-viabilidade --rodada <nome> [--notas <achados.md>]   pacotes identificado e cego da bateria r3-viabilidade (V1.1, um currículo por cenário)
  exportar-r3b --rodada <r3b> --amostras <pasta das amostras> [--notas <achados.md>]
                                              pacote identificado e cego do revisor, gabarito separado, fichas vazias e condições
  exportar --rodada <nome> [--notas <achados.md>] [--sem-legado]
                                              pacote identificado (para-avaliacao-externa-curriculo.md), pacote cego e fichas vazias
Variantes: ${Object.keys(VARIANTES_R3).join(', ')}`

const hoje = (): string => new Date().toISOString().slice(0, 10)

export async function comandoR3(pos: string[], o: Record<string, string | true>): Promise<void> {
  const [sub] = pos
  const s = (k: string): string | undefined => (typeof o[k] === 'string' ? (o[k] as string) : undefined)
  const exigir = (k: string): string => {
    const v = s(k)
    if (!v) throw new Error(`Falta --${k}.\n\n${AJUDA_R3}`)
    return v
  }
  if (!sub || sub === 'ajuda') return console.log(AJUDA_R3)

  if (sub === 'importar-pacote') {
    const r = importarPacote(path.resolve(exigir('origem')))
    for (const a of r.arquivos) console.log(`${a.ok ? '✅' : '❌'} ${a.arquivo} ${a.obtido?.slice(0, 12) ?? '(ausente)'} ${a.bytes ?? ''}`)
    console.log(`${r.arquivos.filter((a) => a.ok).length}/${r.arquivos.length} conferidos · espelho em ${path.relative(process.cwd(), r.dir)}`)
    return
  }

  if (sub === 'importar-avaliacao-r3a') {
    const { importarPacoteSemSums, DIR_PACOTE_R3A_AVALIACAO } = await import('./pacote')
    const r = importarPacoteSemSums(path.resolve(exigir('origem')), DIR_PACOTE_R3A_AVALIACAO)
    for (const a of r.arquivos) console.log(`${a.ok ? '✅' : '❌'} ${a.arquivo} ${a.obtido?.slice(0, 12) ?? '(ausente)'} ${a.bytes ?? ''}`)
    console.log(`espelho (SHA256SUMS gerado no recebimento: o pacote não trouxe um) em ${path.relative(process.cwd(), r.dir)}`)
    return
  }

  if (sub === 'importar-fichas') {
    const { importarFichasR3A } = await import('./fichas')
    const r = importarFichasR3A(exigir('rodada'))
    for (const c of r.conferencias) {
      const ev = c.evidencias.reduce<Record<string, number>>((a, e) => ((a[e.situacao] = (a[e.situacao] ?? 0) + 1), a), {})
      console.log(`${c.problemas.length ? '⚠' : '✅'} ${c.amostra} · ${c.execucao} · total ${c.total.declarado} (calculado ${c.total.calculado}) · evidências ${JSON.stringify(ev)} · matriz ${c.matriz.itens} (${JSON.stringify(c.matriz.porStatus)}) · aula/workshop/diag ${c.contagensDoCurriculo.aulas}/${c.contagensDoCurriculo.workshops}/${c.contagensDoCurriculo.diagnosticos}`)
      for (const p of c.problemas) console.log(`   - ${p}`)
      for (const d of c.diferencasDeContrato) console.log(`   · ${d}`)
    }
    const { registrarAvaliacaoR3A } = await import('./fichas')
    const A = r.conferencias.find((c) => c.amostra === 'A')
    const ext = registrarAvaliacaoR3A(exigir('rodada'), r.conferencias, {
      divergencias: A
        ? [`Amostra A: os achados preliminares do laboratório diziam 8 aulas / 7 workshops; o JSON integral tem ${A.contagensDoCurriculo.aulas} aulas, ${A.contagensDoCurriculo.workshops} workshops e ${A.contagensDoCurriculo.diagnosticos} diagnóstico (contagem programática, igual à do validacao.json). A avaliação externa usou o JSON como fonte.`]
        : [],
      errata: ['A contagem 8/7 da amostra A veio da tabela digitada à mão nos achados preliminares (RODADA-R3, pacote identificado e documento de resposta); os validadores contaram 7/8/1. A RODADA-R3 foi corrigida; o pacote e o documento já entregues ficam como estavam, com esta errata.']
    })
    console.log(path.relative(process.cwd(), r.arquivo))
    console.log(path.relative(process.cwd(), ext))
    return
  }

  if (sub === 'preparar-r3b') {
    const { prepararR3B } = await import('./r3b')
    const { gerarAmostras } = await import('./mutacoes')
    const rodadaR3A = exigir('rodada-r3a')
    const rodada = exigir('rodada')
    const r = prepararR3B(rodadaR3A, [
      { amostra: 'D', cenario: 'terraform' },
      { amostra: 'A', cenario: 'mandarim' }
    ])
    for (const ref of r.referencias) {
      console.log(`referência ${ref.amostra} (${ref.cenario}): ${ref.arquivoLocal} · bytes ${ref.sha256Bytes.slice(0, 12)} · canônico ${ref.hashCanonico.slice(0, 12)}`)
      const plano = JSON.parse(fs.readFileSync(r.planos[ref.cenario], 'utf8'))
      const dir = path.join(pastaRodada(rodada), 'amostras', ref.cenario)
      const g = gerarAmostras(ref.texto, plano, dir, `${rodada}-${ref.cenario}`)
      const chave = JSON.parse(fs.readFileSync(path.join(dir, 'gabarito', 'chave.json'), 'utf8')) as { amostras: import('./mutacoes').ChaveAmostra[] }
      for (const a of chave.amostras)
        console.log(`  ${a.amostra} ${a.condicao}${a.mutacao ? ` (${a.mutacao})` : ''} · ${a.modo} · canônico ${a.hashCanonico?.slice(0, 12)}${a.hashCanonicoEsperado ? (a.hashCanonico === a.hashCanonicoEsperado ? ' = esperado' : ' ≠ ESPERADO') : ''} · schema ${a.validacao.estrutura.length ? `${a.validacao.estrutura.length} erro(s)` : 'ok'} · semântica ${a.validacao.semantica.erros} erro(s) · detectável ${a.detectavelAutomaticamente}`)
      console.log(`  ${g.amostras} amostras em ${path.relative(process.cwd(), dir)}`)
    }
    console.log(`registro: ${path.relative(process.cwd(), r.registro)}`)
    return
  }

  if (sub === 'importar-derivado') {
    const { importarDerivado } = await import('./derivado')
    const { VERSAO_V11 } = await import('./executar')
    const r = importarDerivado({
      versao: s('versao') ?? VERSAO_V11,
      operacao: 'curriculum-architect',
      arquivo: path.resolve(exigir('arquivo')),
      diff: s('diff') ? path.resolve(s('diff')!) : null,
      origemNoPacote: 'prompts/curriculum-architect.v1.md',
      procedencia: exigir('procedencia'),
      mudanca: exigir('mudanca')
    })
    console.log(JSON.stringify(r, null, 2))
    return
  }

  if (sub === 'importar-r3b') {
    // Pacote externo (mandarim) com o pacote anterior (Terraform + V1.1) intacto dentro: espelha os dois
    const pac = await import('./pacote')
    const ext = pac.importarPacote(path.resolve(exigir('origem')), pac.DIR_PACOTE_R3B_MANDARIM, pac.gravarTextos)
    const int = pac.importarPacote(path.resolve(exigir('origem-anterior')), pac.DIR_PACOTE_R3B_V11, pac.gravarTextos)
    const zipAnterior = pac.lerSums(fs.readFileSync(path.join(pac.DIR_PACOTE_R3B_MANDARIM, 'SHA256SUMS'), 'utf8')).find((e) => e.arquivo.startsWith('pacote-anterior/'))
    console.log(`pacote externo: ${ext.arquivos.filter((x) => x.ok).length}/${ext.arquivos.length} · pacote anterior extraído: ${int.arquivos.filter((x) => x.ok).length}/${int.arquivos.length} · zip anterior ${zipAnterior?.sha256.slice(0, 12)}`)
    const { importarFichasRevisor, agregar, registrarAvaliacaoR3B } = await import('./fichasRevisor')
    const base = 'docs/studies/benchmark/rodadas/2026-11-28-r3b/amostras'
    const conclusoes = [
      'Os dois motores detectaram a lacuna de testes em Terraform, mas subestimaram a severidade (importante × bloqueante esperado). revisar não equivale a aprovavel: não há falsa aprovação bloqueante.',
      'As correções propostas foram úteis, porém insuficientes para satisfazer integralmente o gabarito.',
      'Em Terraform, o sol preservou os três achados do controle nos dois mutantes; o astra não os preservou nessas execuções.',
      'Em mandarim, os motores ficaram praticamente empatados. Os dois detectaram a lacuna fonética e propuseram retomada com feedback, sem especificar integralmente a relação pinyin–som, os contrastes de aspiração e a realização tonal contextual.',
      'Os dois motores mostraram variação na preservação de achados preexistentes ao receber currículos modificados; com uma chamada por combinação, isso não é atribuído causalmente ao motor nem à mutação.',
      'Candidato provisório a Curriculum Reviewer: Codex sol custom (resultado consolidado). Astra permanece comparador. Nenhuma decisão de produção. O Curriculum Reviewer V1 permanece preservado.'
    ]
    const rodadas: { rodada: string; cenario: string; dir: string; relatorio: string; suplemento: string | null; declarado: Record<string, string>; aceite?: { aceitos: number; de: number; fonte: string } }[] = [
      { rodada: '2026-11-28-r3b', cenario: 'terraform', dir: pac.DIR_PACOTE_R3B_V11, relatorio: 'avaliacao-r3b.md', suplemento: null, declarado: { recallDiagnostico: '4/4', aceiteIntegral: '2/4', severidadeEsperadaIdentificada: '2/4', precisao: '18/18', preexistentesConfirmados: '14', evidenciasNaoLocalizaveis: '0/76', eliminatorias: 'nenhuma', notas: 'R1 87,5 · R2 87,5 · R3 93 · R4 84 · R5 77 · R6 84,5' }, aceite: { aceitos: 2, de: 4, fonte: 'avaliacao-r3b.md ("Aceite completo 1/2 por motor") e mensagem de 2026-11-28; não representável pelas fichas' } },
      { rodada: '2026-11-28-r3b-mandarim', cenario: 'mandarim', dir: pac.DIR_PACOTE_R3B_MANDARIM, relatorio: 'avaliacao-r3b-mandarim.md', suplemento: 'metricas-complementares.json', declarado: { recallDiagnostico: '4/4', aceiteIntegralEstrito: '2/4', severidadeAdequada: '4/4', confirmados: '11', falsos: '0', indeterminados: '1', precisao: '11/11 adjudicados', preexistentesConfirmados: '7', evidenciasNaoLocalizaveis: '0/51', propostasMaterialmenteErradas: '0/12', eliminatorias: 'nenhuma', notas: 'R1 87,5 · R2 85 · R3 87,5 · R4 88 · R5 88 · R6 84,5' }, aceite: undefined }
    ]
    for (const r of rodadas) {
      const imp = importarFichasRevisor({ rodada: r.rodada, dirPacote: r.dir, amostras: path.resolve(`${base}/${r.cenario}`) })
      const ag = agregar(imp.conferencias, imp.evidencias, imp.conferencias.reduce((n, c) => n + (c.problemas.some((p) => p.startsWith('eliminatórias')) ? 1 : 0), 0))
      const rel = pac.lerDoPacote(r.relatorio, r.dir)
      let sup = null
      if (r.suplemento) {
        const t = pac.lerDoPacote(r.suplemento, r.dir)
        const j = JSON.parse(t.texto) as { porRevisao: Record<string, { aceiteIntegralEstrito: boolean | null }> }
        const vals = Object.values(j.porRevisao).filter((x) => x.aceiteIntegralEstrito !== null)
        sup = { arquivo: `server/estudos/lab/r3/${path.basename(r.dir)}/${r.suplemento}`, sha256: t.sha256, aceiteIntegralEstrito: { aceitos: vals.filter((x) => x.aceiteIntegralEstrito).length, de: vals.length } }
      }
      const arq = registrarAvaliacaoR3B({ rodada: r.rodada, cenario: r.cenario, conferencias: imp.conferencias, agregado: ag, relatorio: { arquivo: `server/estudos/lab/r3/${path.basename(r.dir)}/${r.relatorio}`, texto: rel.texto, sha256: rel.sha256 }, suplemento: sup, declaradoNaMensagem: r.declarado, aceiteIntegralEstritoDeclarado: r.aceite, conclusoesRegistradas: conclusoes })
      console.log(`\n== ${r.rodada}`)
      for (const c of imp.conferencias) console.log(`${c.problemas.length ? '⚠' : '✅'} ${c.revisao} ${c.variante} ${c.amostra} ${c.condicao} · total ${c.total.declarado} (calc ${c.total.calculado}) · ${c.achados.adjudicados}/${c.achados.naRevisao} adjudicados · evid ${c.evidencias.ok}/${c.evidencias.total} · ${JSON.stringify(c.contagem)}${c.problemas.length ? `\n   - ${c.problemas.join('\n   - ')}` : ''}`)
      console.log(JSON.stringify(ag))
      if (sup) console.log(`aceite estrito (suplemento): ${sup.aceiteIntegralEstrito.aceitos}/${sup.aceiteIntegralEstrito.de}`)
      console.log(path.relative(process.cwd(), arq))
    }
    return
  }

  if (sub === 'importar-v11') {
    // Avaliação externa do experimento V1 × V1.1 (Terraform): pacote com SHA256SUMS, quatro fichas e relatório
    const pac = await import('./pacote')
    const p = pac.importarPacote(path.resolve(exigir('origem')), pac.DIR_PACOTE_R3_V11_AVALIACAO, pac.gravarTextos)
    console.log(`pacote: ${p.arquivos.filter((x) => x.ok).length}/${p.arquivos.length} conferidos · espelho em ${path.relative(process.cwd(), p.dir)}`)
    const { importarFichasV11, registrarAvaliacaoV11 } = await import('./fichasV11')
    const rodada = exigir('rodada')
    const r = importarFichasV11(rodada, pastaRodada(rodada))
    for (const c of r.conferencias)
      console.log(
        `${c.problemas.length ? '⚠' : '✅'} ${c.amostra} · ${c.rubrica.execucao} · total ${c.rubrica.total.declarado} (calc ${c.rubrica.total.calculado}) · evidências ${c.rubrica.evidencias.length} · âncoras ${c.rubrica.matriz.porStatus.suficiente ?? 0}/${c.rubrica.matriz.itens} · papéis ${JSON.stringify(c.unidades.porPapel)} · trechos unidades ${c.unidades.trechos.ok}/${c.unidades.trechos.total} rastreio ${c.rastreio.trechos.ok}/${c.rastreio.trechos.total} handoff ${c.handoff.trechos.ok}/${c.handoff.trechos.total} · métricas ${JSON.stringify(c.metricas.conferem)}${c.problemas.length ? `\n   - ${c.problemas.join('\n   - ')}` : ''}`
      )
    for (const t of r.tabela) console.log(`tabela ${t.linha.amostra}: ${t.divergencias.length ? t.divergencias.join('; ') : 'confere com ficha e currículo'}`)
    const ext = registrarAvaliacaoV11(rodada, r.conferencias, {
      declaradoNaMensagem: { A: 80, B: 81.5, C: 87, D: 88 },
      substituicao: 'SUBSTITUÍDA pela mensagem de 2026-11-28 ("Simplificação dos benchmarks e transição para integração"): a bateria de quatro chamadas descrita aqui não roda; no lugar dela, três currículos V1.1 (plano r3-viabilidade). As avaliações e resultados anteriores continuam válidos.',
      conclusoes: [
        'O V1.1 apresentou melhora real de granularidade e roteamento nos dois motores (astra 80 → 87, sol 81,5 → 88), sem perda material de cobertura; não é só troca de rótulos.',
        'As lacunas de nuvem concreta e ecossistema permanecem registradas (suficiente = false nas quatro fichas).',
        'Candidatos provisórios para os próximos experimentos (escolhas experimentais, não configuração de produção): Curriculum Architect V1.1 · sol custom medium (astra como alternativa, sobretudo em objetivos de escopo curto); Lesson Author V1 · astra custom medium; Practice Designer V1 · sol custom medium; Curriculum Reviewer V1 · sol custom medium.',
        'Não buscar diferenças marginais de pontuação entre motores. A próxima bateria de quatro chamadas do pacote foi substituída pelo plano r3-viabilidade (três currículos, um por cenário).'
      ]
    })
    console.log(`${path.relative(process.cwd(), r.arquivo)}\n${path.relative(process.cwd(), ext)}`)
    return
  }

  if (sub === 'importar-viabilidade') {
    // Avaliação da bateria de viabilidade + revisão técnica da integração + prompts/contratos novos (um pacote com SHA256SUMS)
    const pac = await import('./pacote')
    const p = pac.importarPacote(path.resolve(exigir('origem')), pac.DIR_PACOTE_VIABILIDADE, pac.gravarTextos)
    console.log(`pacote: ${p.arquivos.filter((x) => x.ok).length}/${p.arquivos.length} conferidos · espelho em ${path.relative(process.cwd(), p.dir)}`)
    const { importarFichasViabilidade, registrarAvaliacaoViabilidade } = await import('./fichasViabilidade')
    const rodada = exigir('rodada')
    const r = importarFichasViabilidade(rodada, pastaRodada(rodada))
    for (const c of r.conferencias)
      console.log(
        `${c.problemas.length ? '⚠' : '✅'} ${c.amostra} · ${c.cenario} · total ${c.rubrica.total.declarado} (calc ${c.rubrica.total.calculado}, relatório ${c.totalNoRelatorio}) · evidências ${c.rubrica.evidencias.length} · âncoras ${c.rubrica.matriz.porStatus.suficiente ?? 0}/${c.rubrica.matriz.itens} · trechos unidades ${c.unidades.trechos.ok}/${c.unidades.trechos.total} rastreio ${c.rastreio.trechos.ok}/${c.rastreio.trechos.total} handoff ${c.handoff.trechos.ok}/${c.handoff.trechos.total} · foco ${c.foco.respondidas}/${c.foco.total} (evid ${c.foco.evidencias.ok}/${c.foco.evidencias.total}) · métricas ${JSON.stringify(c.metricas.conferem)}${c.problemas.length ? `\n   - ${c.problemas.join('\n   - ')}` : ''}`
      )
    const ext = registrarAvaliacaoViabilidade(rodada, r.conferencias, {
      declaradoNaMensagem: { A: 86.5, B: 91.5, C: 89 },
      conclusoes: [
        'As três atingem a meta preliminar (85), sem eliminatória confirmada: mandarim · sol 86,5; escopo curto · astra 91,5; backend de jogos · sol 89,0. Avaliação externa assistida por IA, sem aprovação humana independente.',
        'Curriculum Architect V1.1 liberado como candidato para integração opt-in. Avaliação isolada do Architect encerrada: sem novas comparações V1 × V1.1, sem sistemas distribuídos, sem V1.2, sem repetir benchmarks do Reviewer.',
        'Lacunas pontuais (ex.: ponte de números antes de U05 e dependências de U10/U11 em mandarim) viram propostas, não alterações aplicadas. Nuvem e ecossistema do Terraform especialista continuam pendentes.'
      ]
    })
    console.log(`${path.relative(process.cwd(), r.arquivo)}\n${path.relative(process.cwd(), ext)}`)
    return
  }

  if (sub === 'conferir') {
    const r = conferirPacote()
    let erros = 0
    for (const a of r.arquivos) {
      if (!a.ok) erros++
      console.log(`${a.ok ? '✅' : '❌'} ${a.arquivo} ${a.obtido?.slice(0, 12) ?? '(ausente)'}`)
    }
    if (r.extras.length) {
      erros++
      console.log(`❌ arquivos fora do SHA256SUMS: ${r.extras.join(', ')}`)
    }
    for (const op of ['curriculum-architect', 'curriculum-reviewer'] as const) {
      const t = carregarTemplateR3(op)
      console.log(`✅ ${t.arquivo}: ${t.meta.id} ${t.meta.version} · variáveis ${t.variaveis.join(', ')}`)
    }
    for (const c of CENARIOS_R3) {
      try {
        const m = montarPromptR3('curriculum-architect', c)
        console.log(`✅ ${c}: prompt ${m.prompt.length} caracteres · sha ${(await import('../prompts')).hash(m.prompt)} · escapes ${m.escapes}`)
      } catch (e) {
        erros++
        console.log(`❌ ${c}: ${(e as Error).message}`)
      }
    }
    process.exitCode = erros ? 1 : 0
    return
  }

  if (sub === 'rodar') {
    const nome = exigir('plano')
    const p = PLANOS_R3[nome]
    if (!p) throw new Error(`Plano R3 desconhecido: ${nome}. Disponíveis: ${Object.keys(PLANOS_R3).join(', ')}`)
    const filtro = s('variante')?.split(',').map((x) => x.trim()).filter(Boolean)
    if (p.aguardaSelecao && !filtro?.length) throw new Error(`O plano ${nome} aguarda: ${p.aguardaSelecao}. Informe --variante explicitamente.`)
    if (nome === 'r3a2' && !o.liberada) throw new Error(`A R3A2 está preparada mas não liberada (${p.aguardaSelecao}). Quando for decidido rodar: --liberada.`)
    const variantes = (filtro?.length ? filtro : p.variantes).map(varianteR3)
    for (const v of variantes) if (v.comparadorPosterior && !filtro?.includes(v.id)) throw new Error(`${v.id} é comparador posterior: só com --variante explícita.`)
    const cenarios = s('cenario') ? [s('cenario')!] : p.cenarios
    for (const c of cenarios) if (!p.cenarios.includes(c)) throw new Error(`Cenário ${c} fora do plano ${nome} (${p.cenarios.join(', ')}).`)
    const rodada = s('rodada') ?? `${hoje()}-${nome}`
    let amostras: { id: string; texto: string }[] | null = null
    if (p.operacao === 'curriculum-reviewer') {
      const { exigirRevisaoExterna, lerEntradas } = await import('./mutacoes')
      const dir = path.resolve(exigir('amostras'))
      const plano = exigirRevisaoExterna(dir)
      if (cenarios.length !== 1 || cenarios[0] !== plano.cenario) throw new Error(`As amostras são do cenário ${plano.cenario}: use --cenario ${plano.cenario}.`)
      amostras = lerEntradas(dir)
    }
    // Plano por combinações (uma variante por cenário): pares explícitos, sem produto cenário × variante
    const pares = p.combinacoes ? p.combinacoes.filter((x) => cenarios.includes(x.cenario) && (!filtro?.length || filtro.includes(x.variante))).map((x) => ({ c: x.cenario, vs: [varianteR3(x.variante)] })) : cenarios.map((c) => ({ c, vs: variantes }))
    for (const { c, vs } of pares) {
      for (const v of vs) {
        for (const a of amostras ?? [null]) {
          console.log(`→ ${c} · ${p.operacao} · ${v.id}${a ? ` · ${a.id}` : ''}${o.seco ? ' (seco)' : ''}…`)
          const r = await executarR3(p.operacao, { rodada, cenario: c, variante: v, seco: !!o.seco, sobrescrever: !!o.sobrescrever, amostra: a })
          const k = r.contrato
          console.log(
            `  ${r.reg.status}${r.reg.erro ? `: ${r.reg.erro}` : ''} · ${r.reg.metricas.duracaoMs ?? '—'} ms · saída ${r.reg.metricas.tokensSaida ?? '—'} tokens` +
              (k ? ` · JSON ${k.json.valido ? 'válido' : 'INVÁLIDO'} · schema ${k.estrutura.ok ? 'ok' : `${k.estrutura.erros.length} erro(s)`} · semântica ${k.semantica ? `${k.semantica.erros} erro(s), ${k.semantica.avisos} aviso(s)` : '—'}` : '')
          )
        }
      }
    }
    console.log(`\nrodada: ${path.relative(process.cwd(), pastaRodada(rodada))}`)
    return
  }

  if (sub === 'mutar') {
    const { gerarAmostras } = await import('./mutacoes')
    const ref = fs.readFileSync(path.resolve(exigir('referencia')), 'utf8')
    const plano = JSON.parse(fs.readFileSync(path.resolve(exigir('plano')), 'utf8'))
    const r = gerarAmostras(ref, plano, path.resolve(exigir('saida')), s('semente'))
    console.log(`${r.amostras} amostras (controle + mutantes) em ${path.relative(process.cwd(), r.dir)} · gabarito separado em gabarito/`)
    return
  }

  if (sub === 'exportar-v11') {
    const { exportarV11, condicoesV11 } = await import('./exportarV11')
    const notas = s('notas') ? fs.readFileSync(path.resolve(s('notas')!), 'utf8') : null
    const r = exportarV11(exigir('rodada'), { notas })
    console.log(`condições: ${path.relative(process.cwd(), condicoesV11(exigir('rodada')))}`)
    console.log(`identificado: ${path.relative(process.cwd(), r.identificado)}\ncego: ${path.relative(process.cwd(), r.cego)}\nchave (fora do cego): ${path.relative(process.cwd(), r.chave)}`)
    return
  }

  if (sub === 'exportar-viabilidade') {
    const { exportarViabilidade, condicoesViabilidade } = await import('./exportarViabilidade')
    const notas = s('notas') ? fs.readFileSync(path.resolve(s('notas')!), 'utf8') : null
    const r = exportarViabilidade(exigir('rodada'), { notas })
    console.log(`condições: ${path.relative(process.cwd(), condicoesViabilidade(exigir('rodada')))}`)
    console.log(`identificado: ${path.relative(process.cwd(), r.identificado)}\ncego: ${path.relative(process.cwd(), r.cego)}\nchave (fora do cego): ${path.relative(process.cwd(), r.chave)}`)
    return
  }

  if (sub === 'exportar-r3b') {
    const { exportarR3B, condicoesR3B } = await import('./exportarR3B')
    const notas = s('notas') ? fs.readFileSync(path.resolve(s('notas')!), 'utf8') : null
    const r = exportarR3B(exigir('rodada'), { amostras: exigir('amostras'), notas })
    console.log(`condições: ${path.relative(process.cwd(), condicoesR3B(exigir('rodada'), exigir('amostras')))}`)
    console.log(`identificado: ${path.relative(process.cwd(), r.identificado)}\ncego: ${path.relative(process.cwd(), r.cego)}\nchave (fora do cego): ${path.relative(process.cwd(), r.chave)}`)
    return
  }

  if (sub === 'exportar') {
    const { exportarR3 } = await import('./exportar')
    const notas = s('notas') ? fs.readFileSync(path.resolve(s('notas')!), 'utf8') : null
    const r = exportarR3(exigir('rodada'), { notas, legado: !o['sem-legado'] })
    console.log(`condições: ${path.relative(process.cwd(), (await import('./exportar')).condicoesR3(exigir('rodada')))}`)
    console.log(`identificado: ${path.relative(process.cwd(), r.identificado)}\ncego: ${path.relative(process.cwd(), r.cego)}\nchave (fora do cego): ${path.relative(process.cwd(), r.chave)}`)
    return
  }

  throw new Error(`Comando R3 desconhecido: ${sub}\n\n${AJUDA_R3}`)
}
