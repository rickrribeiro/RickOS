import crypto from 'node:crypto'
import type { BancoSql } from './bancoSql'
import { protegerDados } from './protecaoDeMigracao'
import { foraDeLiterais, normalizarSql } from './sqlNormalizado'

/**
 * Migrações por módulo (Fase 3, entrega 3.7; docs/operacao/migracoes-por-modulo.md).
 *
 * As migrações centrais (`MIGRATIONS` em db.ts, chaveadas por `PRAGMA user_version`) ficam congeladas em v53
 * (`VERSAO_LEGADA`). Daqui para a frente cada módulo declara as suas no manifesto do servidor, com id estável
 * `<modulo>:<id>`. O executor aplica as pendentes, numa ordem determinística, dentro da transação de abertura, e
 * registra cada uma em `rickos_migracoes` com o checksum do SQL normalizado.
 *
 * Nível do schema: `user_version = VERSAO_LEGADA + número de migrações de módulo aplicadas`. Assim tudo o que já
 * interpreta `user_version` continua valendo: um build antigo recusa pelo cabeçalho um banco com migração que ele
 * não conhece (o 341ee46 abre até v53), a reversão de motor (`--schema-maximo 53`) recusa, a promoção do Stable
 * pede `RICKOS_AUTORIZAR_MIGRACAO=v<de>-v<para>` e o rollback.mjs exige a cópia pré-migração.
 *
 * Ativação preguiçosa: enquanto nenhum módulo declara migração, nada muda no banco (sem tabela de registro, sem
 * mudar `user_version`, mesmo fingerprint).
 */

export interface MigracaoDeModulo {
  /** Estável e único no módulo: minúsculas, dígitos e hífen (ex.: `0001-indice-por-status`). Nunca renomeie. */
  id: string
  descricao: string
  /** Comandos SQL, um por item, sem transação nem PRAGMA (a abertura já está numa transação). */
  sql: readonly string[]
  /** Outras migrações que precisam vir antes: `<modulo>:<id>`. As anteriores do mesmo módulo já vêm antes. */
  dependeDe?: readonly string[]
}

export interface MigracoesDoModulo {
  /** Id do módulo (o do manifesto). */
  modulo: string
  migracoes: readonly MigracaoDeModulo[]
}

/** Migração na ordem global de aplicação. */
export interface MigracaoOrdenada extends MigracaoDeModulo {
  modulo: string
  chave: string
  checksum: string
  /** Chaves que têm de estar aplicadas antes: a anterior do mesmo módulo e as de `dependeDe`. */
  deps: string[]
}

export class ErroDeMigracao extends Error {
  constructor(mensagem: string) {
    super(`[rickOS] ${mensagem}`)
    this.name = 'ErroDeMigracao'
  }
}

// SQL normalizado (checksum e fingerprint que não mudam com reformatação): ./sqlNormalizado.ts
export { normalizarSql } from './sqlNormalizado'

export function checksumDaMigracao(m: MigracaoDeModulo): string {
  return crypto.createHash('sha256').update(JSON.stringify(m.sql.map(normalizarSql))).digest('hex')
}

/**
 * Fingerprint do schema: objetos (tipo, nome, tabela, SQL normalizado) em ordem, sem depender da ordem de criação
 * nem de reformatação do DDL. Não inclui `user_version` nem dados.
 */
export function impressaoDoSchema(b: BancoSql): string {
  const linhas = (b.exec("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'")[0]?.values ?? []).map(
    ([t, n, tb, s]) => `${String(t)}|${String(n)}|${String(tb)}|${s == null ? '' : normalizarSql(String(s))}`
  )
  return crypto.createHash('sha256').update(linhas.sort().join('\n')).digest('hex')
}

// ── Validação e ordem ──────────────────────────────────────────────────────────────────────────────────────────

const PROIBIDO = /^(begin|commit|end|rollback|savepoint|release|attach|detach|vacuum|pragma|reindex)\b/

