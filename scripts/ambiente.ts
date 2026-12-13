/**
 * Marcadores de ambiente da pasta de dados (server/ambiente.ts). Operação HUMANA e explícita:
 *
 *   npm run ambiente -- estado <pasta>
 *   npm run ambiente -- marcar-development <pasta> --confirmo-dados-sinteticos
 *   npm run ambiente -- adotar-stable <pasta> --backup-validado
 *
 * `adotar-stable` é o passo que transforma a pasta legada (dados reais) em pasta do Stable: só depois de um
 * backup externo validado e com nenhum servidor rodando sobre ela. Agentes não executam este comando.
 * Nada aqui abre, lê ou altera o banco: só o marcador `.rickos-ambiente.json`.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { canonico, gravarMarcador, lerMarcador, pastaLegadaPadrao } from '../server/ambiente'
import { estadoDaTrava } from '../server/database/trava'

function sair(msg: string, codigo = 1): never {
  ;(codigo === 0 ? console.log : console.error)(msg)
  process.exit(codigo)
}

const [cmd, alvo, ...flags] = process.argv.slice(2)
if (!cmd || !alvo) sair('uso: npm run ambiente -- estado|marcar-development|adotar-stable <pasta absoluta> [--confirmo-dados-sinteticos | --backup-validado]', 2)
if (!path.isAbsolute(alvo)) sair(`a pasta precisa ser absoluta: ${alvo}`, 2)
const real = canonico(alvo)
const legado = canonico(pastaLegadaPadrao())
const ehLegado = real === legado

if (cmd === 'estado') {
  const m = lerMarcador(real)
  const trava = fs.existsSync(path.join(real, 'timetracker.db')) ? estadoDaTrava(path.join(real, 'timetracker.db')) : null
  sair(
    [
      `pasta: ${real}${ehLegado ? ' (pasta padrão das versões antigas)' : ''}`,
      `marcador: ${m ? `${m.ambiente} (desde ${m.criadoEm})` : 'nenhum'}`,
      `trava de escritor: ${trava ? trava.situacao : 'sem banco'}`
    ].join('\n'),
    0
  )
}

if (!fs.existsSync(real) || !fs.statSync(real).isDirectory()) sair(`pasta inexistente: ${real}`)
const atual = lerMarcador(real)
if (atual) sair(`a pasta já está marcada como ${atual.ambiente}; nada foi alterado (remover ou trocar um marcador é decisão manual).`)

if (cmd === 'marcar-development') {
  if (!flags.includes('--confirmo-dados-sinteticos')) sair('recusado: marcar uma pasta existente como development exige --confirmo-dados-sinteticos (ela não pode conter dados reais).')
  if (ehLegado || real.startsWith(legado + path.sep) || legado.startsWith(real + path.sep)) sair('recusado: é (ou contém) a pasta de dados reais.')
  gravarMarcador(real, 'development')
  sair(`marcada como development: ${real}`, 0)
}

if (cmd === 'adotar-stable') {
  if (!flags.includes('--backup-validado')) sair('recusado: adotar uma pasta como Stable exige --backup-validado (backup externo verificado ANTES; ver docs/operacao/stable.md).')
  const tmps = [os.tmpdir(), '/tmp', '/var/tmp'].map(canonico)
  if (tmps.some((t) => real.startsWith(t + path.sep)) && !process.env.RICKOS_PERMITIR_STABLE_TEMPORARIO) sair('recusado: pasta temporária não vira Stable (RICKOS_PERMITIR_STABLE_TEMPORARIO=1 só para ensaios sintéticos).')
  const db = path.join(real, 'timetracker.db')
  if (fs.existsSync(db)) {
    const t = estadoDaTrava(db)
    if (t.situacao === 'ativa' || t.situacao === 'indeterminada') sair(`recusado: trava de escritor ${t.situacao} (${t.detalhe}). Pare o servidor antes.`)
  }
  gravarMarcador(real, 'stable')
  sair(`adotada como Stable: ${real}\nDaqui em diante só um servidor com RICKOS_ENV=stable e RICKOS_DATA_DIR=<esta pasta> a abre; Development e testes a recusam.`, 0)
}

sair(`comando desconhecido: ${cmd}`, 2)
