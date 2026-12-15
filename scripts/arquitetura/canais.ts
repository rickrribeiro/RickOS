import fs from 'node:fs'
import path from 'node:path'
import { arquivosDoRepo } from './grafo'

/**
 * Inventário estático dos canais RPC (Fase 3, entrega 3.4): quem registra (servidor) e quem chama (front), por
 * literal (`handle('ns:acao'`, `invoke('ns:acao'`) ou por namespace dinâmico (`handle(\`ns:${m}\``). Os contratos
 * tipados (`definirContrato('ns', …)` em shared/) entram pelo namespace.
 */
export interface Canais {
  /** canal literal → arquivos que o registram */
  registrados: Map<string, string[]>
  /** namespaces registrados por template (`ns:${m}`) */
  nsDinamicosServidor: Set<string>
  /** canal literal → arquivos do front que o chamam */
  chamados: Map<string, string[]>
  nsDinamicosFront: Set<string>
  /** namespace → arquivo do contrato */
  contratos: Map<string, string>
}

const add = (m: Map<string, string[]>, k: string, f: string) => m.set(k, [...(m.get(k) ?? []), f])

export function inventario(raiz = path.resolve(__dirname, '../..')): Canais {
  const out: Canais = { registrados: new Map(), nsDinamicosServidor: new Set(), chamados: new Map(), nsDinamicosFront: new Set(), contratos: new Map() }
  for (const f of arquivosDoRepo(raiz)) {
    if (!/\.(ts|tsx)$/.test(f) || /__tests__|\.test\.|\/locales\//.test(f)) continue
    const src = fs.readFileSync(path.join(raiz, f), 'utf8')
    if (f.startsWith('server/')) {
      for (const m of src.matchAll(/\bhandle\(\s*'([a-zA-Z]+:[a-zA-Z0-9]+)'/g)) add(out.registrados, m[1], f)
      for (const m of src.matchAll(/\bhandle\(\s*`([a-zA-Z]+):\$\{/g)) out.nsDinamicosServidor.add(m[1])
    }
    if (f.startsWith('src/')) {
      for (const m of src.matchAll(/\binvoke(?:<[^>]*>)?\(\s*'([a-zA-Z]+:[a-zA-Z0-9]+)'/g)) add(out.chamados, m[1], f)
      for (const m of src.matchAll(/\binvoke(?:<[^>]*>)?\(\s*`([a-zA-Z]+):\$\{/g)) out.nsDinamicosFront.add(m[1])
    }
    if (f.startsWith('shared/')) for (const m of src.matchAll(/\bdefinirContrato\(\s*'([a-zA-Z]+)'/g)) out.contratos.set(m[1], f)
  }
  return out
}

const ns = (canal: string) => canal.slice(0, canal.indexOf(':'))

/** Namespaces com canais no servidor (literais, dinâmicos ou de contrato). */
export function namespaces(c: Canais): string[] {
  return [...new Set([...[...c.registrados.keys()].map(ns), ...c.nsDinamicosServidor, ...c.contratos.keys()])].sort()
}

/**
 * Violações de consistência:
 *  - `sem-contrato | ns`: namespace sem contrato tipado (legado; a baseline lista os existentes, só diminui);
 *  - `contrato-com-canal-solto | ns:acao (arquivo)`: canal registrado ou chamado à mão num namespace que tem contrato
 *    (duas fontes de verdade);
 *  - `chamada-sem-handler | ns:acao (arquivo)`: o front chama um canal literal que o servidor não registra.
 */
export function violacoesDeCanais(c: Canais): string[] {
  const v = new Set<string>()
  for (const n of namespaces(c)) if (!c.contratos.has(n)) v.add(`sem-contrato | ${n}`)
  for (const [canal, fs_] of [...c.registrados, ...c.chamados]) if (c.contratos.has(ns(canal))) for (const f of fs_) v.add(`contrato-com-canal-solto | ${canal} (${f})`)
  for (const n of [...c.nsDinamicosServidor, ...c.nsDinamicosFront]) if (c.contratos.has(n)) v.add(`contrato-com-canal-solto | ${n}:* (dinâmico)`)
  for (const [canal, fs_] of c.chamados) {
    if (c.registrados.has(canal) || c.nsDinamicosServidor.has(ns(canal)) || c.contratos.has(ns(canal))) continue
    for (const f of fs_) v.add(`chamada-sem-handler | ${canal} (${f})`)
  }
  return [...v].sort()
}

if (require.main === module) {
  const c = inventario()
  console.log(JSON.stringify({ namespaces: namespaces(c).length, canaisLiterais: c.registrados.size, contratos: [...c.contratos.keys()], violacoes: violacoesDeCanais(c) }, null, 1))
}
