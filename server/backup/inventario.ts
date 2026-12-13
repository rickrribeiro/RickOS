/**
 * Inventário da pasta de dados para o backup: o que entra, o que fica de fora e por quê.
 *
 * Regra geral: TUDO entra, exceto exclusões explícitas abaixo (cada uma com categoria e motivo). O que nenhuma
 * regra reconhece entra e é sinalizado como "não classificado" — um arquivo novo nunca some do backup em
 * silêncio. Nada é excluído só pela extensão (um `.tmp` qualquer entra); só os temporários conhecidos do
 * próprio rickOS, pelo nome e lugar exatos. Links simbólicos nunca são seguidos: entram como dependência
 * externa no manifesto e exigem decisão explícita.
 */
import fs from 'node:fs'
import path from 'node:path'

export type Categoria =
  | 'insubstituivel' // banco, chave, anexos, repositório de Estudos
  | 'importante' // cópias anteriores do banco, capas, dados do Learning Engine, perfil legado com possíveis rascunhos
  | 'reconstruivel' // caches e prévias que o app recria
  | 'credencial-recadastravel' // chaves de acesso que se geram de novo (pareamento, hook)
  | 'sessao' // tokens de sessão/cookies: nunca vão para backup
  | 'log'
  | 'temporario' // arquivos de operação em andamento do próprio rickOS
  | 'nao-classificado'

export interface Item {
  /** Caminho relativo à pasta de dados, com `/`. */
  caminho: string
  tipo: 'arquivo' | 'pasta' | 'link'
  categoria: Categoria
  incluir: boolean
  motivo: string
  tamanho?: number
  /** Só links: para onde aponta (texto do link, não seguido). */
  alvo?: string
}

interface Regra {
  teste: RegExp
  categoria: Categoria
  incluir: boolean
  motivo: string
  /** A regra vale para a pasta inteira (não desce nela). */
  pastaInteira?: boolean
}

// Caminhos relativos com `/`. A primeira regra que casa vale.
const REGRAS: Regra[] = [
  { teste: /^timetracker\.db$/, categoria: 'insubstituivel', incluir: true, motivo: 'banco principal (capturado por cópia consistente do banco aberto, não copiado do disco)' },
  { teste: /^timetracker\.db-(wal|shm|journal)$/, categoria: 'temporario', incluir: false, motivo: 'WAL/índice/journal do banco ativo: a cópia consistente do banco já inclui tudo o que foi confirmado' },
  { teste: /^\..+\.db\.tmp-\d+-[0-9a-f]+$/, categoria: 'temporario', incluir: false, motivo: 'temporário de uma cópia consistente em andamento' },
  { teste: /^timetracker\.db\.lock(\.retomada)?$/, categoria: 'temporario', incluir: false, motivo: 'trava do escritor (só vale para o processo vivo)' },
  { teste: /^timetracker\.db\.tmp-\d+-[0-9a-f]+$/, categoria: 'temporario', incluir: false, motivo: 'temporário da gravação atômica em andamento' },
  { teste: /^secret\.key$/, categoria: 'insubstituivel', incluir: true, motivo: 'chave AES das credenciais cifradas no banco (sem ela, elas ficam ilegíveis)' },
  { teste: /^\.rickos-ambiente\.json$/, categoria: 'importante', incluir: true, motivo: 'marcador de ambiente da pasta' },
  { teste: /^access\.key$/, categoria: 'credencial-recadastravel', incluir: false, motivo: 'chave de acesso ao servidor: gera-se outra (pareie o celular de novo)' },
  { teste: /^sessions\.json$/, categoria: 'sessao', incluir: false, motivo: 'sessões de navegador abertas' },
  { teste: /^hooks$/, categoria: 'credencial-recadastravel', incluir: false, motivo: 'hook do Claude Code e sua chave: reinstalável', pastaInteira: true },
  { teste: /^chatgpt$/, categoria: 'sessao', incluir: false, motivo: 'login do ChatGPT (chave no Keychain): refaça o login', pastaInteira: true },
  { teste: /^logs$/, categoria: 'log', incluir: false, motivo: 'logs', pastaInteira: true },
  { teste: /^substituicao$/, categoria: 'temporario', incluir: false, motivo: 'área de importação/restauração em andamento ou interrompida', pastaInteira: true },
  { teste: /^backup\/(execucao\.lock(\.retomada)?|estado\.json\.tmp-\d+)$/, categoria: 'temporario', incluir: false, motivo: 'trava/temporário de um backup em andamento' },
  { teste: /^backup$/, categoria: 'importante', incluir: true, motivo: 'configuração e estado do backup (sem senha)', pastaInteira: true },
  { teste: /^snapshots$/, categoria: 'importante', incluir: true, motivo: 'snapshots diários do banco', pastaInteira: true },
  { teste: /^(pre-migracao-|pre-substituicao-|pre-importacao-|pre-conversao-nativo-|timetracker\.backup-).*\.db$|^timetracker\.db\.pre-orfaos-.*\.db$/, categoria: 'importante', incluir: true, motivo: 'cópia anterior do banco (migração, substituição, reparo)' },
  { teste: /^estudos\/anexos$/, categoria: 'insubstituivel', incluir: true, motivo: 'anexos dos cadernos de Estudos', pastaInteira: true },
  { teste: /^estudos\/repo$/, categoria: 'insubstituivel', incluir: true, motivo: 'repositório Git de Estudos (pode ter commits não sincronizados)', pastaInteira: true },
  { teste: /^estudos\/divergencias$/, categoria: 'importante', incluir: true, motivo: 'registros de divergência do Sincronizar', pastaInteira: true },
  { teste: /^estudos\/v2$/, categoria: 'importante', incluir: true, motivo: 'dados do Learning Engine (Estudo guiado)', pastaInteira: true },
  { teste: /^estudos\/(preview-[^/]+|codex-vazio)$/, categoria: 'reconstruivel', incluir: false, motivo: 'pasta de trabalho temporária do Codex', pastaInteira: true },
  { teste: /^entretenimento\/capas$/, categoria: 'importante', incluir: true, motivo: 'capas locais do Entretenimento', pastaInteira: true },
  // Perfil do Electron das versões antigas (N1), que ficava na pasta de dados
  { teste: /^(Cache|Code Cache|GPUCache|DawnCache|DawnGraphiteCache|DawnWebGPUCache|GrShaderCache|ShaderCache|Shared Dictionary|blob_storage|Crashpad|component_crx_cache|VideoDecodeStats)$/, categoria: 'reconstruivel', incluir: false, motivo: 'cache do perfil legado do Electron', pastaInteira: true },
  { teste: /^Service Worker\/(CacheStorage|ScriptCache)$/, categoria: 'reconstruivel', incluir: false, motivo: 'cache do perfil legado do Electron', pastaInteira: true },
  { teste: /^(Cookies|Cookies-journal|Network|Trust Tokens|Trust Tokens-journal|TransportSecurity|Network Persistent State|SharedStorage|SharedStorage-wal)$/, categoria: 'sessao', incluir: false, motivo: 'cookies e estado de rede do perfil legado do Electron (tokens de sessão)', pastaInteira: true },
  { teste: /^(Local Storage|IndexedDB|Session Storage|WebStorage|Preferences|Local State)$/, categoria: 'importante', incluir: true, motivo: 'armazenamento do perfil legado do Electron (pode ter rascunhos; preservado até a transição humana)', pastaInteira: true },
  { teste: /(^|\/)\.DS_Store$/, categoria: 'reconstruivel', incluir: false, motivo: 'metadado do Finder' }
]

