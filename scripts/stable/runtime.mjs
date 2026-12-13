#!/usr/bin/env node
/**
 * Mostra ou fixa o Node do Stable (<inst>/node), validado contra o release atual.
 *
 *   node scripts/stable/runtime.mjs --instalacao <inst>                 # mostra o Node fixado e se é compatível
 *   node scripts/stable/runtime.mjs --instalacao <inst> --node <caminho> # valida e fixa (troca atômica do link)
 *
 * Use depois de atualizar/remover o Node (ex.: `nvm install 24` apagou a versão antiga) ou para sair do Node do
 * nvm para um Node do sistema. Não sobe nem para o Stable; o próximo início usa o Node novo.
 */
import fs from 'node:fs'
import path from 'node:path'
import { alvoDe, argumentos, executar, fixarNode, infoDoRelease, problemaDoNode, registrar, sair } from './comum.mjs'

executar(() => {
  const o = argumentos()
  if (!o.instalacao) sair('uso: runtime.mjs --instalacao <inst> [--node <caminho do node>]', 2)
  const inst = path.resolve(o.instalacao)
  if (!fs.existsSync(path.join(inst, 'atual'))) sair(`${inst}/atual ausente: não há release atual para validar o Node`)
  const info = infoDoRelease(fs.realpathSync(path.join(inst, 'atual')))
  if (o.node) {
    const antes = alvoDe(path.join(inst, 'node'))
    const novo = fixarNode(inst, o.node, info)
    registrar(inst, `runtime ${antes ?? 'nenhum'} -> ${novo}`)
    console.log(`Node do Stable: ${novo}`)
    return 0
  }
  const atual = alvoDe(path.join(inst, 'node'))
  if (!atual) sair(`${inst}/node não está fixado; use --node <caminho>`)
  const p = problemaDoNode(path.join(inst, 'node'), info)
  console.log(`Node do Stable: ${atual}${p ? `\nINCOMPATÍVEL: ${p}` : ' (compatível com o release atual)'}`)
  return p ? 1 : 0
})
