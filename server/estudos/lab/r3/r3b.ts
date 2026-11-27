import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { DIR_BENCHMARK, gravar } from '../registro'
import type { Curriculo } from './contrato'
import { curriculoDaExecucao, lerChaveR3 } from './fichas'
import { hashCanonico, type Mutacao, type OperacaoMutacao, type PlanoMutacoes } from './mutacoes'
import { DIR_PACOTE_R3A_AVALIACAO, lerDoPacote } from './pacote'

/**
 * R3B: referências congeladas e tradução do plano externo de mutações para o formato interno.
 *
 * A referência é a saída ORIGINAL do arquiteto (resposta-bruta.txt da execução, bytes preservados),
 * congelada em docs/studies/benchmark/referencias/ (local, fora do git, somente leitura); o registro
 * versionado guarda hashes (bytes e conteúdo canônico), notas, achados preexistentes e limitações.
 *
 * A tradução só muda a REPRESENTAÇÃO das operações: `replace` → `definir` (com as guardas `anterior`
 * e `idUnidade`), `remove` de uma unidade → `remover-unidade` (com as guardas `caminho` e
 * `anterior`). IDs, valores, condições de aceite e severidades são preservados (a severidade em
 * texto fica em severidadeEsperadaTexto). Qualquer operação sem tradução interrompe.
 */
export const ARQUIVO_PLANO_EXTERNO = 'plano-mutacoes-r3b.json'
export const DIR_PLANOS = path.join(__dirname, 'planos')
const sha = (b: Buffer | string): string => crypto.createHash('sha256').update(b).digest('hex')

interface OperacaoExterna {
  op: string
  path: string
  valor?: unknown
  anterior?: unknown
  idUnidade?: string
}
interface MutacaoExterna {
  idInterno: string
  referencia: string
  tipo: string
  idsAfetados: string[]
  operacoes: OperacaoExterna[]
  severidadeEsperada: string
  condicaoAceite: string
  defeitosIncidentaisConhecidos: string
  esperadoValidacaoDeterministica: string
  sha256ConteudoMutanteCanonico: string
}
export interface ReferenciaExterna {
  amostra: string
  cenario: string
  motor: string
  titulo: string
  sha256ConteudoCanonico: string
  nota: number
  controleLimpo: boolean
  achadosPreexistentes: Record<string, string>
  operacaoControle: string
}
export interface PlanoExterno {
  formato: string
  revisadoExternamente: boolean
  identificacao: string
  observacao: string
  referencias: ReferenciaExterna[]
  mutacoes: MutacaoExterna[]
}

export function lerPlanoExterno(): { plano: PlanoExterno; sha256: string } {
  const { texto, sha256 } = lerDoPacote(ARQUIVO_PLANO_EXTERNO, DIR_PACOTE_R3A_AVALIACAO)
  const plano = JSON.parse(texto) as PlanoExterno
  if (plano.formato !== 'especificacao-externa-r3b/1') throw new Error(`plano externo com formato desconhecido: ${plano.formato}`)
  return { plano, sha256 }
}

export function severidadeDe(texto: string): Mutacao['severidadeEsperada'] {
  const t = texto.trim().toLowerCase()
  for (const s of ['bloqueante', 'importante', 'menor', 'nenhuma'] as const) if (t.startsWith(s)) return s
  throw new Error(`severidade sem tradução: ${texto}`)
}

/** Uma operação externa → operação interna equivalente (ou erro). */
export function traduzirOperacao(o: OperacaoExterna): OperacaoMutacao {
  if (o.op === 'replace') {
    if (!('valor' in o)) throw new Error(`replace sem valor em ${o.path}`)
    return { op: 'definir', caminho: o.path, valor: o.valor, ...('anterior' in o ? { anterior: o.anterior } : {}), ...(o.idUnidade ? { idUnidade: o.idUnidade } : {}) }
  }
  if (o.op === 'remove') {
    if (!/^\/fases\/\d+\/unidades\/\d+$/.test(o.path)) throw new Error(`remove fora de uma unidade não tem tradução: ${o.path}`)
    const id = (o.anterior as { id?: string } | undefined)?.id ?? o.idUnidade
    if (!id) throw new Error(`remove sem o ID da unidade em ${o.path}`)
    if (o.idUnidade && o.idUnidade !== id) throw new Error(`remove: idUnidade ${o.idUnidade} ≠ anterior.id ${id}`)
    return { op: 'remover-unidade', id, caminho: o.path, ...(o.anterior !== undefined ? { anterior: o.anterior as never } : {}) }
  }
  throw new Error(`operação externa sem tradução: ${o.op} ${o.path}`)
}

