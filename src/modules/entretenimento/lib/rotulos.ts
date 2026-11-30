import { ehLeitura, percentualLido, proximaUnidade, unidadeDoLivro, type Ciclo, type Evento, type PrecisaoData, type Progresso, type StatusExterno, type TipoLancamento, type StatusPessoal, type TipoObra } from '../../../../shared/entretenimento'
import { fmtDate, t, type MessageKey } from '../../../i18n'

/** Rótulos do Entretenimento no idioma atual. */
export const rotuloTipo = (tipo: TipoObra): string => t(`ent.tipo.${tipo}` as MessageKey)
export const rotuloTipos = (tipo: TipoObra): string => t(`ent.tipos.${tipo}` as MessageKey)
export const rotuloExterno = (s: StatusExterno): string => t(`ent.externo.${s}` as MessageKey)

export function rotuloStatus(tipo: TipoObra, s: StatusPessoal): string {
  if (s === 'quero') return t(ehLeitura(tipo) ? 'ent.status.queroLer' : 'ent.status.queroVer')
  return t(`ent.status.${s}` as MessageKey)
}

/** "T2 · E5", "Cap. 1044.5", "Assistido"… null quando não há marcador. */
export function textoProgresso(tipo: TipoObra, p: Progresso | null | undefined): string | null {
  if (!p) return null
  if (p.desconhecido) return t('ent.prog.desconhecido')
  if (tipo === 'anime' || tipo === 'serie') {
    if (p.temporada == null && p.episodio == null && p.episodioAbsoluto == null) return null
    const temp = p.temporada ?? 1
    let s = p.temporadaConcluida ? t('ent.prog.temporadaConcluida', { t: temp }) : p.episodio ? t('ent.prog.temporadaEp', { t: temp, e: p.episodio }) : t('ent.prog.temporada', { t: temp })
    // absoluto só acrescenta quando difere do episódio da temporada
    if (p.episodioAbsoluto != null && p.episodioAbsoluto !== p.episodio) s += ` (${t('ent.prog.absoluto', { n: p.episodioAbsoluto })})`
    return s
  }
  if (tipo === 'filme') return p.assistido ? t('ent.prog.assistido') : null
  if (tipo === 'livro') {
    // pela unidade escolhida; % só quando é a unidade ou o total de páginas é conhecido
    const u = unidadeDoLivro(p)
    if (u === 'capitulo') return p.capitulo ? t('ent.prog.capitulo', { c: p.capitulo }) : null
    if (u === 'percentual') return p.percentual != null ? t('ent.prog.percentual', { p: p.percentual }) : null
    if (p.pagina == null) return null
    const pct = percentualLido(p)
    return p.totalPaginas ? `${t('ent.prog.paginaDe', { p: p.pagina, total: p.totalPaginas })}${pct != null ? ` · ${pct}%` : ''}` : t('ent.prog.pagina', { p: p.pagina })
  }
  if (p.capitulo) return t('ent.prog.capitulo', { c: p.capitulo })
  if (p.pagina != null) return p.totalPaginas ? t('ent.prog.paginaDe', { p: p.pagina, total: p.totalPaginas }) : t('ent.prog.pagina', { p: p.pagina })
  if (p.percentual != null) return t('ent.prog.percentual', { p: p.percentual })
  return null
}

/** "T2 · E5" / "Cap. 1045": a próxima unidade, só quando dá para saber pelo progresso. */
export function textoProxima(tipo: TipoObra, p: Progresso | null | undefined): string | null {
  const u = proximaUnidade(tipo, p)
  if (!u) return null
  return 'capitulo' in u ? t('ent.prog.capitulo', { c: u.capitulo }) : t('ent.prog.temporadaEp', { t: u.temporada, e: u.episodio })
}

/** Progresso para exibir numa obra: o do ciclo; sem marcador, o status. */
export function resumoDaObra(tipo: TipoObra, status: StatusPessoal, ciclo: Ciclo | null): string {
  const p = textoProgresso(tipo, ciclo?.progresso)
  if (p) return p
  // sem marcador: concluída/abandonada/na fila mostram o status; em andamento cadastrada/importada
  // sem progresso não é "não iniciada", é progresso não informado
  if (status !== 'andamento' && status !== 'pausado') return rotuloStatus(tipo, status)
  if (!ciclo) return rotuloStatus(tipo, status)
  return ciclo.datasDoRegistro ? t('ent.prog.naoInformado') : t('ent.prog.naoIniciado')
}

