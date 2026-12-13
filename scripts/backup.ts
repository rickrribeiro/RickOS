/**
 * Backup do rickOS pela linha de comando (mesmos módulos do servidor: server/backup/).
 *
 *   npm run backup -- inventario                      # simulação: o que entra, o que fica de fora e por quê
 *   npm run backup -- executar [--motivo manual|pre-atualizacao|pre-operacao] [--preservar]
 *   npm run backup -- estado
 *   npm run backup -- inicializar                     # cria o repositório restic configurado (uma vez)
 *   npm run backup -- retencao                        # aplica a política de retenção configurada
 *   npm run backup -- verificar-restauracao <pasta>   # confere uma pasta restaurada pelo `restic restore`
 *
 * `executar` abre o banco (pega a trava de escritor): com um servidor rodando sobre a mesma pasta, recusa —
 * use o botão/RPC `backup:executar` do servidor nesse caso. No Stable, rode o bundle do release
 * (node dist-server/backup.js), nunca o checkout. Pasta de dados: RICKOS_ENV/RICKOS_DATA_DIR (server/ambiente.ts).
 */
import { ambiente, dataDir } from '../server/config'
import { exigirArtefatoDeRelease, infoBuild } from '../server/build'
import { exigirRuntime } from '../server/runtime'

const [cmd, ...resto] = process.argv.slice(2)
const flag = (n: string): boolean => resto.includes(n)
const valor = (n: string): string | null => {
  const i = resto.indexOf(n)
  return i >= 0 ? (resto[i + 1] ?? null) : null
}

async function main(): Promise<number> {
  exigirRuntime(infoBuild())
  if (ambiente() === 'stable') exigirArtefatoDeRelease()
  const servico = await import('../server/backup/servico')
  if (cmd === 'inventario') {
    const { inventariar, linksExternos } = await import('../server/backup/inventario')
    const itens = inventariar(dataDir())
    const ext = new Set(linksExternos(dataDir(), itens).map((i) => i.caminho))
    const mb = (b = 0): string => `${(b / 1048576).toFixed(1)} MB`
    const inc = itens.filter((i) => i.incluir)
    console.log(`SIMULAÇÃO — nada é gravado. Pasta: ${dataDir()}\n\nINCLUÍDOS: ${inc.length} arquivo(s), ${mb(inc.reduce((a, i) => a + (i.tamanho ?? 0), 0))}`)
    const nc = inc.filter((i) => i.categoria === 'nao-classificado')
    if (nc.length) console.log(`\n⚠ NÃO CLASSIFICADOS (incluídos por segurança; classifique-os):\n${nc.map((i) => `  ${i.caminho}`).join('\n')}`)
    console.log(`\nEXCLUÍDOS:\n${itens.filter((i) => !i.incluir && i.tipo !== 'link').map((i) => `  [${i.categoria}] ${i.caminho}${i.tamanho !== undefined ? ` (${mb(i.tamanho)})` : ''} — ${i.motivo}`).join('\n') || '  (nenhum)'}`)
    const links = itens.filter((i) => i.tipo === 'link')
    if (links.length) console.log(`\n⚠ LINKS SIMBÓLICOS (não seguidos; o conteúdo de destino NÃO entra):\n${links.map((i) => `  ${i.caminho} -> ${i.alvo}${ext.has(i.caminho) ? '  [FORA da pasta de dados: o backup recusa até você decidir]' : ''}`).join('\n')}`)
    return 0
  }
  if (cmd === 'executar') {
    const motivo = (valor('--motivo') ?? 'manual') as 'manual' | 'pre-atualizacao' | 'pre-operacao'
    if (!['manual', 'pre-atualizacao', 'pre-operacao'].includes(motivo)) throw new Error(`motivo inválido: ${motivo}`)
    const r = await servico.executarBackup(motivo, { preservar: flag('--preservar') })
    console.log(JSON.stringify(r.tentativa, null, 2))
    const { closeDb } = await import('../server/database/db')
    closeDb()
    return r.tentativa.ok ? 0 : 1
  }
  if (cmd === 'estado') {
    console.log(JSON.stringify({ configurado: !!servico.lerConfig(), ...servico.lerEstado() }, null, 2))
    return 0
  }
  if (cmd === 'inicializar' || cmd === 'retencao') {
    const c = servico.lerConfig()
    if (!c) throw new Error('backup/config.json ausente')
    const restic = await import('../server/backup/restic')
    if (cmd === 'inicializar') await restic.inicializar(c.restic)
    else await restic.aplicarRetencao(c.restic, c.retencao)
    console.log(`${cmd}: ok`)
    return 0
  }
  if (cmd === 'verificar-restauracao') {
    const pasta = resto[0]
    if (!pasta) throw new Error('informe a pasta restaurada')
    const { verificarRestaurado } = await import('../server/backup/captura')
    const r = await verificarRestaurado(pasta)
    console.log(r.ok ? `RESTAURAÇÃO ÍNTEGRA: ${r.manifesto?.componentes.length} arquivo(s), schema ${r.manifesto?.schema}` : `FALHOU:\n${r.problemas.map((p) => `  ${p}`).join('\n')}`)
    return r.ok ? 0 : 1
  }
  console.error('uso: npm run backup -- inventario|executar|estado|inicializar|retencao|verificar-restauracao')
  return 2
}

main().then(
  (c) => process.exit(c),
  (e: Error) => {
    console.error(`[backup] ${e.message}`)
    process.exit(1)
  }
)
