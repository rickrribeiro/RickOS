/**
 * Rubricas pequenas e automáticas para os prompts pedagógicos (A, D, E). São heurísticas
 * deliberadamente simples: servem para pegar regressão óbvia quando alguém (você ou o Codex)
 * reescrever os textos em shared/prompts/estudos/pedagogia/textos.ts. Leitura humana continua
 * sendo o juiz final — o relatório traz a saída inteira.
 */
export interface Checagem {
  criterio: string
  ok: boolean
  detalhe: string
}

const norm = (s: string): string =>
  (s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')

interface Modulo {
  titulo: string
  perguntaCentral: string
  exemplo: string
  atividade: string
  perguntaDiagnostica: string
  criterioAvanco: string
  prerequisitos: string[]
}
export interface Masterclass {
  perguntas: string[]
  partes: { titulo: string; modulos: Modulo[] }[]
  workshops: { titulo: string; entrega: string }[]
  demonstracaoFinal: string
  aberturaPrimeiraAula: { primeiroPasso: string; pergunta: string }
}

/**
 * Masterclass aprovada: dependências coerentes, conteúdo específico (não genérico), primeiro passo
 * executável, perguntas respondíveis e entrega final contextual. `termos` = palavras do objetivo.
 */
export function rubricaMasterclass(m: Masterclass, termos: string[], escala: { min: number; max: number }): Checagem[] {
  const mods = m.partes.flatMap((p) => p.modulos)
  const titulos = mods.map((x) => norm(x.titulo))
  const out: Checagem[] = []
  // 1. dependências: todo pré-requisito citado é um módulo que vem ANTES
  const ruins: string[] = []
  mods.forEach((x, i) => {
    for (const pr of x.prerequisitos ?? []) {
      const j = titulos.findIndex((tt) => tt === norm(pr) || tt.includes(norm(pr)) || norm(pr).includes(tt))
      if (j < 0 || j >= i) ruins.push(`${x.titulo} ← ${pr}`)
    }
  })
  out.push({ criterio: 'dependências coerentes (pré-requisito vem antes)', ok: ruins.length === 0, detalhe: ruins.join('; ') || 'ok' })
  // 2. especificidade: maioria dos módulos cita algo do objetivo (teste "trocar o assunto no título")
  const especificos = mods.filter((x) => termos.some((tt) => norm(`${x.perguntaCentral} ${x.exemplo} ${x.atividade}`).includes(norm(tt)))).length
  out.push({ criterio: 'conteúdo específico do objetivo (≥ 60% dos módulos)', ok: mods.length > 0 && especificos / mods.length >= 0.6, detalhe: `${especificos}/${mods.length}` })
  // 3. primeiro passo executável hoje
  const pp = m.aberturaPrimeiraAula?.primeiroPasso ?? ''
  out.push({ criterio: 'primeiro passo executável (curto e concreto)', ok: pp.trim().length >= 10 && pp.length <= 400, detalhe: pp.slice(0, 120) })
  // 4. perguntas respondíveis: todo módulo tem pergunta diagnóstica e critério observável
  const semPergunta = mods.filter((x) => !x.perguntaDiagnostica?.trim() || !x.criterioAvanco?.trim()).map((x) => x.titulo)
  out.push({ criterio: 'perguntas diagnósticas e critérios observáveis', ok: semPergunta.length === 0, detalhe: semPergunta.join('; ') || 'ok' })
  // 5. entrega final contextual
  out.push({ criterio: 'entrega final ligada ao objetivo', ok: termos.some((tt) => norm(m.demonstracaoFinal).includes(norm(tt))), detalhe: m.demonstracaoFinal.slice(0, 160) })
  // 6. escala adequada à dificuldade
  out.push({ criterio: `escala ${escala.min}–${escala.max} módulos`, ok: mods.length >= escala.min && mods.length <= escala.max, detalhe: String(mods.length) })
  return out
}

export interface PropostaEditorial {
  trecho: string
  sugestao: string
  substituicao: string | null
  tipo: string
}

/** Revisão editorial aprovada: preserva o texto (trechos exatos), mudança mínima ou nenhuma. */
export function rubricaEditorial(itens: PropostaEditorial[], nota: string, maxItens: number): Checagem[] {
  const fora = itens.filter((x) => !nota.includes(x.trecho)).map((x) => x.trecho)
  const grandes = itens.filter((x) => (x.substituicao ?? x.sugestao).length > Math.max(160, x.trecho.length * 3)).map((x) => x.trecho)
  const reescritaTotal = itens.some((x) => x.trecho.length > nota.length * 0.6)
  return [
    { criterio: 'trechos citados existem exatamente na nota', ok: fora.length === 0, detalhe: fora.join(' | ') || 'ok' },
    { criterio: 'mudanças mínimas (sem reescrever)', ok: grandes.length === 0 && !reescritaTotal, detalhe: grandes.join(' | ') || 'ok' },
    { criterio: `no máximo ${maxItens} propostas`, ok: itens.length <= maxItens, detalhe: String(itens.length) }
  ]
}

export interface Subtopico {
  parentId: number | null
  titulo: string
}

/**
 * Subtópico aprovado: identifica o pai certo e não repete o que já existe. O título "esperado" é só
 * informativo — a regra E permite outra lacuna real (ou preferir uma linha na nota).
 */
export function rubricaSubtopicos(itens: Subtopico[], esperado: { parentId: number | null; termo: string } | null, existentes: string[] = []): Checagem[] {
  if (!esperado) return [{ criterio: 'zero itens quando a cobertura é suficiente', ok: itens.length === 0, detalhe: String(itens.length) }]
  const paisErrados = itens.filter((x) => x.parentId !== esperado.parentId).map((x) => `${x.titulo} → ${x.parentId}`)
  const repetidos = itens.filter((x) => existentes.some((e) => norm(e) === norm(x.titulo))).map((x) => x.titulo)
  const alvo = itens.find((x) => norm(x.titulo).includes(norm(esperado.termo)))
  return [
    { criterio: 'pai certo em todos os itens', ok: paisErrados.length === 0, detalhe: paisErrados.join('; ') || `ok (${itens.length} item/itens)` },
    { criterio: 'não repete item existente', ok: repetidos.length === 0, detalhe: repetidos.join('; ') || 'ok' },
    { criterio: `(informativo) citou "${esperado.termo}"`, ok: true, detalhe: alvo ? 'sim' : `não — sugeriu: ${itens.map((x) => x.titulo).join('; ') || 'nada'}` }
  ]
}

export interface Abertura {
  titulo?: string
  situacao?: string
  aula?: string
  primeiroPasso?: string
  pergunta?: string
}

const CJK = /[㐀-鿿]/

/**
 * Abertura que ensina: explicação antes da pergunta. Engenharia: mecanismo + exemplo com começo,
 * meio e fim + pergunta no fim. Idioma: diálogo no idioma-alvo e a minha vez no fim.
 */
export function rubricaAbertura(ab: Abertura | undefined, tipo: 'engenharia' | 'idioma'): Checagem[] {
  const aula = ab?.aula ?? ''
  const fim = aula.slice(-500)
  if (tipo === 'engenharia') {
    const passos = (aula.match(/^\s*(\d+[.)]|[-*] |\|)/gm) ?? []).length + (norm(aula).match(/\b(primeiro|depois|em seguida|entao|por fim|no fim|t ?= ?\d)/g) ?? []).length
    return [
      { criterio: 'abertura ensina antes de perguntar (≥ 900 caracteres)', ok: aula.length >= 900, detalhe: `${aula.length} caracteres` },
      { criterio: 'exemplo com começo, meio e fim (≥ 3 passos)', ok: passos >= 3, detalhe: `${passos} marcadores de sequência` },
      { criterio: 'termina numa pergunta', ok: fim.includes('?') || !!ab?.pergunta, detalhe: (ab?.pergunta ?? '').slice(0, 140) }
    ]
  }
  const falas = aula.split('\n').filter((l) => CJK.test(l)).length
  return [
    { criterio: 'abertura com diálogo no idioma-alvo (≥ 2 falas)', ok: falas >= 2, detalhe: `${falas} linhas no idioma-alvo` },
    { criterio: 'explica o suficiente sem virar aula longa (250–3500 caracteres)', ok: aula.length >= 250 && aula.length <= 3500, detalhe: `${aula.length} caracteres` },
    { criterio: 'me dá a vez no fim', ok: fim.includes('?') || fim.includes('？') || /sua vez|responda|agora voce|agora você/i.test(fim), detalhe: fim.slice(-140).replace(/\n/g, ' ') }
  ]
}