const classificar = (rel: string): Regra | null => REGRAS.find((r) => r.teste.test(rel)) ?? null

function tamanhoDaPasta(abs: string): number {
  let t = 0
  for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
    const p = path.join(abs, e.name)
    if (e.isSymbolicLink()) continue
    if (e.isDirectory()) t += tamanhoDaPasta(p)
    else if (e.isFile()) t += fs.statSync(p).size
  }
  return t
}

/**
 * Percorre a pasta de dados (sem seguir links) e devolve um item por arquivo incluído e um por exclusão.
 * Pastas incluídas por regra de pasta inteira são expandidas arquivo a arquivo (o manifesto tem checksum por
 * arquivo); pastas excluídas aparecem uma vez, com o tamanho total.
 */
export function inventariar(raiz: string): Item[] {
  const itens: Item[] = []
  const visitar = (relPasta: string, herdada: Regra | null): void => {
    const abs = path.join(raiz, relPasta)
    for (const e of fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const rel = relPasta ? `${relPasta}/${e.name}` : e.name
      const p = path.join(raiz, rel)
      const propria = classificar(rel)
      // dentro de pasta incluída inteira, só exclusões finas (ex.: .DS_Store) ainda valem
      const regra = propria && (!herdada || !propria.incluir) ? propria : herdada
      if (e.isSymbolicLink()) {
        itens.push({ caminho: rel, tipo: 'link', categoria: regra?.categoria ?? 'nao-classificado', incluir: false, motivo: 'link simbólico: não é seguido (o conteúdo de destino NÃO está no backup)', alvo: fs.readlinkSync(p) })
        continue
      }
      if (e.isDirectory()) {
        if (regra && !regra.incluir && (regra.pastaInteira || regra === propria)) {
          itens.push({ caminho: rel, tipo: 'pasta', categoria: regra.categoria, incluir: false, motivo: regra.motivo, tamanho: tamanhoDaPasta(p) })
          continue
        }
        visitar(rel, regra?.pastaInteira && regra.incluir ? regra : herdada)
        continue
      }
      if (!e.isFile()) {
        itens.push({ caminho: rel, tipo: 'arquivo', categoria: 'nao-classificado', incluir: false, motivo: 'não é arquivo regular (socket, fifo…)' })
        continue
      }
      const tamanho = fs.statSync(p).size
      if (regra) itens.push({ caminho: rel, tipo: 'arquivo', categoria: regra.categoria, incluir: regra.incluir, motivo: regra.motivo, tamanho })
      else itens.push({ caminho: rel, tipo: 'arquivo', categoria: 'nao-classificado', incluir: true, motivo: 'nenhuma regra reconhece: incluído por segurança (classifique-o)', tamanho })
    }
  }
  visitar('', null)
  return itens
}

/** Links cujo alvo sai da pasta de dados: o conteúdo deles não está no backup. */
export function linksExternos(raiz: string, itens: Item[]): Item[] {
  const real = fs.realpathSync(raiz)
  return itens.filter((i) => {
    if (i.tipo !== 'link' || !i.alvo) return false
    const alvo = path.resolve(path.dirname(path.join(raiz, i.caminho)), i.alvo)
    return !(alvo === real || alvo.startsWith(real + path.sep) || alvo === raiz || alvo.startsWith(raiz + path.sep))
  })
}
