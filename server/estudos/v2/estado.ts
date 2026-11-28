/**
 * Learning State v2 — eventos append-only e PROJEÇÃO PURA por critério de domínio.
 *
 * Regras (revisão técnica, §2.6 de docs/studies/INTEGRACAO-LEARNING-ENGINE.md):
 *  - tentativa imutável ≠ avaliação versionada; correções e revogações são eventos novos;
 *  - leitura, conclusão manual, autoavaliação e hipóteses NUNCA promovem domínio;
 *  - uma avaliação demonstra só o critério avaliado, nunca a competência inteira por tabela;
 *  - evidência com apoio não prova autonomia; sem mídia avaliável = não verificável (não é erro);
 *  - a evidência vale para o critério com a MESMA identidade e o MESMO fingerprint: critério
 *    alterado não herda domínio;
 *  - erro posterior → requer-retomada, com o histórico preservado;
 *  - "N erros seguidos" é heurística configurável, que só gera SUGESTÃO.
 */
export type Condicao = 'independente' | 'com-apoio' | 'solucao-visivel'
export type ResultadoCriterio = 'atende' | 'parcial' | 'nao-atende' | 'nao-verificavel'
export type Modalidade = 'texto' | 'audio' | 'fala' | 'execucao' | 'observacao' | 'mista'
export type Execucao = 'observada' | 'simulada' | 'declarada' | 'nao-se-aplica'

export interface RefCriterio {
  uid: string
  fingerprint: string
}

export type PayloadEvento =
  | { tipo: 'artefato-aberto'; artefatoUid: string; unidadeUid: string; tipoArtefato: string }
  | { tipo: 'conclusao-manual'; unidadeUid: string; concluida: boolean }
  /** Pular uma unidade (ex.: diagnóstico opcional): não é conclusão, domínio nem falha; o último evento vale. */
  | { tipo: 'unidade-pulada'; unidadeUid: string; pulada: boolean }
  | { tipo: 'tentativa'; tentativaUid: string; artefatoUid: string; tarefaId: string; unidadeUid: string; criterios: RefCriterio[]; condicao: Condicao; modalidade: Modalidade; execucao: Execucao }
  | { tipo: 'avaliacao'; tentativaUid: string | null; criterio: RefCriterio; resultado: ResultadoCriterio; condicao: Condicao; avaliador: { tipo: 'ia' | 'humano'; versao: string }; evidencias: { artefatoId: string; trechoLiteral: string }[]; limites: string[]; artefatoUid?: string; tarefaId?: string; modalidade?: Modalidade }
  | { tipo: 'pista'; artefatoUid: string; tarefaId: string; origem: 'material' | 'tutor' }
  | { tipo: 'solucao-revelada'; artefatoUid: string; tarefaId: string }
  | { tipo: 'tarefa-indisponivel'; artefatoUid: string; tarefaId: string; motivo: 'recurso' | 'desistencia' }
  | { tipo: 'associacao-criterio'; artefatoUid: string; tarefaId: string; criterio: RefCriterio; ativa: boolean }
  | { tipo: 'feedback'; tentativaUid: string; runId: number; feedbackMarkdown: string; resultados: { criterio: string; resultado: ResultadoCriterio; formativo: boolean; feedbackMarkdown: string }[]; incertezas: string[]; /** saída integral validada do avaliador (auditoria) */ saida?: unknown }
  | { tipo: 'cartao-sugerido'; artefatoUid: string; itemId: string; cardId: number }
  | { tipo: 'tutor-mensagem'; unidadeUid: string; artefatoUid: string; papel: 'estudante' | 'tutor'; texto: string; trecho: string | null; runId: number | null; modo: 'leitura' | 'pista' | 'feedback' | 'explicacao' | 'solucao'; tarefaId: string | null; extra: unknown }
  | { tipo: 'autoavaliacao'; tentativaUid: string | null; criterio: RefCriterio; resultado: 'consegui' | 'parcial' | 'nao-consegui' | 'pulei'; observacao: string }
  | { tipo: 'evidencia-externa'; criterio: RefCriterio; resultado: ResultadoCriterio; condicao: Condicao; modalidade: Modalidade; descricao: string; proveniencia: string; tarefaId?: string }
  | { tipo: 'contestacao'; alvoUid: string; motivo: string }
  // Calibração inicial (antes do currículo): sessão só em eventos; nunca entra na projeção de critérios
  | { tipo: 'calibracao-sessao'; sessaoUid: string; perfilVersao: number }
  | { tipo: 'calibracao-plano'; sessaoUid: string; runId: number; planoHash: string; saida: unknown }
  | { tipo: 'calibracao-resposta'; sessaoUid: string; planoHash: string; sondaId: string; status: 'respondida' | 'pulada' | 'indisponivel'; resposta: string | null; recursos: string[] }
  | { tipo: 'calibracao-resultado'; sessaoUid: string; runId: number | null; origem: 'planejar' | 'interpretar' | 'sistema'; status: 'suficiente' | 'interpretado' | 'pulada' | 'indisponivel'; respostasHash: string | null; saida: unknown; avisos: string[] }
  | { tipo: 'calibracao-confirmada'; sessaoUid: string; resultadoUid: string; perfilVersao: number }
  | { tipo: 'calibracao-descartada'; sessaoUid: string; motivo: string }
  | { tipo: 'revogacao'; alvoUid: string; motivo: string }
  /** Aula gerada fora do rickOS e importada pelo estudante (proveniência; nunca evidência de domínio). */
  | { tipo: 'aula-importada'; artefatoUid: string; unidadeUid: string; curriculoUid: string; versaoCurriculo: number; versaoArtefato: number; sha256: string; origemDeclarada: string | null; briefing: { promptId: string; sha256: string } | null; ajustes: string[] }

