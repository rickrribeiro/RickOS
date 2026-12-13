#!/usr/bin/env node
/**
 * Promove um release preparado para a instalação Stable, com backup antes, verificação depois e volta
 * automática ao release anterior se a verificação falhar.
 *
 *   node scripts/stable/promover.mjs --instalacao <inst> --release <inst>/releases/<id>
 *        [--autorizar-migracao v<de>-v<para>] [--primeira-instalacao] [--sem-backup-confirmo-risco]
 *
 * Instalação: <inst>/stable.json ({ dataDir, port, host?, tokenArquivo? }), <inst>/releases/<id>/,
 * <inst>/atual → release em uso, <inst>/anterior → o de antes, <inst>/historico.log.
 * Recusa se: o Stable está rodando; a pasta de dados não está marcada como Stable; o banco é mais novo que o
 * release; há migração sem autorização exata; o backup pré-atualização falhou (salvo confirmação explícita).
 * Não inicia o Stable para uso: depois de verificar, encerra o servidor de verificação; suba-o do seu jeito
 * (<inst>/atual/bin/rickos-stable, LaunchAgent…).
 */
import fs from 'node:fs'
import path from 'node:path'
import { alvoDe, ambienteStable, apontar, argumentos, executar, infoDoRelease, lerInstalacao, registrar, sair, schemaDoBanco, servidorAtivo, verificarSubindo } from './comum.mjs'
import { spawnSync } from 'node:child_process'

executar(async () => {
  const o = argumentos()
  if (!o.instalacao || !o.release) sair('uso: promover.mjs --instalacao <inst> --release <inst>/releases/<id> [--autorizar-migracao vA-vB]', 2)
  const inst = path.resolve(o.instalacao)
  const rel = fs.realpathSync(path.resolve(o.release))
  const releases = fs.realpathSync(path.join(inst, 'releases'))
  if (path.dirname(rel) !== releases) sair(`o release precisa estar em ${releases}/ (prepare com --destino ${releases})`)
  const c = lerInstalacao(inst)
  const info = infoDoRelease(rel)

  // 1. pré-condições
  const pid = servidorAtivo(c.dataDir)
  if (pid) sair(`o Stable está rodando (pid ${pid}); encerre-o antes de promover`)
  let marcador = null
  try {
    marcador = JSON.parse(fs.readFileSync(path.join(c.dataDir, '.rickos-ambiente.json'), 'utf8'))
  } catch {
    /* sem marcador */
  }
  if (marcador?.ambiente !== 'stable') sair('a pasta de dados não está marcada como Stable (ver docs/operacao/stable.md, adotar-stable)')
  const schemaBanco = schemaDoBanco(c.dataDir)
  if (schemaBanco !== null && schemaBanco > info.schema) sair(`o banco está no schema ${schemaBanco}, mais novo que o release (${info.schema}): promover voltaria a versão`)
  const migracao = schemaBanco !== null && schemaBanco < info.schema ? `v${schemaBanco}-v${info.schema}` : null
  if (migracao && o['autorizar-migracao'] !== migracao) sair(`este release migra o banco ${migracao.replace('-', ' → ')}; autorize com --autorizar-migracao ${migracao}`)
  const atual = alvoDe(path.join(inst, 'atual'))
  if (!atual && !o['primeira-instalacao']) sair('não há release atual; para a primeira instalação use --primeira-instalacao')
  if (atual && fs.realpathSync(path.join(inst, 'atual')) === rel) sair('este release já é o atual')

  // 2. backup pré-atualização com o release ATUAL (o código que conhece o banco como está)
  if (atual) {
    const r = spawnSync(process.execPath, ['dist-server/backup.js', 'executar', '--motivo', 'pre-atualizacao'], { cwd: path.join(inst, 'atual'), env: ambienteStable(c), stdio: 'inherit' })
    if (r.status !== 0) {
      if (!o['sem-backup-confirmo-risco']) sair('o backup pré-atualização falhou; corrija-o (npm run backup -- estado) ou, por sua conta, use --sem-backup-confirmo-risco')
      console.warn('[release] AVISO: promovendo SEM backup pré-atualização (confirmado pelo usuário)')
    }
  }

  // 3. troca atômica dos links e verificação subindo o release novo
  const anteriorAntes = alvoDe(path.join(inst, 'anterior'))
  if (atual) apontar(path.join(inst, 'anterior'), atual)
  apontar(path.join(inst, 'atual'), path.relative(inst, rel))
  registrar(inst, `promover ${path.basename(rel)} (de ${atual ? path.basename(atual) : 'nenhum'}${migracao ? `, migração ${migracao}` : ''})`)
  const v = await verificarSubindo(rel, c, info.schema, migracao ? { RICKOS_AUTORIZAR_MIGRACAO: migracao } : {})
  if (v.ok) {
    registrar(inst, `verificado ${path.basename(rel)}`)
    console.log(`\npromovido: ${path.basename(rel)} (schema ${info.schema}). Suba o Stable: ${path.join(inst, 'atual', 'bin', 'rickos-stable')}`)
    return 0
  }

  // 4. falhou: volta os links; avisa se o banco já foi migrado
  if (atual) apontar(path.join(inst, 'atual'), atual)
  else fs.rmSync(path.join(inst, 'atual'), { force: true })
  if (anteriorAntes) apontar(path.join(inst, 'anterior'), anteriorAntes)
  else if (atual) fs.rmSync(path.join(inst, 'anterior'), { force: true })
  registrar(inst, `FALHOU ${path.basename(rel)}: ${v.motivo}; links restaurados`)
  const agora = schemaDoBanco(c.dataDir)
  let dica = ''
  if (agora !== schemaBanco) {
    const pre = fs.readdirSync(c.dataDir).filter((f) => f.startsWith(`pre-migracao-v${schemaBanco}-`)).sort().pop()
    dica = `\nO banco JÁ foi migrado (schema ${schemaBanco} → ${agora}) e o release anterior não o abre. Restaure a cópia pré-migração:\n  node scripts/stable/rollback.mjs --instalacao ${inst} --somente-banco --restaurar-banco ${pre ? path.join(c.dataDir, pre) : '<pre-migracao-*.db>'}`
  }
  sair(`verificação falhou: ${v.motivo}. O release anterior continua como atual.${dica}`)
})