/** Pedaço de progresso (antes/depois de um evento) em texto curto. */
function parcial(tipo: TipoObra, p: Partial<Progresso> | null): string {
  if (!p) return t('ent.ev.vazio')
  const partes: string[] = []
  if (p.temporada != null) partes.push(t('ent.prog.temporada', { t: p.temporada }))
  if (p.episodio != null) partes.push(`E${p.episodio}`)
  if (p.episodioAbsoluto != null) partes.push(t('ent.prog.absoluto', { n: p.episodioAbsoluto }))
  if (p.temporadaConcluida) partes.push(t('ent.form.temporadaConcluida'))
  if (p.capitulo != null) partes.push(t('ent.prog.capitulo', { c: p.capitulo }))
  if (p.pagina != null) partes.push(t('ent.prog.pagina', { p: p.pagina }))
  if (p.percentual != null) partes.push(t('ent.prog.percentual', { p: p.percentual }))
  if (p.totalPaginas != null) partes.push(t('ent.prog.totalPaginas', { n: p.totalPaginas }))
  if (p.unidade) partes.push(t(`ent.unidade.${p.unidade}` as MessageKey))
  if (p.assistido) partes.push(t('ent.prog.assistido'))
  if (p.desconhecido) partes.push(t('ent.prog.desconhecido'))
  if (!partes.length && tipo) return t('ent.ev.vazio')
  return partes.join(' · ')
}

export function textoEvento(tipo: TipoObra, e: Evento & { cicloNumero?: number | null }): string {
  const a = e.antes as Record<string, unknown> | null
  const d = e.depois as Record<string, unknown> | null
  const n = (d?.numero as number) ?? e.cicloNumero ?? 1
  switch (e.tipo) {
    case 'progresso':
      return t('ent.ev.progresso', { antes: parcial(tipo, a as Partial<Progresso>), depois: parcial(tipo, d as Partial<Progresso>) })
    case 'correcao':
      return t('ent.ev.correcao', { antes: parcial(tipo, a as Partial<Progresso>), depois: parcial(tipo, d as Partial<Progresso>) })
    case 'temporada_concluida':
      return t('ent.ev.temporada_concluida', { t: (d?.temporada as number) ?? '' })
    case 'filme_assistido':
      return t('ent.ev.filme_assistido')
    case 'status':
      return t('ent.ev.status', { antes: rotuloStatus(tipo, a?.status as StatusPessoal), depois: rotuloStatus(tipo, d?.status as StatusPessoal) })
    default:
      return t(`ent.ev.${e.tipo}` as MessageKey, { n })
  }
}

/** Id de pedido para idempotência (crypto.randomUUID só existe em contexto seguro). */
export function novoReqId(): string {
  try {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  } catch {
    /* contexto inseguro (http na rede local) */
  }
  return `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`
}

/** Data com a precisão que a fonte deu (nunca vira um dia exato inventado). */
export function textoData(data: string | null, precisao: PrecisaoData): string {
  if (!data || precisao === 'desconhecida') return t('ent.radar.semData')
  const [y, m, d] = data.split('-').map(Number)
  if (precisao === 'dia' && d) return fmtDate(new Date(y, m - 1, d), { day: 'numeric', month: 'short', year: 'numeric' })
  if ((precisao === 'mes' || precisao === 'trimestre') && m) return fmtDate(new Date(y, m - 1, 1), { month: 'long', year: 'numeric' })
  return String(y)
}

/** "T3", "T2 · E10", "ep. 1120", "Cap. 1131" ou o título (filme/especial). */
export function textoLancamento(l: { tipo: TipoLancamento; titulo: string | null; temporada: number | null; episodio: number | null; episodioAbsoluto: number | null; capituloNum: number | null }): string {
  if (l.tipo === 'episodio') return l.temporada != null && l.episodio != null ? t('ent.prog.temporadaEp', { t: l.temporada, e: l.episodio }) : t('ent.prog.absoluto', { n: l.episodioAbsoluto ?? l.episodio ?? '?' })
  if (l.tipo === 'temporada' && l.temporada != null) return t('ent.prog.temporada', { t: l.temporada })
  if (l.tipo === 'capitulo' && l.capituloNum != null) return t('ent.prog.capitulo', { c: l.capituloNum })
  return l.titulo ?? t(`ent.lanc.${l.tipo}` as MessageKey)
}
