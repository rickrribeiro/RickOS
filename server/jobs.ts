import { performance } from 'node:perf_hooks'
import { getSetting, setSetting } from './configuracoes'
import { emUnidade } from './database/autocommit'
import type { JobDeModulo } from './manifesto'

/**
 * Invólucro dos jobs periódicos dos manifestos (plataforma; Fase 6E.5, docs/operacao/confiabilidade.md). Um lugar só
 * registra início, fim, desfecho e duração de cada execução EFETIVA (a promessa do tick é esperada; o disparo do
 * timer não conta como execução). Garantias, testadas em server/__tests__/jobs-plataforma.test.ts e
 * server/automacoes/__tests__/jobs.test.ts:
 *  - iniciar de novo com o job ligado não cria um segundo agendamento (devolve o mesmo desligar);
 *  - um tick não começa enquanto o anterior roda (sem execução dupla); o disparo ignorado é contado;
 *  - desligar cancela os timers e nenhum tick novo começa (o que já rodava termina);
 *  - erro no tick (síncrono ou assíncrono, inclusive fail-stop) vira desfecho `falha` e não derruba o processo;
 *  - falha da observabilidade nunca muda o desfecho, nunca repete o tick e nunca escapa.
 *
 * O timer só acorda o job: quem decide se há trabalho é o tick, comparando com o relógio de parede a cada disparo
 * (hora local, dia local, idade). Duração usa o relógio monotônico.
 *
 * Persistência mínima (chave `plataforma_jobs` em settings, um JSON com um registro por job): grava só quando o
 * diagnóstico muda (falha, recuperação depois de falha, primeiro sucesso do processo), nunca a cada tick. O resto
 * (em curso, última duração, disparos ignorados) é do processo.
 */

export type DesfechoDoJob = 'sucesso' | 'falha'

export interface EstadoDoJob {
  id: string
  descricao: string
  intervaloMs: number
  /** Ligado neste processo. */
  ligado: boolean
  emCurso: boolean
  inicioEm: string | null
  fimEm: string | null
  desfecho: DesfechoDoJob | null
  duracaoMs: number | null
  falhasSeguidas: number
  ultimoSucessoEm: string | null
  ultimaFalha: { em: string; mensagem: string } | null
  /** Próximo disparo do timer (não é a próxima execução de um agendamento: o tick decide). */
  proximaVerificacaoEm: string | null
  disparosIgnorados: number
}

/** O que sobrevive ao reinício. */
type Persistido = Pick<EstadoDoJob, 'fimEm' | 'desfecho' | 'falhasSeguidas' | 'ultimoSucessoEm' | 'ultimaFalha'>

const CHAVE = 'plataforma_jobs'
const estados = new Map<string, EstadoDoJob>()
let carregado: Promise<void> | null = null

/** Gravação do diagnóstico (troca só nos testes de falha da própria observabilidade). */
let gravar = (valor: string): Promise<void> => setSetting(CHAVE, valor)
export function usarGravadorDeJobs(g: ((valor: string) => Promise<void>) | null): void {
  gravar = g ?? ((valor) => setSetting(CHAVE, valor))
}

async function carregar(): Promise<void> {
  carregado ??= (async () => {
    try {
      const salvo = JSON.parse((await getSetting(CHAVE)) || '{}') as Record<string, Persistido>
      for (const [id, p] of Object.entries(salvo)) {
        const e = estados.get(id)
        if (e && !e.fimEm) Object.assign(e, p)
      }
    } catch {
      // diagnóstico ilegível: recomeça vazio (nunca impede o job)
    }
  })()
  return carregado
}

async function persistir(): Promise<void> {
  const tudo: Record<string, Persistido> = {}
  for (const e of estados.values()) {
    if (!e.fimEm) continue
    tudo[e.id] = { fimEm: e.fimEm, desfecho: e.desfecho, falhasSeguidas: e.falhasSeguidas, ultimoSucessoEm: e.ultimoSucessoEm, ultimaFalha: e.ultimaFalha }
  }
  await emUnidade('diagnóstico dos jobs', () => gravar(JSON.stringify(tudo)))
}

