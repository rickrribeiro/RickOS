#!/usr/bin/env node
/**
 * Volta o Stable ao release anterior (<inst>/anterior), opcionalmente restaurando a cópia pré-migração do banco.
 *
 *   node scripts/stable/rollback.mjs --instalacao <inst> [--restaurar-banco <dados>/pre-migracao-vA-vB-*.db]
 *   node scripts/stable/rollback.mjs --instalacao <inst> --somente-banco --restaurar-banco <arquivo>
 *
 * Se o banco já está num schema mais novo que o release anterior, o rollback exige --restaurar-banco: o banco
 * atual é guardado como timetracker.db.pos-rollback-<data> (nada é apagado) e a cópia vira o banco (troca
 * atômica). O que foi gravado depois da migração fica só nessa cópia guardada.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { alvoDe, apontar, argumentos, executar, infoDoRelease, lerInstalacao, migracoesDoBanco, nodeDaInstalacao, problemasDoConjunto, registrar, sair, schemaDoBanco, servidorAtivo, verificarSubindo } from './comum.mjs'

function schemaDoArquivo(arq) {
  const b = Buffer.alloc(100)
  const fd = fs.openSync(arq, 'r')
  try {
    if (fs.readSync(fd, b, 0, 100, 0) < 100 || b.subarray(0, 16).toString('latin1') !== 'SQLite format 3\0') sair(`${arq} não é um banco SQLite válido`)
  } finally {
    fs.closeSync(fd)
  }
  return b.readUInt32BE(60)
}

function restaurarBanco(c, arq, info) {
  const dados = fs.realpathSync(c.dataDir)
  const real = fs.realpathSync(arq)
  if (path.dirname(real) !== dados || !/^pre-migracao-v\d+-v\d+-.*\.db$/.test(path.basename(real))) sair('--restaurar-banco precisa ser uma cópia pre-migracao-*.db da própria pasta de dados')
  const s = schemaDoArquivo(real)
  if (s > info.schema) sair(`a cópia está no schema ${s}, mais novo que o release (${info.schema})`)
  const conjunto = problemasDoConjunto(migracoesDoBanco(real, info.versaoLegada), info)
  if (conjunto.length) sair(`a cópia também não é compatível com o release: ${conjunto.join('; ')}`)
  const banco = path.join(dados, 'timetracker.db')
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '')
  const guardado = path.join(dados, `timetracker.db.pos-rollback-${stamp}-${crypto.randomBytes(2).toString('hex')}.db`)
  const tmp = path.join(dados, `timetracker.db.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`)
  fs.copyFileSync(real, tmp, fs.constants.COPYFILE_EXCL)
  fs.chmodSync(tmp, 0o600)
  const fd = fs.openSync(tmp, 'r')
  fs.fsyncSync(fd)
  fs.closeSync(fd)
  fs.linkSync(banco, guardado) // o banco atual continua existindo com outro nome
  fs.renameSync(tmp, banco)
  return { guardado, schema: s }
}

executar(async () => {
  const o = argumentos()
  if (!o.instalacao) sair('uso: rollback.mjs --instalacao <inst> [--restaurar-banco <pre-migracao-*.db>] [--somente-banco]', 2)
  const inst = path.resolve(o.instalacao)
  const c = lerInstalacao(inst)
  const pid = servidorAtivo(c.dataDir)
  if (pid) sair(`o Stable está rodando (pid ${pid}); encerre-o antes do rollback`)
  // WAL (motor nativo): escritas confirmadas só no -wal seriam ignoradas por um release sql.js e, numa restauração,
  // aplicadas por cima do arquivo restaurado (o SQLite não confere a que banco o WAL pertence). Recusa sem tocar em
  // nada; nunca apaga -wal/-shm à mão. Voltar do motor nativo para o sql.js: scripts/motor-banco.ts reverter antes.
  const wal = path.join(fs.realpathSync(c.dataDir), 'timetracker.db-wal')
  if (fs.existsSync(wal) && fs.statSync(wal).size > 0) sair(`${path.basename(wal)} tem escritas que ainda não foram para o arquivo principal (encerramento sem checkpoint). Abra e encerre o release atual normalmente (ou rode scripts/motor-banco.ts reverter) e repita; nada foi alterado`)
  const alvoLink = o['somente-banco'] ? 'atual' : 'anterior'
  const destino = alvoDe(path.join(inst, alvoLink))
  if (!destino) sair(`não há release ${alvoLink} para voltar`)
  const relDestino = fs.realpathSync(path.join(inst, alvoLink))
  const info = infoDoRelease(relDestino)
  const node = nodeDaInstalacao(inst, info) // o release de destino roda com o Node fixado (validado antes de mexer)
  const schemaBanco = schemaDoBanco(c.dataDir)
  let restaurado = null
  // nível maior OU mesmo nível com outro conjunto de migrações por módulo: o release de destino não abre o banco
  const conjunto = problemasDoConjunto(migracoesDoBanco(path.join(c.dataDir, 'timetracker.db'), info.versaoLegada), info)
  if (conjunto.length && !o['restaurar-banco']) sair(`o release ${path.basename(relDestino)} não abre as migrações por módulo do banco (${conjunto.join('; ')}): informe --restaurar-banco <pre-migracao-v*-v*-*.db> compatível com ele`)
  if (conjunto.length || (schemaBanco !== null && schemaBanco > info.schema)) {
    // acima de v53 há migração por módulo (nível = 53 + migrações aplicadas); a cópia certa é a do salto que passou
    // do nível do release (pre-migracao-v<release>-v<...>), feita na abertura que aplicou as migrações
    if (!o['restaurar-banco']) sair(`o banco está no schema ${schemaBanco} e o release ${path.basename(relDestino)} só abre até ${info.schema}: informe --restaurar-banco <pre-migracao-v${info.schema}-v*-*.db> (a cópia feita quando o banco saiu do nível ${info.schema})`)
    restaurado = restaurarBanco(c, o['restaurar-banco'], info)
    registrar(inst, `banco restaurado de ${path.basename(o['restaurar-banco'])} (schema ${restaurado.schema}); o anterior ficou em ${path.basename(restaurado.guardado)}`)
  } else if (o['restaurar-banco']) sair('o banco já é compatível com o release de destino; nada a restaurar')

  if (!o['somente-banco']) {
    const atual = alvoDe(path.join(inst, 'atual'))
    apontar(path.join(inst, 'atual'), destino)
    if (atual) apontar(path.join(inst, 'anterior'), atual)
    registrar(inst, `rollback para ${path.basename(relDestino)} (de ${atual ? path.basename(atual) : 'nenhum'})`)
  }
  const v = await verificarSubindo(relDestino, c, info.schema, {}, 60_000, node)
  if (!v.ok) sair(`o release ${path.basename(relDestino)} não passou na verificação: ${v.motivo}`)
  console.log(`\nrollback concluído: ${path.basename(relDestino)} (schema ${info.schema})${restaurado ? `\nbanco restaurado; o que existia antes ficou em ${restaurado.guardado}` : ''}`)
  return 0
})
