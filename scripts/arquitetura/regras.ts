/**
 * Regras de dependência entre módulos (docs/arquitetura/README.md › Regras de dependência). Funções puras sobre o
 * grafo de imports e o mapa de módulos: o teste de arquitetura as aplica ao repositório inteiro e os testes de
 * violação plantada as aplicam a arquivos sintéticos.
 *
 * Uma violação vira uma chave estável "regra | de -> para" (sem número de linha: mover código não muda a
 * baseline). A baseline do legado (`baseline-violacoes.json`) só pode diminuir: ver `ratchet.ts`.
 */
import { ciclos, INDETERMINADO, NAO_RESOLVIDO, type Aresta } from './grafo'
import { moduloDe, type Modulo } from './mapa'

export type Regra =
  | 'sem-dono' // arquivo sem módulo no mapa
  | 'interno-de-outro-dominio' // domínio/integrador importa arquivo não público de outro domínio
  | 'dominio-para-shell-ou-integrador'
  | 'plataforma-para-dominio' // infraestrutura conhecendo regra de negócio
  | 'dominio-para-hub' // código de domínio dependendo de hub legado (rpc/queries/types/createApi/catálogo)
  | 'front-para-servidor' // src/ importando server/ ou shared/ importando server/ ou src/
  | 'electron-fora-do-shell'
  | 'ciclo-de-arquivos' // ciclo de imports de valor entre arquivos
  | 'ciclo-de-modulos' // ciclo entre módulos (fora shell e hubs)
  | 'import-nao-resolvido' // especificador local (relativo ou alias) que o compilador não resolve
  | 'import-indeterminado' // import()/require() com alvo não literal: invisível às regras (só em testes)

export interface Violacao {
  regra: Regra
  de: string
  para: string
  linha?: number
}

export const chave = (v: Violacao): string => `${v.regra} | ${v.de} -> ${v.para}`

const CICLO = /^(ciclo-de-modulos|ciclo-de-arquivos) \| (.+) -> -$/

/**
 * A violação de chave `k` está coberta pela baseline: a mesma chave, ou um ciclo cujos membros são parte de um
 * ciclo da baseline (da mesma regra). Tirar um módulo de um ciclo muda a chave do ciclo que sobra, mas não é
 * violação nova: é o mesmo ciclo, menor. Um ciclo com qualquer membro fora continua novo.
 */
export function cobertaPelaBaseline(k: string, baseline: Iterable<string>): boolean {
  const lista = [...baseline]
  if (lista.includes(k)) return true
  const c = CICLO.exec(k)
  if (!c) return false
  const membros = c[2].split(', ')
  return lista.some((b) => {
    const x = CICLO.exec(b)
    if (!x || x[1] !== c[1]) return false
    const doBaseline = new Set(x[2].split(', '))
    return membros.length < doBaseline.size && membros.every((m) => doBaseline.has(m))
  })
}

const ehTeste = (f: string): boolean => /(^|\/)__tests__\//.test(f) || /\.test\.tsx?$/.test(f) || f.startsWith('server/__tests__/')
const isento = (f: string): boolean => ehTeste(f) || f.startsWith('scripts/') || f.startsWith('experiments/')

/** Arquivo que faz parte da API pública do módulo: `publico.ts` do servidor ou do front, ou qualquer `shared/`. */
export function ehPublico(arquivo: string, m: Modulo): boolean {
  if (arquivo.startsWith('shared/')) return true
  return /^server\/[^/]+\/publico\.ts$/.test(arquivo) || /^src\/modules\/[^/]+\/publico\.tsx?$/.test(arquivo) || (m.categoria !== 'dominio' && m.categoria !== 'integrador')
}

/**
 * Única exceção à regra plataforma → domínio/shell (ADR-A05): o executor de migrações carrega a raiz de composição
 * dos módulos por import DINÂMICO, na abertura do banco, para ler as migrações dos manifestos. Import estático ou
 * qualquer outro arquivo continua violação.
 */
