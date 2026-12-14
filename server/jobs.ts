import { performance } from 'node:perf_hooks'
import { getSetting, setSetting } from './configuracoes'
import { emUnidade } from './database/autocommit'
import type { DesfechoDoJob, EstadoDoJob } from '../shared/modulos/jobs'
import type { JobDeModulo } from './manifesto'
import { registrarErro } from './erros/registro'
import { registrarFalhaOperacional } from './erros/classificar'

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

export type { DesfechoDoJob, EstadoDoJob }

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
  // carregar antes: sem isso, a primeira gravação do processo apagaria o diagnóstico dos jobs que ainda não rodaram
  await carregar().catch(() => undefined)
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

  /**
   * Registra o desfecho na memória (síncrono: o job fica livre para o próximo disparo na hora) e, só quando o
   * diagnóstico muda, grava em segundo plano. Nunca lança; falha ao gravar só vai para o log.
   */
  const registrarFim = (desfecho: DesfechoDoJob, inicio: number, erro?: unknown): void => {
    try {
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
      if (mudou) void persistir().catch((e) => console.error(`[${id}] diagnóstico não gravado:`, mensagemCurta(e)))
    } catch (e) {
      console.error(`[${id}] diagnóstico não registrado:`, mensagemCurta(e))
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
      // o diagnóstico do reinício anterior chega antes do primeiro tick (segundos depois de ligar)
      void carregar().catch(() => undefined)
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
              // log de erros (Fase 7.1): rede fora e cancelamento são condição esperada, não bug
              if (registrarFalhaOperacional(e)) registrarErro({ origem: 'job', modulo: id.split('.')[0].toLowerCase(), operacao: id, categoria: 'falha-de-job' }, e)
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

/**
 * Tarefa "uma vez por dia" (datas locais `YYYY-MM-DD`) já feita? `<=` e não `===`: quando o fuso volta para oeste
 * depois da meia-noite, a data local recua para o dia anterior e um `===` faria a tarefa de novo nesse dia (Fase 7E).
 */
export function jaFeitoNoDia(ultimo: string | null | undefined, hoje: string): boolean {
  return !!ultimo && /^\d{4}-\d{2}-\d{2}$/.test(ultimo) && hoje <= ultimo
}