const mensagemCurta = (e: unknown): string => (e instanceof Error ? e.message : String(e)).replace(/\s+/g, ' ').trim().slice(0, 200)

/** Estado de todos os jobs criados por `jobPeriodico` neste processo (com o que veio do último reinício). */
export async function saudeDosJobs(): Promise<EstadoDoJob[]> {
  await carregar().catch(() => undefined)
  return [...estados.values()].map((e) => ({ ...e, ultimaFalha: e.ultimaFalha ? { ...e.ultimaFalha } : null }))
}

/**
 * Job periódico: primeiro disparo depois de `primeiroMs`, depois a cada `intervaloMs`. Ver as garantias no topo.
 */
export function jobPeriodico(id: string, descricao: string, primeiroMs: number, intervaloMs: number, tick: () => Promise<void>): JobDeModulo & { rodando(): boolean } {
  let desligar: (() => void) | null = null
  const estado: EstadoDoJob = {
    id,
    descricao,
    intervaloMs,
    ligado: false,
    emCurso: false,
    inicioEm: null,
    fimEm: null,
    desfecho: null,
    duracaoMs: null,
    falhasSeguidas: 0,
    ultimoSucessoEm: null,
    ultimaFalha: null,
    proximaVerificacaoEm: null,
    disparosIgnorados: 0
  }
  estados.set(id, estado)
  let sucessoNesteProcesso = false

  /** Registra o desfecho; só persiste quando o diagnóstico muda. Nunca lança. */
  const registrarFim = async (desfecho: DesfechoDoJob, inicio: number, erro?: unknown): Promise<void> => {
    try {
      await carregar().catch(() => undefined)
      const agora = new Date().toISOString()
      const vinhaDeFalha = estado.falhasSeguidas > 0
      estado.fimEm = agora
      estado.desfecho = desfecho
      estado.duracaoMs = Math.round(performance.now() - inicio)
      let mudou: boolean
      if (desfecho === 'sucesso') {
        estado.ultimoSucessoEm = agora
        estado.falhasSeguidas = 0
        mudou = vinhaDeFalha || !sucessoNesteProcesso
        sucessoNesteProcesso = true
      } else {
        estado.falhasSeguidas++
        estado.ultimaFalha = { em: agora, mensagem: mensagemCurta(erro) }
        mudou = true
      }
      if (mudou) await persistir()
    } catch (e) {
      console.error(`[${id}] diagnóstico não gravado:`, mensagemCurta(e))
    }
  }

  return {
    id,
    descricao,
    rodando: () => estado.emCurso,
    iniciar() {
      if (desligar) return desligar
      let ligado = true
      estado.ligado = true
      const proxima = (ms: number): void => {
        estado.proximaVerificacaoEm = new Date(Date.now() + ms).toISOString()
      }
      const executar = (): void => {
        if (!ligado) return
        proxima(intervaloMs)
        if (estado.emCurso) {
          estado.disparosIgnorados++
          return
        }
        estado.emCurso = true
        estado.inicioEm = new Date().toISOString()
        const inicio = performance.now()
        // erro SÍNCRONO do tick (ex.: portas não ligadas, lido antes da 1ª promessa) também vira rejeição: sem isso
        // ele escapava do callback do timer como exceção não tratada
        void Promise.resolve()
          .then(() => emUnidade(id, tick))
          .then(
            () => registrarFim('sucesso', inicio),
            (e) => {
              console.error(`[${id}]`, e instanceof Error ? e.message : e)
              return registrarFim('falha', inicio, e)
            }
          )
          .finally(() => {
            estado.emCurso = false
          })
      }
      const primeiro = setTimeout(executar, primeiroMs)
      const repeticao = setInterval(executar, intervaloMs)
      proxima(primeiroMs)
      desligar = () => {
        ligado = false
        estado.ligado = false
        estado.proximaVerificacaoEm = null
        clearTimeout(primeiro)
        clearInterval(repeticao)
        desligar = null
      }
      return desligar
    }
  }
}