const CARGAS_DA_RAIZ = [{ de: 'server/database/migracoesDeModulos.ts', para: 'server/modulos.ts' }]
const ehCarregamentoDaRaiz = (a: Aresta): boolean => a.tipo === 'dinamico' && CARGAS_DA_RAIZ.some((c) => c.de === a.de && c.para === a.para)

export function avaliar(arquivos: string[], arestas: Aresta[]): Violacao[] {
  const out: Violacao[] = []
  for (const f of arquivos) if (!moduloDe(f)) out.push({ regra: 'sem-dono', de: f, para: '-' })
  for (const a of arestas) {
    if (a.para === NAO_RESOLVIDO || a.para === INDETERMINADO) {
      // dependência que as regras não enxergam: não pode existir fora de testes (scripts incluídos)
      if (!ehTeste(a.de)) out.push({ regra: a.para === NAO_RESOLVIDO ? 'import-nao-resolvido' : 'import-indeterminado', de: a.de, para: a.para === NAO_RESOLVIDO ? a.especificador : '-', linha: a.linha })
      continue
    }
    if (isento(a.de)) continue
    if (a.para === 'pkg:electron') {
      if (!a.de.startsWith('electron/')) out.push({ regra: 'electron-fora-do-shell', de: a.de, para: a.para, linha: a.linha })
      continue
    }
    if (a.para.startsWith('pkg:')) continue
    if ((a.de.startsWith('src/') && a.para.startsWith('server/')) || (a.de.startsWith('shared/') && (a.para.startsWith('server/') || a.para.startsWith('src/')))) {
      out.push({ regra: 'front-para-servidor', de: a.de, para: a.para, linha: a.linha })
      continue
    }
    const m1 = moduloDe(a.de)
    const m2 = moduloDe(a.para)
    if (!m1 || !m2 || m1.id === m2.id) continue
    const c1 = m1.categoria
    const c2 = m2.categoria
    if (c1 === 'dominio' || c1 === 'integrador') {
      if (c2 === 'shell' || c2 === 'integrador') out.push({ regra: 'dominio-para-shell-ou-integrador', de: a.de, para: a.para, linha: a.linha })
      else if (c2 === 'dominio' && !ehPublico(a.para, m2)) out.push({ regra: 'interno-de-outro-dominio', de: a.de, para: a.para, linha: a.linha })
      else if (c2 === 'hub') out.push({ regra: 'dominio-para-hub', de: a.de, para: a.para, linha: a.linha })
    } else if (c1 === 'plataforma' && (c2 === 'dominio' || c2 === 'integrador' || c2 === 'shell')) {
      if (!ehCarregamentoDaRaiz(a)) out.push({ regra: 'plataforma-para-dominio', de: a.de, para: a.para, linha: a.linha })
    }
  }
  // ciclos de arquivos (só imports de valor: `import type` some no build e não cria ciclo de execução)
  const valor = arestas.filter((a) => a.tipo === 'valor' && !a.para.startsWith('pkg:') && !ehTeste(a.de))
  for (const c of ciclos(arquivos, valor)) out.push({ regra: 'ciclo-de-arquivos', de: c.join(', '), para: '-' })
  // ciclos entre módulos: só domínio/integrador/plataforma (shell e hubs são composição/legado)
  const relevante = (m: Modulo | null): m is Modulo => !!m && m.categoria !== 'shell' && m.categoria !== 'hub'
  const ids = new Set<string>()
  const am: { de: string; para: string }[] = []
  for (const a of arestas) {
    if (a.para.startsWith('pkg:') || a.tipo === 'tipo' || isento(a.de)) continue
    const [m1, m2] = [moduloDe(a.de), moduloDe(a.para)]
    if (!relevante(m1) || !relevante(m2) || m1.id === m2.id) continue
    ids.add(m1.id)
    ids.add(m2.id)
    am.push({ de: m1.id, para: m2.id })
  }
  for (const c of ciclos([...ids].sort(), am)) out.push({ regra: 'ciclo-de-modulos', de: c.join(', '), para: '-' })
  return out
}