/**
 * Valida e ordena as migrações de todos os módulos (os módulos já vêm na ordem do registro). Ordem: topológica
 * pelas dependências (as anteriores do mesmo módulo contam como dependência), desempate pela ordem do módulo no
 * registro e pela posição no módulo. Qualquer problema: ErroDeMigracao com todos eles.
 */
export function ordenarMigracoes(modulos: readonly MigracoesDoModulo[]): MigracaoOrdenada[] {
  const problemas: string[] = []
  const todas: (MigracaoOrdenada & { peso: [number, number] })[] = []
  const vistas = new Set<string>()
  modulos.forEach((mod, im) => {
    mod.migracoes.forEach((m, ip) => {
      const chave = `${mod.modulo}:${m.id}`
      if (!/^[a-z0-9][a-z0-9-]*$/.test(m.id)) problemas.push(`${chave}: id inválido (minúsculas, dígitos e hífen)`)
      if (vistas.has(chave)) problemas.push(`${chave}: declarada duas vezes`)
      vistas.add(chave)
      if (!m.sql.length) problemas.push(`${chave}: sem comandos`)
      for (const s of m.sql) {
        const n = normalizarSql(s)
        if (!n) problemas.push(`${chave}: comando vazio`)
        if (PROIBIDO.test(n)) problemas.push(`${chave}: comando proibido numa migração de módulo (${n.split(' ')[0]})`)
        // `;` só é separador fora de literais e fora do corpo BEGIN … END de um CREATE TRIGGER
        if (!/^create (?:temp |temporary )?trigger\b/.test(n) && foraDeLiterais(n).includes(';')) problemas.push(`${chave}: um comando por item (há ";" no meio)`)
      }
      const anterior = ip > 0 ? [`${mod.modulo}:${mod.migracoes[ip - 1].id}`] : []
      todas.push({ ...m, modulo: mod.modulo, chave, checksum: checksumDaMigracao(m), peso: [im, ip], deps: [...anterior, ...(m.dependeDe ?? [])] })
    })
  })
  for (const m of todas) for (const d of m.deps) if (!vistas.has(d)) problemas.push(`${m.chave}: depende de ${d}, que não existe`)
  if (problemas.length) throw new ErroDeMigracao(`migrações de módulo inválidas:\n  - ${problemas.join('\n  - ')}`)

  const pendentes = new Map(todas.map((m) => [m.chave, m]))
  const feitas = new Set<string>()
  const ordem: MigracaoOrdenada[] = []
  while (pendentes.size) {
    const prontas = [...pendentes.values()].filter((m) => m.deps.every((d) => feitas.has(d))).sort((a, b) => a.peso[0] - b.peso[0] || a.peso[1] - b.peso[1])
    if (!prontas.length) throw new ErroDeMigracao(`ciclo de dependências entre migrações: ${[...pendentes.keys()].sort().join(', ')}`)
    const m = prontas[0]
    pendentes.delete(m.chave)
    feitas.add(m.chave)
    const { peso: _p, ...limpa } = m
    ordem.push(limpa)
  }
  return ordem
}

// ── Fonte das migrações (os manifestos dos módulos) ────────────────────────────────────────────────────────────

let carregadas: MigracaoOrdenada[] | null = null
let passosLegados: ReadonlyMap<number, (db: BancoSql) => void> | null = null

/**
 * Lê as migrações dos manifestos (server/modulos.ts) e valida. Import dinâmico: o banco não depende, em tempo de
 * carga, do código dos módulos (sem ciclo). Chamado na abertura do banco e por quem precisa de `versaoAlvo()`.
 */
export async function prepararMigracoesDeModulos(): Promise<void> {
  if (carregadas && passosLegados) return
  const { modulosDoServidor } = await import('../modulos')
  const modulos = modulosDoServidor()
  // o registro já recusa o mesmo número em dois módulos (identidade `passoDeMigracaoLegada`)
  passosLegados ??= new Map(modulos.flatMap((m) => Object.entries(m.passosDeMigracaoLegada ?? {}).map(([v, f]) => [Number(v), f] as const)))
  carregadas ??= ordenarMigracoes(modulos.map((m) => ({ modulo: m.id, migracoes: m.migracoes ?? [] })))
}