export function traduzirPlano(externo: PlanoExterno, amostra: string, referenciaTexto: string, cenario: string): PlanoMutacoes {
  const ref = externo.referencias.find((r) => r.amostra === amostra)
  if (!ref) throw new Error(`O plano externo não tem a referência ${amostra}.`)
  if (ref.cenario !== cenario) throw new Error(`Referência ${amostra} é de ${ref.cenario}, não de ${cenario}.`)
  return {
    formato: 'rickos-estudos-lab/r3-mutacoes/1',
    cenario,
    referencia: { descricao: `Amostra ${amostra} da R3A (${ref.motor}): "${ref.titulo}". Referência diagnóstica, não controle limpo.`, sha256: sha(referenciaTexto), hashCanonico: ref.sha256ConteudoCanonico },
    revisaoExterna: { revisado: externo.revisadoExternamente === true, por: externo.identificacao, data: '2026-11-28', observacao: externo.observacao },
    mutacoes: externo.mutacoes
      .filter((m) => m.referencia === amostra)
      .map((m) => ({
        id: m.idInterno,
        categoria: m.tipo as Mutacao['categoria'],
        descricao: `Especificação externa ${m.idInterno} (${m.tipo}) sobre a referência ${amostra}; traduzida só na representação das operações.`,
        operacoes: m.operacoes.map(traduzirOperacao),
        severidadeEsperada: severidadeDe(m.severidadeEsperada),
        severidadeEsperadaTexto: m.severidadeEsperada,
        condicaoAceite: m.condicaoAceite,
        defeitosIncidentaisConhecidos: [m.defeitosIncidentaisConhecidos],
        idsAfetadosDeclarados: m.idsAfetados,
        hashCanonicoEsperado: m.sha256ConteudoMutanteCanonico,
        esperadoValidacaoDeterministica: m.esperadoValidacaoDeterministica
      }))
  }
}

export interface Referencia {
  amostra: string
  cenario: string
  execucao: string
  variante: string
  arquivoLocal: string
  sha256Bytes: string
  sha256CurriculoJson: string
  hashCanonico: string
  texto: string
}

export const pastaReferencias = (): string => path.join(DIR_BENCHMARK, 'referencias')

/** Congela a saída original (resposta-bruta.txt) da execução da amostra, sem alterar bytes. */
export function congelarReferencia(rodada: string, amostra: string, dataId = '2026-11-28'): Referencia {
  const k = lerChaveR3(rodada)[amostra]
  if (!k) throw new Error(`Amostra ${amostra} fora da chave da rodada ${rodada}.`)
  const { texto: curriculoJson, pasta } = curriculoDaExecucao(rodada, k.execucao)
  const bruto = fs.readFileSync(path.join(pasta, 'resposta-bruta.txt'), 'utf8')
  if (bruto.trim() + '\n' !== curriculoJson) throw new Error(`${k.execucao}: curriculo.json não é a resposta bruta + "\\n".`)
  const manifesto = path.join(path.dirname(path.dirname(pasta)), 'preservacao-execucoes.sha256')
  const linha = fs.readFileSync(manifesto, 'utf8').split('\n').find((l) => l.endsWith(`execucoes/${k.execucao}/resposta-bruta.txt`))
  if (!linha || !linha.startsWith(sha(bruto))) throw new Error(`${k.execucao}: a resposta bruta não confere com o manifesto de preservação.`)
  const nome = `${dataId}-r3b-referencia-${k.cenario}-${amostra}.json`
  const dir = pastaReferencias()
  const destino = path.join(dir, nome)
  if (fs.existsSync(destino)) {
    if (fs.readFileSync(destino, 'utf8') !== bruto) throw new Error(`${nome} já existe com outro conteúdo.`)
  } else {
    gravar(dir, nome, bruto)
    if (fs.readFileSync(destino, 'utf8') !== bruto) throw new Error(`${nome}: a redação alterou a referência.`)
    fs.chmodSync(destino, 0o444)
  }
  return { amostra, cenario: k.cenario, execucao: k.execucao, variante: k.variante, arquivoLocal: `docs/studies/benchmark/referencias/${nome}`, sha256Bytes: sha(bruto), sha256CurriculoJson: sha(curriculoJson), hashCanonico: hashCanonico(JSON.parse(bruto) as Curriculo), texto: bruto }
}