export interface EventoAprendizagem {
  uid: string
  idempotencyKey: string
  origem: 'estudante' | 'sistema' | 'avaliador-ia'
  /** Este evento substitui outro (correção de avaliação). */
  supersedesUid: string | null
  criadoEm: string
  payload: PayloadEvento
}

export type SituacaoCriterio = 'nao-avaliado' | 'nao-verificavel' | 'parcial' | 'atende' | 'nao-atende' | 'requer-retomada'

export interface EstadoCriterio {
  uid: string
  fingerprint: string
  situacao: SituacaoCriterio
  /** Autonomia da melhor evidência que sustenta "atende" (null se não atende). */
  autonomia: 'independente' | 'com-apoio' | null
  /** Proveniência da evidência que sustenta a situação. */
  proveniencia: 'avaliada-por-ia' | 'avaliada-por-humano' | 'externa-declarada' | null
  declarado: { resultado: string; em: string }[]
  historico: { eventoUid: string; resultado: ResultadoCriterio; condicao: Condicao; em: string; fonte: string; amostra: string }[]
  /** Evidências de material com revisão técnica bloqueada (suspensas, não apagadas). */
  suspensas: number
  contestado: boolean
  sugerirRetomada: boolean
}

export interface CriterioVigente {
  uid: string
  fingerprint: string
  localId: string
  donoTipo: 'unidade' | 'final' | 'competencia'
  /** uid da unidade ou da competência dona (null na entrega final). */
  donoUid: string | null
}

export interface OpcoesProjecao {
  /** Erros seguidos que geram sugestão de retomada (heurística). */
  errosParaRetomada?: number
  /** Artefatos (ex.: prática) com revisão técnica bloqueada pendente: as avaliações apoiadas neles ficam suspensas. */
  artefatosSuspensos?: Set<string>
}

export interface Projecao {
  criterios: Record<string, EstadoCriterio>
  competencias: Record<string, { demonstrada: boolean; criterio: string | null; motivo: string }>
  progresso: {
    unidadesAbertas: string[]
    concluidasManualmente: string[]
    criteriosAplicaveis: number
    criteriosAtende: number
    criteriosAtendeIndependente: number
    criteriosNaoVerificaveis: number
    criteriosRequerRetomada: number
  }
}

/** Eventos efetivos: sem os substituídos e os revogados. */
export function eventosEfetivos(eventos: EventoAprendizagem[]): EventoAprendizagem[] {
  const fora = new Set<string>()
  for (const e of eventos) {
    if (e.supersedesUid) fora.add(e.supersedesUid)
    if (e.payload.tipo === 'revogacao') fora.add(e.payload.alvoUid)
  }
  return eventos.filter((e) => !fora.has(e.uid) && e.payload.tipo !== 'revogacao')
}