/**
 * Passo de uma migração central antiga que roda código de um módulo (`passosDeMigracaoLegada` do manifesto). Falta
 * = erro alto: rodar a migração sem o passo deixaria o banco no nível novo com os dados velhos.
 */
export function passoDeMigracaoLegada(versao: number): (db: BancoSql) => void {
  if (!passosLegados) throw new ErroDeMigracao('migrações de módulo não carregadas: chame prepararMigracoesDeModulos() antes de abrir o banco')
  const passo = passosLegados.get(versao)
  if (!passo) throw new ErroDeMigracao(`a migração central v${versao} precisa do passo de um módulo e nenhum manifesto o declara; nada foi gravado`)
  return passo
}

/** Só testes e ferramentas: usa esta lista no lugar dos manifestos (null volta a ler dos manifestos). */
export function usarMigracoesDeModulos(modulos: readonly MigracoesDoModulo[] | null): void {
  carregadas = modulos ? ordenarMigracoes(modulos) : null
}

/** As migrações de módulo deste build, em ordem. Exige `prepararMigracoesDeModulos()` antes (falha alto, não chuta). */
export function migracoesDeModulos(): MigracaoOrdenada[] {
  if (!carregadas) throw new ErroDeMigracao('migrações de módulo não carregadas: chame prepararMigracoesDeModulos() antes de abrir ou de consultar a versão do schema')
  return carregadas
}

// ── Executor ───────────────────────────────────────────────────────────────────────────────────────────────────

export const TABELA_REGISTRO = 'rickos_migracoes'

const DDL_REGISTRO = `CREATE TABLE IF NOT EXISTS rickos_migracoes (
  chave TEXT PRIMARY KEY,
  modulo TEXT NOT NULL,
  id TEXT NOT NULL,
  checksum TEXT NOT NULL,
  ordem INTEGER NOT NULL,
  nivel INTEGER NOT NULL,
  aplicadaEm TEXT NOT NULL
)`

export interface Aplicada {
  chave: string
  checksum: string
  ordem: number
}

