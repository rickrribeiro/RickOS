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
  | { tipo: 'tentativa'; tentativaUid: string; artefatoUid: string; tarefaId: string; unidadeUid: string; criterios: RefCriterio[]; condicao: Condicao; modalidade: Modalidade; execucao: Execucao }
  | { tipo: 'avaliacao'; tentativaUid: string | null; criterio: RefCriterio; resultado: ResultadoCriterio; condicao: Condicao; avaliador: { tipo: 'ia' | 'humano'; versao: string }; evidencias: { artefatoId: string; trechoLiteral: string }[]; limites: string[] }
  | { tipo: 'autoavaliacao'; tentativaUid: string | null; criterio: RefCriterio; resultado: 'consegui' | 'parcial' | 'nao-consegui' | 'pulei'; observacao: string }
  | { tipo: 'evidencia-externa'; criterio: RefCriterio; resultado: ResultadoCriterio; condicao: Condicao; modalidade: Modalidade; descricao: string; proveniencia: string }
  | { tipo: 'contestacao'; alvoUid: string; motivo: string }
  | { tipo: 'revogacao'; alvoUid: string; motivo: string }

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
  historico: { eventoUid: string; resultado: ResultadoCriterio; condicao: Condicao; em: string; fonte: string }[]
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
  const ef = [...eventosEfetivos(eventos)].sort((a, b) => (a.criadoEm < b.criadoEm ? -1 : a.criadoEm > b.criadoEm ? 1 : 0))
  const contestados = new Set(ef.filter((e) => e.payload.tipo === 'contestacao').map((e) => (e.payload as { alvoUid: string }).alvoUid))
  const out: Record<string, EstadoCriterio> = {}
  for (const c of criterios) {
    const doCriterio = ef.filter((e) => 'criterio' in e.payload && e.payload.criterio.uid === c.uid && e.payload.criterio.fingerprint === c.fingerprint)
    const historico: EstadoCriterio['historico'] = []
    const declarado: EstadoCriterio['declarado'] = []
    let contestado = false
    for (const e of doCriterio) {
      const p = e.payload
      if (p.tipo === 'autoavaliacao') declarado.push({ resultado: p.resultado, em: e.criadoEm })
      else if (p.tipo === 'avaliacao') {
        historico.push({ eventoUid: e.uid, resultado: p.resultado, condicao: p.condicao, em: e.criadoEm, fonte: p.avaliador.tipo === 'ia' ? 'avaliada-por-ia' : 'avaliada-por-humano' })
        if (contestados.has(e.uid)) contestado = true
      } else if (p.tipo === 'evidencia-externa') historico.push({ eventoUid: e.uid, resultado: p.resultado, condicao: p.condicao, em: e.criadoEm, fonte: 'externa-declarada' })
    }
    let situacao: SituacaoCriterio = 'nao-avaliado'
    let autonomia: EstadoCriterio['autonomia'] = null
    let proveniencia: EstadoCriterio['proveniencia'] = null
    const conclusivos = historico.filter((h) => h.resultado !== 'nao-verificavel')
    if (!conclusivos.length) situacao = historico.length ? 'nao-verificavel' : 'nao-avaliado'
    else {
      const ultimo = conclusivos[conclusivos.length - 1]
      const atendeuAntes = conclusivos.slice(0, -1).some((h) => h.resultado === 'atende')
      situacao = ultimo.resultado === 'nao-atende' && atendeuAntes ? 'requer-retomada' : ultimo.resultado
      proveniencia = ultimo.fonte as EstadoCriterio['proveniencia']
      if (situacao === 'atende') {
        // Autonomia: a evidência "atende" mais recente, sem nao-atende depois dela
        const atendes = conclusivos.filter((h) => h.resultado === 'atende')
        autonomia = atendes.some((h) => h.condicao === 'independente') ? 'independente' : 'com-apoio'
      }
    }
    let seguidos = 0
    for (let i = conclusivos.length - 1; i >= 0 && conclusivos[i].resultado === 'nao-atende'; i--) seguidos++
    out[c.uid] = { uid: c.uid, fingerprint: c.fingerprint, situacao, autonomia, proveniencia, declarado, historico, contestado, sugerirRetomada: seguidos >= limiar || situacao === 'requer-retomada' }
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
      ref(p.criterio, p.tipo)
      break
    case 'tentativa':
      p.criterios.forEach((c, i) => ref(c, `tentativa.criterios[${i}]`))
      if (!p.tentativaUid) erros.push('tentativa sem uid')
      break
    case 'contestacao':
    case 'revogacao':
      if (!p.alvoUid) erros.push(`${p.tipo} sem alvo`)
      break
  }
  return erros
}