export function projetar(eventos: EventoAprendizagem[], criterios: CriterioVigente[], o: OpcoesProjecao = {}): Projecao {
  const limiar = o.errosParaRetomada ?? 2
  const suspensos = o.artefatosSuspensos ?? new Set<string>()
  const ef = [...eventosEfetivos(eventos)].sort((a, b) => (a.criadoEm < b.criadoEm ? -1 : a.criadoEm > b.criadoEm ? 1 : 0))
  const contestados = new Set(ef.filter((e) => e.payload.tipo === 'contestacao').map((e) => (e.payload as { alvoUid: string }).alvoUid))
  const out: Record<string, EstadoCriterio> = {}
  for (const c of criterios) {
    const doCriterio = ef.filter((e) => (e.payload.tipo === 'avaliacao' || e.payload.tipo === 'autoavaliacao' || e.payload.tipo === 'evidencia-externa') && e.payload.criterio.uid === c.uid && e.payload.criterio.fingerprint === c.fingerprint)
    const historico: EstadoCriterio['historico'] = []
    const declarado: EstadoCriterio['declarado'] = []
    let contestado = false
    let suspensas = 0
    for (const e of doCriterio) {
      const p = e.payload
      if (p.tipo === 'autoavaliacao') declarado.push({ resultado: p.resultado, em: e.criadoEm })
      else if (p.tipo === 'avaliacao') {
        if (p.artefatoUid && suspensos.has(p.artefatoUid)) {
          suspensas++
          continue
        }
        historico.push({ eventoUid: e.uid, resultado: p.resultado, condicao: p.condicao, em: e.criadoEm, fonte: p.avaliador.tipo === 'ia' ? 'avaliada-por-ia' : 'avaliada-por-humano', amostra: `${p.tarefaId ?? 'sem-tarefa'}|${p.modalidade ?? 'texto'}` })
        if (contestados.has(e.uid)) contestado = true
      } else if (p.tipo === 'evidencia-externa') historico.push({ eventoUid: e.uid, resultado: p.resultado, condicao: p.condicao, em: e.criadoEm, fonte: 'externa-declarada', amostra: `${p.tarefaId ?? 'externa'}|${p.modalidade}` })
    }
    // Por amostra (tarefa + modalidade): o resultado mais recente de cada amostra; nenhuma amostra
    // apaga outra, e "não verificável" não anula evidência válida de outra modalidade.
    const porAmostra = new Map<string, EstadoCriterio['historico']>()
    for (const h of historico) if (h.resultado !== 'nao-verificavel') porAmostra.set(h.amostra, [...(porAmostra.get(h.amostra) ?? []), h])
    let situacao: SituacaoCriterio = 'nao-avaliado'
    let autonomia: EstadoCriterio['autonomia'] = null
    let proveniencia: EstadoCriterio['proveniencia'] = null
    let seguidos = 0
    if (!porAmostra.size) situacao = historico.length ? 'nao-verificavel' : 'nao-avaliado'
    else {
      const ultimos = [...porAmostra.values()].map((hs) => hs[hs.length - 1])
      const regrediu = [...porAmostra.values()].some((hs) => hs[hs.length - 1].resultado === 'nao-atende' && hs.slice(0, -1).some((h) => h.resultado === 'atende'))
      const todos = (r: ResultadoCriterio): boolean => ultimos.every((u) => u.resultado === r)
      situacao = regrediu ? 'requer-retomada' : todos('atende') ? 'atende' : todos('nao-atende') ? 'nao-atende' : 'parcial'
      const recente = [...ultimos].sort((a, b) => (a.em < b.em ? -1 : 1)).pop()!
      proveniencia = recente.fonte as EstadoCriterio['proveniencia']
      if (situacao === 'atende') autonomia = ultimos.some((u) => u.resultado === 'atende' && u.condicao === 'independente') ? 'independente' : 'com-apoio'
      for (const hs of porAmostra.values()) {
        let n = 0
        for (let i = hs.length - 1; i >= 0 && hs[i].resultado === 'nao-atende'; i--) n++
        seguidos = Math.max(seguidos, n)
      }
    }
    out[c.uid] = { uid: c.uid, fingerprint: c.fingerprint, situacao, autonomia, proveniencia, declarado, historico, contestado, suspensas, sugerirRetomada: seguidos >= limiar || situacao === 'requer-retomada' }
  }
  // Competência: só pelo critério de domínio DELA, avaliado (IA ou humano), com autonomia independente
  const competencias: Projecao['competencias'] = {}
  for (const c of criterios.filter((x) => x.donoTipo === 'competencia')) {
    const s = out[c.uid]
    const demonstrada = s.situacao === 'atende' && s.autonomia === 'independente' && (s.proveniencia === 'avaliada-por-ia' || s.proveniencia === 'avaliada-por-humano') && !s.contestado
    const motivo = demonstrada
      ? `critério de domínio atendido sem apoio (${s.proveniencia})`
      : s.situacao === 'atende' && s.autonomia !== 'independente'
        ? 'atendido só com apoio: não prova autonomia'
        : s.situacao === 'atende' && s.proveniencia === 'externa-declarada'
          ? 'evidência externa declarada: aguarda avaliação'
          : s.contestado
            ? 'avaliação contestada pelo estudante'
            : `critério de domínio ${s.situacao}`
    if (c.donoUid) competencias[c.donoUid] = { demonstrada, criterio: c.uid, motivo }
  }
  const abertas = new Set<string>()
  const concl = new Map<string, boolean>()
  for (const e of ef) {
    if (e.payload.tipo === 'artefato-aberto') abertas.add(e.payload.unidadeUid)
    if (e.payload.tipo === 'conclusao-manual') concl.set(e.payload.unidadeUid, e.payload.concluida)
  }
  const vals = Object.values(out)
  return {
    criterios: out,
    competencias,
    progresso: {
      unidadesAbertas: [...abertas],
      concluidasManualmente: [...concl].filter(([, v]) => v).map(([k]) => k),
      criteriosAplicaveis: vals.length,
      criteriosAtende: vals.filter((v) => v.situacao === 'atende').length,
      criteriosAtendeIndependente: vals.filter((v) => v.situacao === 'atende' && v.autonomia === 'independente').length,
      criteriosNaoVerificaveis: vals.filter((v) => v.situacao === 'nao-verificavel').length,
      criteriosRequerRetomada: vals.filter((v) => v.situacao === 'requer-retomada').length
    }
  }
}

