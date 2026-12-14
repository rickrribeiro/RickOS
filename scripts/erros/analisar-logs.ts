/**
 * CLI da análise de erros em runtime (Fase 7.1; usada pela skill /analisar-logs; docs/operacao/erros-em-runtime.md).
 * Pasta de dados: a mesma regra do servidor (RICKOS_ENV / RICKOS_DATA_DIR, server/ambiente.ts). Só lê e altera
 * `<pasta de dados>/logs/erros/`. Repositório das issues: SEMPRE o do remoto `origin` deste checkout.
 *
 * Rodados pelo USUÁRIO (tocam a pasta de dados; no Stable, com `!` no prompt do agente):
 *   npm run -s erros -- preparar [--todos] [--json]   fecha o ativo, congela o lote e mostra os grupos
 *   npm run -s erros -- resumo [--todos] [--json]     grupos pendentes do lote congelado
 *   npm run -s erros -- concluir <fp> --desfecho esperado|externo
 *   npm run -s erros -- concluir <fp> --desfecho issue --issue <url>
 *                                                     confere a issue com o gh (repositório e marcador) e limpa o grupo
 *   npm run -s erros -- estado                        pasta, arquivos e o lote congelado
 * Rodado pelo AGENTE (não toca a pasta de dados):
 *   npm run -s erros -- publicar <fp> --titulo "..." --corpo-arquivo <arquivo>
 *                                                     cria a issue no repositório autorizado e imprime a URL
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { ambiente, dataDir } from '../../server/config'
import { ATIVO, arquivoProprio, listarLotes, pastaDeErros } from '../../server/erros/armazenamento'
import { agrupar, concluirGrupo, confirmarIssueEConcluir, estadoDaAnalise, prepararAnalise, publicarIssue, repoDoRemoto, resumoEmTexto, type ExecutorGh } from '../../server/erros/analise'

const args = process.argv.slice(2)
const cmd = args[0]
const flag = (n: string): boolean => args.includes(`--${n}`)
const opcao = (n: string): string | undefined => {
  const i = args.indexOf(`--${n}`)
  return i >= 0 ? args[i + 1] : undefined
}

const gh: ExecutorGh = (a) =>
  new Promise((resolve) => {
    execFile('gh', a, { timeout: 60_000, maxBuffer: 1024 * 1024 }, (e, saida, erro) => {
      const codigo = e ? (typeof (e as { code?: unknown }).code === 'number' ? ((e as { code: number }).code) : 1) : 0
      resolve({ codigo, saida: String(saida), erro: String(erro) })
    })
  })

function mostrar(pasta: string, todos: boolean, json: boolean): void {
  const e = estadoDaAnalise(pasta)
  if (!e) {
    console.log('Nenhuma análise preparada. Rode: npm run -s erros -- preparar')
    return
  }
  const r = agrupar(pasta, e)
  if (json) console.log(JSON.stringify(r, null, 1))
  else console.log(resumoEmTexto(r, todos ? Number.MAX_SAFE_INTEGER : 30))
}

/** Repositório autorizado: o do `origin` deste checkout (nunca vem de argumento nem do log). */
function repoAutorizado(): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('git', ['remote', 'get-url', 'origin'], { timeout: 10_000 }, (e, saida) => {
      const repo = e ? null : repoDoRemoto(String(saida))
      if (repo) resolve(repo)
      else reject(new Error('o remoto origin deste checkout não é um repositório do GitHub'))
    })
  })
}

async function main(): Promise<number> {
  if (cmd === 'publicar') {
    const fp = args[1] ?? ''
    const titulo = opcao('titulo')
    const corpoArq = opcao('corpo-arquivo')
    if (!titulo || !corpoArq) {
      console.error('uso: publicar <fp> --titulo "..." --corpo-arquivo <arquivo>')
      return 2
    }
    const repo = await repoAutorizado()
    const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-issue-')), 'corpo.md')
    try {
      const url = await publicarIssue({ fp, titulo, corpo: fs.readFileSync(corpoArq, 'utf8'), repo }, gh, tmp)
      console.log(`issue criada: ${url}`)
      console.log(`limpeza (o usuário roda): npm run -s erros -- concluir ${fp} --desfecho issue --issue ${url}`)
      return 0
    } finally {
      fs.rmSync(path.dirname(tmp), { recursive: true, force: true })
    }
  }
  const pasta = pastaDeErros(dataDir())
  console.error(`[erros] ambiente: ${ambiente()} · pasta: logs/erros da pasta de dados desse ambiente`)
  switch (cmd) {
    case 'preparar': {
      const e = prepararAnalise(pasta)
      console.error(`[erros] lote congelado: ${e.lotes.length} arquivo(s), ${e.lotes.reduce((s, l) => s + l.bytes, 0)} bytes`)
      mostrar(pasta, flag('todos'), flag('json'))
      return 0
    }
    case 'resumo':
      mostrar(pasta, flag('todos'), flag('json'))
      return 0
    case 'concluir': {
      const desfecho = opcao('desfecho')
      if (desfecho === 'issue') {
        const url = opcao('issue') ?? ''
        console.log(`grupo concluído (issue) · linhas removidas: ${await confirmarIssueEConcluir(pasta, args[1] ?? '', url, await repoAutorizado(), gh)}`)
        return 0
      }
      if (desfecho !== 'esperado' && desfecho !== 'externo') {
        console.error('uso: concluir <fp> --desfecho esperado|externo  |  concluir <fp> --desfecho issue --issue <url>')
        return 2
      }
      console.log(`grupo concluído (${desfecho}) · linhas removidas: ${concluirGrupo(pasta, args[1] ?? '', desfecho)}`)
      return 0
    }
    case 'estado': {
      const ativo = arquivoProprio(pasta, ATIVO)
      const lotes = listarLotes(pasta)
      const e = estadoDaAnalise(pasta)
      console.log(`ativo: ${ativo ? `${ativo.size} bytes` : 'vazio'} · lotes fechados: ${lotes.length} (${lotes.reduce((s, l) => s + l.bytes, 0)} bytes)`)
      console.log(e ? `análise congelada em ${e.criadoEm}: ${e.lotes.length} lote(s), ${Object.keys(e.concluidos).length} grupo(s) concluído(s)` : 'nenhuma análise congelada')
      return 0
    }
    default:
      console.error('comandos: preparar | resumo | concluir | estado | publicar (ver o topo de scripts/erros/analisar-logs.ts)')
      return 2
  }
}

main().then(
  (c) => process.exit(c),
  (e) => {
    console.error(`[erros] falhou: ${e instanceof Error ? e.message : String(e)}`)
    process.exit(1)
  }
)