const userVersion = (b: BancoSql): number => Number(b.exec('PRAGMA user_version')[0]?.values?.[0]?.[0] ?? 0)
const existeRegistro = (b: BancoSql): boolean => (b.exec(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '${TABELA_REGISTRO}'`)[0]?.values.length ?? 0) > 0

/** O que já foi aplicado neste banco (vazio sem a tabela de registro). Só lê. */
export function aplicadas(b: BancoSql): Aplicada[] {
  if (!existeRegistro(b)) return []
  return (b.exec(`SELECT chave, checksum, ordem FROM ${TABELA_REGISTRO} ORDER BY ordem`)[0]?.values ?? []).map(([chave, checksum, ordem]) => ({ chave: String(chave), checksum: String(checksum), ordem: Number(ordem) }))
}

/**
 * Confere o banco contra as migrações deste build, sem gravar: nível coerente com o registro, nenhuma migração
 * aplicada que este build não conhece (banco de um build mais novo, ou migração removida do código) e nenhuma
 * alterada depois de aplicada (checksum). Devolve as pendentes, na ordem.
 */
export function pendentes(b: BancoSql, versaoLegada: number, migracoes: readonly MigracaoOrdenada[]): MigracaoOrdenada[] {
  const nivel = userVersion(b)
  const feitas = aplicadas(b)
  if (nivel > versaoLegada && !existeRegistro(b)) throw new ErroDeMigracao(`banco no nível v${nivel} sem o registro de migrações de módulo (${TABELA_REGISTRO}): arquivo inconsistente ou de outro build; nada foi gravado`)
  if (feitas.length && nivel !== versaoLegada + feitas.length)
    throw new ErroDeMigracao(`banco no nível v${nivel} com ${feitas.length} migração(ões) de módulo registradas (esperado v${versaoLegada + feitas.length}): arquivo inconsistente; nada foi gravado`)
  const porChave = new Map(migracoes.map((m) => [m.chave, m]))
  const desconhecidas = feitas.filter((f) => !porChave.has(f.chave)).map((f) => f.chave)
  if (desconhecidas.length) throw new ErroDeMigracao(`o banco tem migração(ões) que este build não conhece (${desconhecidas.join(', ')}): ele veio de um build mais novo. Use um build compatível ou restaure a cópia pré-migração; nada foi gravado`)
  const alteradas = feitas.filter((f) => porChave.get(f.chave)!.checksum !== f.checksum).map((f) => f.chave)
  if (alteradas.length) throw new ErroDeMigracao(`migração(ões) alterada(s) depois de aplicada(s): ${alteradas.join(', ')}. Migração aplicada não se edita: crie uma nova; nada foi gravado`)
  const feitasSet = new Set(feitas.map((f) => f.chave))
  // O aplicado não precisa ser prefixo da ordem canônica (módulos evoluem independentes), mas cada aplicada tem de
  // ter as dependências aplicadas: senão a pendente rodaria DEPOIS de quem depende dela.
  const semDependencia = feitas.flatMap((f) => porChave.get(f.chave)!.deps.filter((d) => !feitasSet.has(d)).map((d) => `${f.chave} → ${d}`))
  if (semDependencia.length) throw new ErroDeMigracao(`histórico de migrações incompatível com este build: aplicada(s) sem a dependência aplicada (${semDependencia.join(', ')}); nada foi gravado`)
  return migracoes.filter((m) => !feitasSet.has(m.chave))
}

/**
 * Aplica as pendentes, em ordem, dentro de um SAVEPOINT (tudo ou nada; dentro da transação de abertura no motor
 * nativo, em memória no sql.js). Nada pendente: não toca em nada (ativação preguiçosa). Chaves estrangeiras: uma
 * migração não pode deixar mais violações do que havia antes.
 */
export function aplicarMigracoesDeModulos(b: BancoSql, versaoLegada: number, migracoes: readonly MigracaoOrdenada[], agora = new Date()): MigracaoOrdenada[] {
  const fila = pendentes(b, versaoLegada, migracoes)
  if (!fila.length) return []
  const violacoesFk = (): number => b.exec('PRAGMA foreign_key_check')[0]?.values.length ?? 0
  const fkAntes = violacoesFk()
  b.run('SAVEPOINT rickos_migracoes_modulos')
  try {
    b.run(DDL_REGISTRO)
    let ordem = aplicadas(b).length
    for (const m of fila) {
      // foto e conferência POR MIGRAÇÃO: o DELETE/INSERT explícito de uma migração não autoriza a mudança de linhas
      // da mesma tabela em outra migração da mesma fila
      const protecao = protegerDados(b, m.sql)
      for (const s of m.sql) {
        protecao.antesDoComando(s, m.chave)
        try {
          b.run(s)
        } catch (e) {
          throw new ErroDeMigracao(`migração ${m.chave} falhou: ${e instanceof Error ? e.message : String(e)}; nada foi aplicado`)
        }
      }
      protecao.verificarNoFim(m.chave)
      ordem++
      b.run(`INSERT INTO ${TABELA_REGISTRO} (chave, modulo, id, checksum, ordem, nivel, aplicadaEm) VALUES (?, ?, ?, ?, ?, ?, ?)`, [m.chave, m.modulo, m.id, m.checksum, ordem, versaoLegada + ordem, agora.toISOString()])
    }
    const fkDepois = violacoesFk()
    if (fkDepois > fkAntes) throw new ErroDeMigracao(`as migrações de módulo deixariam ${fkDepois - fkAntes} violação(ões) de chave estrangeira; nada foi aplicado`)
    // nível = legado + aplicadas (inteiro derivado do próprio registro: seguro para PRAGMA, que não aceita parâmetro)
    b.run(`PRAGMA user_version = ${Number(versaoLegada + ordem)}`)
    b.run('RELEASE rickos_migracoes_modulos')
  } catch (e) {
    try {
      b.run('ROLLBACK TO rickos_migracoes_modulos')
      b.run('RELEASE rickos_migracoes_modulos')
    } catch {
      /* a transação externa já foi desfeita */
    }
    throw e
  }
  return fila
}