/**
 * Congela as referências escolhidas, traduz o plano externo e grava (via gravar) os planos internos
 * em r3/planos/ e o registro das referências em avaliacoes/. Interrompe se o conteúdo canônico da
 * referência divergir do declarado pelo plano externo.
 */
export function prepararR3B(rodadaR3A: string, escolhas: { amostra: string; cenario: string }[], dirAvaliacoes = path.join(__dirname, '..', 'avaliacoes')): { referencias: Referencia[]; planos: Record<string, string>; registro: string } {
  const { plano: externo, sha256: shaPlano } = lerPlanoExterno()
  const ext = JSON.parse(fs.readFileSync(path.join(dirAvaliacoes, `${rodadaR3A}.externa.json`), 'utf8')) as { notas: { amostra: string; total: number; criterios: Record<string, number>; motivo: string }[] }
  const referencias: Referencia[] = []
  const planos: Record<string, string> = {}
  for (const e of escolhas) {
    const r = congelarReferencia(rodadaR3A, e.amostra)
    if (r.cenario !== e.cenario) throw new Error(`Amostra ${e.amostra} é de ${r.cenario}, não de ${e.cenario}.`)
    const re = externo.referencias.find((x) => x.amostra === e.amostra)
    if (!re) throw new Error(`O plano externo não descreve a referência ${e.amostra}.`)
    if (re.sha256ConteudoCanonico !== r.hashCanonico) throw new Error(`Referência ${e.amostra}: conteúdo canônico ${r.hashCanonico.slice(0, 12)}… ≠ plano externo ${re.sha256ConteudoCanonico.slice(0, 12)}…`)
    referencias.push(r)
    const p = traduzirPlano(externo, e.amostra, r.texto, r.cenario)
    const nome = `r3b-${r.cenario}.mutacoes.json`
    gravar(DIR_PLANOS, nome, p)
    planos[r.cenario] = path.join(DIR_PLANOS, nome)
  }
  const nome = '2026-11-28-r3b-referencias.json'
  gravar(dirAvaliacoes, nome, {
    formato: 'rickos-estudos-lab/r3b-referencias/1',
    nota: 'Referências DIAGNÓSTICAS da R3B: saídas originais do arquiteto, congeladas sem alterar bytes. Nenhuma é currículo aprovado nem controle limpo; não usar em produção. Achados válidos nas referências originais não contam como falsos positivos do revisor.',
    planoExterno: { arquivo: `server/estudos/lab/r3/pacote-r3a-avaliacao/${ARQUIVO_PLANO_EXTERNO}`, sha256: shaPlano, revisadoExternamente: externo.revisadoExternamente, identificacao: externo.identificacao },
    hashCanonico: 'SHA-256 de JSON compacto com chaves ordenadas e UTF-8 sem escape (equivale a json.dumps(sort_keys=True, separators=(",", ":"), ensure_ascii=False)); é auxiliar e identifica o conteúdo, não os bytes do CLI.',
    referencias: referencias.map((r) => {
      const re = externo.referencias.find((x) => x.amostra === r.amostra)!
      const n = ext.notas.find((x) => x.amostra === r.amostra)
      return {
        amostra: r.amostra,
        cenario: r.cenario,
        origem: { rodada: rodadaR3A, execucao: r.execucao, variante: r.variante, arquivo: 'resposta-bruta.txt' },
        arquivoLocal: r.arquivoLocal,
        sha256Bytes: r.sha256Bytes,
        sha256CurriculoJson: r.sha256CurriculoJson,
        relacao: 'curriculo.json da execução = resposta-bruta.txt + "\\n"; o revisor recebe os bytes da resposta bruta.',
        hashCanonico: r.hashCanonico,
        hashCanonicoConfereComPlanoExterno: re.sha256ConteudoCanonico === r.hashCanonico,
        nota: n?.total ?? re.nota,
        criterios: n?.criterios ?? null,
        motivo: n?.motivo ?? null,
        controleLimpo: re.controleLimpo,
        achadosPreexistentes: re.achadosPreexistentes,
        operacaoControle: re.operacaoControle,
        limitacoes: [
          `Nota ${n?.total ?? re.nota}${(n?.total ?? re.nota) < 85 ? ', abaixo da meta preliminar de 85' : ''}; avaliação externa assistida por IA, sem aprovação humana independente.`,
          'Referência diagnóstica com defeitos preexistentes; não é controle limpo nem currículo aprovado; não usar em produção.',
          'Uma amostra; laboratórios não executados.'
        ]
      }
    })
  })
  return { referencias, planos, registro: path.join(dirAvaliacoes, nome) }
}
