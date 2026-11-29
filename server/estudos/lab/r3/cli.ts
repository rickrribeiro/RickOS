import fs from 'fs'
import path from 'path'
import { pastaRodada } from '../registro'
import { carregarTemplateR3, CENARIOS_R3, montarPromptR3 } from './montar'
import { conferirPacote, importarPacote } from './pacote'
import { executarR3, PLANOS_R3, varianteR3, VARIANTES_R3 } from './executar'

export const AJUDA_R3 = `R3 · Curriculum Engine — \`npm run estudos:lab -- r3 <comando>\`:
  importar-pacote --origem <pasta extraída>   confere o SHA256SUMS e espelha o pacote em server/estudos/lab/r3/pacote/
  conferir                                    hashes do espelho, templates, schemas e os 5 fixtures renderizados (sem IA)
  rodar --plano <plano> [--rodada nome] [--seco] [--cenario id] [--variante v1,v2] [--sobrescrever]
        r3a2: exige --variante com os finalistas escolhidos na avaliação da R3A
        r3b:  exige --amostras <pasta gerada por "r3 mutar"> com o plano revisado externamente
  importar-derivado --arquivo <prompt.md> [--diff <arquivo.diff>] --procedencia <texto> --mudanca <texto> [--versao v]
                                              registra uma versão derivada do Curriculum Architect (V1 intacto), conferindo o diff
  mutar --referencia <curriculo.json congelado> --plano <mutacoes.json> --saida <pasta> [--semente s]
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
