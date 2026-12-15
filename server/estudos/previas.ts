import fs from 'node:fs'
import path from 'node:path'
import { contidoEm, diretorioCanonico } from '../arquivosSeguros'
import { dataDir } from '../config'
import { getSetting } from '../configuracoes'
import { valorPrivilegiadoAutorizado } from '../confirmacaoLocal'
import { jobPeriodico } from '../jobs'

/**
 * Prévias de vínculo com Git abandonadas (Fase 7D). `estudos:gitPreview` clona o repositório em
 * `<dataDir>/estudos/preview-<12 hex>`; confirmar o vínculo MOVE a prévia para `estudos/repo`. Prévia não confirmada
 * fica para sempre: um checkout inteiro por tentativa.
 *
 * Modo relatório por padrão: calcula e registra o que apagaria. Só apaga com `estudos.limparPreviasAbandonadas = 1`
 * gravado NESTE computador (valor privilegiado: exige chamada local e confirmação local, server/confirmacaoLocal.ts).
 * Candidata: só diretório real (symlink fica de fora), nome exato `preview-<12 hex>`, dentro de `<dataDir>/estudos`
 * (caminho canônico) e sem mudança há mais de 24 h (uma prévia em uso tem minutos). Nada mais é tocado: checkout
 * vinculado (`repo`), checkouts antigos guardados (`repo-antigo-*`), divergências, anexos e o resto da pasta de dados.
 */
export const CHAVE_LIMPEZA_DE_PREVIAS = 'estudos.limparPreviasAbandonadas'
const NOME = /^preview-[0-9a-f]{12}$/
const IDADE_MINIMA_MS = 24 * 60 * 60_000

export interface PreviaAbandonada {
  nome: string
  bytes: number
  idadeHoras: number
}
export interface RelatorioDePrevias {
  modo: 'relatorio' | 'apagou'
  previas: PreviaAbandonada[]
  bytes: number
}

/** Tamanho sem seguir links (um link conta só a si mesmo). */
function tamanho(p: string): number {
  const st = fs.lstatSync(p)
  if (!st.isDirectory()) return st.size
  let total = 0
  for (const f of fs.readdirSync(p)) total += tamanho(path.join(p, f))
  return total
}

export function previasAbandonadas(agora = Date.now()): PreviaAbandonada[] {
  const base = path.join(dataDir(), 'estudos')
  if (!fs.existsSync(base)) return []
  const raiz = diretorioCanonico(base)
  const out: PreviaAbandonada[] = []
  for (const nome of fs.readdirSync(raiz)) {
    if (!NOME.test(nome)) continue
    const p = path.join(raiz, nome)
    const st = fs.lstatSync(p)
    if (!st.isDirectory() || st.isSymbolicLink()) continue
    if (!contidoEm(raiz, fs.realpathSync(p))) continue
    const idade = agora - st.mtimeMs
    if (idade < IDADE_MINIMA_MS) continue
    out.push({ nome, bytes: tamanho(p), idadeHoras: Math.floor(idade / 3_600_000) })
  }
  return out.sort((a, b) => a.nome.localeCompare(b.nome))
}

/** Relatório; apaga só com a configuração local ligada. */
export async function limparPreviasAbandonadas(agora = Date.now()): Promise<RelatorioDePrevias> {
  const previas = previasAbandonadas(agora)
  const bytes = previas.reduce((s, p) => s + p.bytes, 0)
  const valor = await getSetting(CHAVE_LIMPEZA_DE_PREVIAS)
  const ligado = valor?.trim() === '1' && (await valorPrivilegiadoAutorizado(CHAVE_LIMPEZA_DE_PREVIAS, valor))
  if (!ligado || !previas.length) return { modo: 'relatorio', previas, bytes }
  const raiz = diretorioCanonico(path.join(dataDir(), 'estudos'))
  for (const p of previas) fs.rmSync(path.join(raiz, p.nome), { recursive: true, force: true })
  return { modo: 'apagou', previas, bytes }
}

export const JOB_PREVIAS = jobPeriodico(
  'estudos.previasAbandonadas',
  'Prévias de vínculo Git não confirmadas há mais de 24 h: relata (e só apaga com a configuração local ligada).',
  10 * 60_000,
  24 * 60 * 60_000,
  async () => {
    const r = await limparPreviasAbandonadas()
    if (r.previas.length) console.log(`[estudos] ${r.previas.length} prévia(s) Git abandonada(s), ${Math.round(r.bytes / 1024)} KB: ${r.modo === 'apagou' ? 'apagadas' : 'só relatório (estudos.limparPreviasAbandonadas desligada)'}`)
  }
)