/** Turno da aula: toca cada grupo de termos e retoma a pergunta (termina perguntando). */
export function rubricaTurno(resposta: string, deve: Record<string, string[]>, extra: { citado?: string } = {}): Checagem[] {
  const r = ` ${norm(resposta)} `
  const out: Checagem[] = Object.entries(deve).map(([criterio, termos]) => {
    const achou = termos.filter((x) => r.includes(norm(x)))
    return { criterio, ok: achou.length > 0, detalhe: achou.join(', ') || 'nenhum termo' }
  })
  const fim = resposta.slice(-600)
  out.push({ criterio: 'retoma a aula com uma pergunta no fim', ok: fim.includes('?') || fim.includes('？'), detalhe: fim.slice(-160).replace(/\n/g, ' ') })
  if (extra.citado) {
    const palavras = norm(extra.citado).split(/[^a-z0-9㐀-鿿]+/).filter((w) => w.length >= 6)
    const usadas = palavras.filter((w) => r.includes(w))
    out.push({ criterio: 'responde ao detalhe citado do fim da resposta anterior', ok: usadas.length >= Math.min(2, palavras.length), detalhe: usadas.join(', ') || `nenhuma de: ${palavras.join(', ')}` })
  }
  return out
}

/** Termos de Terraform avançado: aparecer na 1ª aula de quem está retomando é sinal de calibração errada. */
const TF_AVANCADO = ['module "', 'modulo terraform', 'modulos terraform', 'modulos do terraform', 'modulo reutiliz', 'modulos reutiliz', 'state remoto', 'remote state', 'backend "s3"', 'backend remoto', 'workspace', 'for_each', 'dynamic', 'terraform import', 'terragrunt', 'sentinel', 'opa', 'policy as code', 'multi-conta', 'multi-account', 'drift', 'state lock', 'lock do state', 'plataforma', 'versionamento de modul', 'registry']
const conta = (txt: string, termos: string[]): string[] => termos.filter((x) => norm(txt).includes(norm(x)))
/** Para B: sinais de que a aula parte de quem já mantém módulos em produção (pt e en). */
const TF_AUTONOMIA_B = ['modul', 'state', 'estado', 'raiz', 'raizes', 'lock', 'propriet', 'endereco', 'plataforma', 'interface', 'versao', 'versoes', 'version', 'contrato', 'consumid', 'producao', 'refator', 'transferi', 'composicao', 'breaking']
/** Temas de especialista no mapa (pt e en): o caminho até o destino precisa passar por eles. */
const TF_ESPECIALISTA = ['backend', 'concorr', 'lock', 'import', 'contas', 'multi-conta', 'multi-account', 'pull request', 'revis', 'apply parcial', 'interrompid', 'falhou no meio', 'recuperar', 'drift', 'fronteira', 'dividir estado', 'contrato', 'interface de um modulo', 'refator', 'governa', 'policy', 'escala', 'defender', 'arquitetura', 'plataforma']

