import type { BancoSql } from './bancoSql'
import { normalizarSql } from './sqlNormalizado'

/**
 * Proteção contra perda silenciosa de dados nas migrações por módulo (docs/operacao/migracoes-por-modulo.md).
 *
 * Política: reconstruir tabela REFERENCIADA por chave estrangeira de outra tabela é bloqueado (não há caso real; o
 * procedimento oficial do SQLite exige desligar `foreign_keys` FORA da transação, o que a abertura do banco não
 * faz). Para o resto, três verificações, todas dentro do SAVEPOINT (recusa = nada aplicado):
 *  1. antes de cada comando: `DROP TABLE` e `ALTER TABLE … RENAME` de tabela referenciada por outra → recusa
 *     (com FKs ligadas o DROP apagaria os filhos em cascata; desligadas, deixaria órfãos);
 *  2. no fim de cada migração: índice, trigger ou view que existia e sumiu sem `DROP INDEX|TRIGGER|VIEW <nome>` explícito → recusa
 *     (uma reconstrução que esquece de recriar os índices e triggers);
 *  3. no fim de cada migração: tabela que existia e mudou de número de linhas sem ser alvo explícito de `DELETE`, `INSERT` ou
 *     `REPLACE` → recusa (cascata, trigger, cópia que perdeu linhas numa reconstrução). A contagem é só uma
 *     proteção a mais: os testes comparam também o conteúdo das tabelas que deviam ficar iguais.
 */
export class ErroDeProtecao extends Error {
  constructor(mensagem: string) {
    super(`[rickOS] ${mensagem}`)
    this.name = 'ErroDeProtecao'
  }
}

const ident = String.raw`(?:"((?:[^"]|"")+)"|\x60([^\x60]+)\x60|\[([^\]]+)\]|([a-z_][a-z0-9_$]*))`
const semEsquema = String.raw`(?:(?:main|temp|"main"|"temp"|\x60main\x60|\[main\])\.)?`
const nome = (m: RegExpMatchArray, i: number): string => (m[i] ?? m[i + 1] ?? m[i + 2] ?? m[i + 3] ?? '').replace(/""/g, '"').toLowerCase()
const casar = (sql: string, prefixo: string): string | null => {
  const m = normalizarSql(sql).match(new RegExp(`^${prefixo}\\s*${semEsquema}${ident}`))
  return m ? nome(m, 1) : null
}

/** Tabela alvo de cada tipo de comando (nomes em minúsculas). */
export function alvos(sql: string): { dropTabela?: string; renomeia?: string; escreve?: string; dropObjeto?: string } {
  const dropTabela = casar(sql, String.raw`drop table(?: if exists)?`)
  if (dropTabela) return { dropTabela }
  const dropObjeto = casar(sql, String.raw`drop (?:index|trigger|view)(?: if exists)?`)
  if (dropObjeto) return { dropObjeto }
  const alter = casar(sql, 'alter table')
  if (alter && /\srename\s+to\s/.test(` ${normalizarSql(sql)} `)) return { renomeia: alter }
  const escreve = casar(sql, String.raw`(?:delete from|insert(?: or \w+)? into|replace into)`)
  if (escreve) return { escreve }
  return {}
}

interface Foto {
  linhas: Map<string, number>
  objetos: Set<string>
}

const q = (n: string): string => `"${n.replace(/"/g, '""')}"`
const linhasDe = (b: BancoSql, sql: string): unknown[][] => b.exec(sql)[0]?.values ?? []

function foto(b: BancoSql): Foto {
  const tabelas = linhasDe(b, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").map((r) => String(r[0]))
  // o registro das migrações cresce por desenho (o executor grava nele)
  const linhas = new Map(tabelas.filter((t) => t.toLowerCase() !== 'rickos_migracoes').map((t) => [t.toLowerCase(), Number(linhasDe(b, `SELECT COUNT(*) FROM ${q(t)}`)[0][0])]))
  const objetos = new Set(linhasDe(b, "SELECT type || ':' || lower(name) FROM sqlite_master WHERE type IN ('index', 'trigger', 'view') AND name NOT LIKE 'sqlite_%'").map((r) => String(r[0])))
  return { linhas, objetos }
}

/** Tabelas referenciadas por chave estrangeira de OUTRA tabela (auto-referência não conta). */
function referenciadas(b: BancoSql): Set<string> {
  const pares = linhasDe(b, "SELECT lower(m.name), lower(f.\"table\") FROM sqlite_master m JOIN pragma_foreign_key_list(m.name) f WHERE m.type = 'table'")
  return new Set(pares.filter(([de, para]) => de !== para).map(([, para]) => String(para)))
}

export interface Protecao {
  antesDoComando(sql: string, chave: string): void
  verificarNoFim(chave: string): void
}

export function protegerDados(b: BancoSql, comandos: readonly string[]): Protecao {
  const antes = foto(b)
  const explicitos = { escritas: new Set<string>(), objetos: new Set<string>() }
  for (const s of comandos) {
    const a = alvos(s)
    if (a.escreve) explicitos.escritas.add(a.escreve)
    if (a.dropObjeto) explicitos.objetos.add(a.dropObjeto)
  }
  return {
    antesDoComando(sql, chave) {
      const a = alvos(sql)
      const tabela = a.dropTabela ?? a.renomeia
      if (tabela && referenciadas(b).has(tabela))
        throw new ErroDeProtecao(
          `migração ${chave}: ${a.dropTabela ? 'remover' : 'renomear'} a tabela ${tabela}, referenciada por chave estrangeira de outra tabela, está bloqueado (reconstrução de tabela referenciada não é suportada); nada foi aplicado`
        )
    },
    verificarNoFim(chave) {
      const depois = foto(b)
      const sumiram = [...antes.objetos].filter((o) => !depois.objetos.has(o) && !explicitos.objetos.has(o.split(':')[1]))
      if (sumiram.length) throw new ErroDeProtecao(`migração ${chave} removeria sem DROP explícito: ${sumiram.join(', ')} (reconstrução sem recriar índices, triggers ou views?); nada foi aplicado`)
      const mudaram = [...antes.linhas].filter(([t, n]) => depois.linhas.has(t) && depois.linhas.get(t) !== n && !explicitos.escritas.has(t)).map(([t, n]) => `${t} (${n} → ${depois.linhas.get(t)})`)
      if (mudaram.length) throw new ErroDeProtecao(`migração ${chave} mudaria o número de linhas de tabela que não é alvo explícito de DELETE/INSERT: ${mudaram.join(', ')}; nada foi aplicado`)
    }
  }
}