/**
 * Condição de uma NOVA tentativa, decidida pelo servidor (nunca pelo modelo nem pelo cliente):
 * solução revelada → solucao-visivel; pista ou tentativa anterior no mesmo item → com-apoio;
 * senão independente. Vale para refresh, troca de dispositivo e regeneração de interface.
 */
export function condicaoDaTentativa(eventos: EventoAprendizagem[], artefatoUid: string, tarefaId: string): Condicao {
  const ef = eventosEfetivos(eventos)
  const doItem = (t: PayloadEvento['tipo']): boolean => ef.some((e) => e.payload.tipo === t && (e.payload as { artefatoUid: string; tarefaId: string }).artefatoUid === artefatoUid && (e.payload as { tarefaId: string }).tarefaId === tarefaId)
  if (doItem('solucao-revelada')) return 'solucao-visivel'
  if (doItem('pista') || doItem('tentativa')) return 'com-apoio'
  return 'independente'
}

/** Associações exercício ↔ critério confirmadas (a mais recente de cada par vale). */
export function associacoes(eventos: EventoAprendizagem[], artefatoUid: string): Map<string, RefCriterio[]> {
  const ult = new Map<string, { ref: RefCriterio; ativa: boolean }>()
  for (const e of eventosEfetivos(eventos)) {
    const p = e.payload
    if (p.tipo !== 'associacao-criterio' || p.artefatoUid !== artefatoUid) continue
    ult.set(`${p.tarefaId}|${p.criterio.uid}`, { ref: p.criterio, ativa: p.ativa })
  }
  const out = new Map<string, RefCriterio[]>()
  for (const [k, v] of ult) {
    if (!v.ativa) continue
    const t = k.split('|')[0]
    out.set(t, [...(out.get(t) ?? []), v.ref])
  }
  return out
}

/** Valida um evento antes de gravar (payload discriminado; campos obrigatórios por tipo). */
export function validarEvento(e: Omit<EventoAprendizagem, 'uid' | 'criadoEm'>): string[] {
  const p = e.payload
  const erros: string[] = []
  if (!e.idempotencyKey?.trim()) erros.push('idempotencyKey vazia')
  const ref = (r: RefCriterio | undefined, onde: string): void => {
    if (!r?.uid || !r?.fingerprint) erros.push(`${onde}: referência de critério incompleta (uid + fingerprint)`)
  }
  switch (p.tipo) {
    case 'avaliacao':
      ref(p.criterio, 'avaliacao')
      if (!p.avaliador?.versao) erros.push('avaliacao: versão do avaliador ausente')
      break
    case 'autoavaliacao':
    case 'evidencia-externa':
    case 'associacao-criterio':
      ref(p.criterio, p.tipo)
      break
    case 'pista':
    case 'solucao-revelada':
    case 'tarefa-indisponivel':
      if (!p.artefatoUid || !p.tarefaId) erros.push(`${p.tipo} sem artefato ou tarefa`)
      break
    case 'tentativa':
      p.criterios.forEach((c, i) => ref(c, `tentativa.criterios[${i}]`))
      if (!p.tentativaUid) erros.push('tentativa sem uid')
      break
    case 'contestacao':
    case 'revogacao':
      if (!p.alvoUid) erros.push(`${p.tipo} sem alvo`)
      break
    case 'calibracao-sessao':
    case 'calibracao-plano':
    case 'calibracao-resposta':
    case 'calibracao-resultado':
    case 'calibracao-confirmada':
    case 'calibracao-descartada':
      if (!p.sessaoUid) erros.push(`${p.tipo} sem sessão`)
      break
    case 'unidade-pulada':
      if (!p.unidadeUid) erros.push('unidade-pulada sem unidade')
      break
    case 'aula-importada':
      if (!p.artefatoUid || !p.unidadeUid || !p.sha256) erros.push('aula-importada sem artefato, unidade ou hash')
      break
  }
  return erros
}