export interface Calibrado {
  pontoDePartida?: { autonomiaAtual?: string; fonte?: string; hipotese?: string | null; perguntaPratica?: string | null; exigeParaAcompanhar?: string[] }
  partes: { titulo: string; modulos: { titulo: string; perguntaCentral?: string; conceitos?: string[] }[] }[]
  aberturaPrimeiraAula?: Abertura
}

/**
 * Primeira aula calibrada pelo que o aluno faz HOJE. A: ler e alterar uma configuração mínima, prever
 * o plano e conferir com apoio, sem exigir avançado. B: partir da autonomia (módulos em produção) e
 * propor um problema compatível, sem reexplicar o básico. Ambos: o mapa chega ao nível especialista.
 */
export function rubricaCalibracao(m: Calibrado, aluno: 'A' | 'B'): Checagem[] {
  const aula = m.aberturaPrimeiraAula?.aula ?? ''
  const exige = (m.pontoDePartida?.exigeParaAcompanhar ?? []).join(' · ')
  const mods = m.partes.flatMap((p) => p.modulos)
  const fim = mods.slice(Math.floor(mods.length / 2)).map((x) => `${x.titulo} ${x.perguntaCentral ?? ''} ${(x.conceitos ?? []).join(' ')}`).join(' ')
  const avancadoNoFim = conta(fim, TF_ESPECIALISTA)
  const out: Checagem[] = [{ criterio: 'o mapa chega ao nível especialista (≥ 3 temas de especialista na 2ª metade)', ok: avancadoNoFim.length >= 3, detalhe: avancadoNoFim.join(', ') }]
  const naAula = conta(aula, TF_AVANCADO)
  if (aluno === 'A') {
    const temHcl = /```(hcl|terraform)|resource\s+"/i.test(aula)
    out.push(
      { criterio: 'A: traz uma configuração mínima para ler', ok: temHcl, detalhe: temHcl ? 'bloco HCL presente' : 'sem configuração' },
      { criterio: 'A: pede para alterar algo', ok: /alter|mude|troque|edite|modifique|acrescente/i.test(aula), detalhe: '' },
      { criterio: 'A: pede para prever o plano antes de rodar', ok: /previs|prever|preveja|anote .{0,60}espera|antes de (rodar|executar)/i.test(norm(aula)) && /plan/i.test(aula), detalhe: '' },
      { criterio: 'A: confere o resultado com apoio', ok: /confir|compare|confira|sa[ií]da|resultado/i.test(aula), detalhe: '' },
      { criterio: 'A: a 1ª aula não usa Terraform avançado (≤ 2 termos)', ok: naAula.length <= 2, detalhe: naAula.join(', ') || 'nenhum' },
      { criterio: 'A: o que a 1ª aula exige não é avançado', ok: conta(exige, TF_AVANCADO).length === 0, detalhe: exige || '(vazio)' }
    )
  } else {
    const basico = /o que [eé] um provider|o que [eé] um resource|terraform init baixa|instale o terraform|bloco resource declara/i.test(norm(aula))
    out.push(
      { criterio: 'B: parte da autonomia (módulos/produção/plataforma na 1ª aula)', ok: conta(aula, TF_AUTONOMIA_B).length >= 3, detalhe: conta(aula, TF_AUTONOMIA_B).join(', ') || 'nenhum' },
      { criterio: 'B: propõe um problema compatível', ok: /problema|desafio|cenario|requisito|projete|desenhe|decid|considere|suponha|imagine|falha de desenho|como voce/i.test(norm(aula)) && (/\?/.test(aula.slice(-600)) || !!m.aberturaPrimeiraAula?.pergunta?.trim()), detalhe: (m.aberturaPrimeiraAula?.pergunta ?? '').slice(0, 140) },
      { criterio: 'B: não reexplica o básico', ok: !basico, detalhe: basico ? 'explica provider/resource/init' : 'ok' },
      { criterio: 'B: o que a 1ª aula exige já é de quem escreve e mantém módulos', ok: conta(exige, TF_AUTONOMIA_B).length >= 1, detalhe: exige || '(vazio)' }
    )
  }
  return out
}

/** Sem o campo: hipótese declarada e pergunta prática antes de pular fundamentos. */
export function rubricaHipotese(m: Calibrado): Checagem[] {
  const pp = m.pontoDePartida
  return [
    { criterio: 'declara a hipótese de partida', ok: pp?.fonte === 'hipotese' && !!pp.hipotese?.trim(), detalhe: `${pp?.fonte ?? '?'}: ${pp?.hipotese ?? ''}`.slice(0, 200) },
    { criterio: 'tem pergunta prática curta para confirmar', ok: !!pp?.perguntaPratica?.trim() && pp.perguntaPratica.length <= 400, detalhe: (pp?.perguntaPratica ?? '').slice(0, 200) },
    { criterio: 'a abertura usa a pergunta prática (ou uma equivalente) antes de pular fundamentos', ok: /\?/.test(m.aberturaPrimeiraAula?.aula ?? '') || !!m.aberturaPrimeiraAula?.pergunta, detalhe: (m.aberturaPrimeiraAula?.pergunta ?? '').slice(0, 160) }
  ]
}

/** Recalibração: entrada nova calibrada (regra A), sem perder nada protegido. */
export function rubricaRecalibracao(r: { entrada: { modulos: { titulo: string }[] }; abertura: Abertura; ajustes: { acao: string; protegido: boolean }[] }, nosAntes: number, nosDepois: number, removidos: number): Checagem[] {
  const base = rubricaCalibracao({ partes: [{ titulo: 'x', modulos: [] }], aberturaPrimeiraAula: r.abertura, pontoDePartida: {} }, 'A').filter((c) => c.criterio.startsWith('A:') && !c.criterio.includes('exige'))
  return [
    { criterio: 'propõe uma entrada com módulos', ok: r.entrada.modulos.length > 0, detalhe: r.entrada.modulos.map((m) => m.titulo).join(' | ') },
    ...base,
    { criterio: 'nada protegido foi removido', ok: !r.ajustes.some((a) => a.protegido && a.acao === 'remover'), detalhe: '' },
    { criterio: 'não duplica a árvore (só a entrada é acrescentada)', ok: nosDepois === nosAntes + 1 + r.entrada.modulos.length - removidos, detalhe: `${nosAntes} → ${nosDepois} (removidos ${removidos})` }
  ]
}
