import fs from 'fs'
import os from 'os'
import path from 'path'

/**
 * SMOKE REAL curto do v2 (revisão técnica, "Gates e testes"): currículo congelado de escopo curto
 * (B) → revisão → aprovação → diagnóstico (U01) → uma aula de count/for_each (U02); e o diagnóstico
 * de idioma com o currículo de mandarim (A), sem inventar áudio. Chama o Codex de verdade
 * (4 chamadas). SÓ roda num diretório de dados descartável: recusa o diretório padrão do app.
 *
 *   RICKOS_DATA_DIR=<pasta temporária> npx tsx server/estudos/v2/smoke.ts
 */
const padrao = [path.join(os.homedir(), 'Library', 'Application Support', 'time-tracker'), path.join(os.homedir(), '.config', 'time-tracker')]
const dir = process.env.RICKOS_DATA_DIR
if (!dir || padrao.some((p) => path.resolve(dir) === path.resolve(p))) {
  console.error('Defina RICKOS_DATA_DIR para uma pasta descartável (nunca o banco real).')
  process.exit(1)
}
const RAIZ = path.resolve(__dirname, '../../..')
const fixture = (id: string): Record<string, unknown> => JSON.parse(fs.readFileSync(path.join(RAIZ, 'server/estudos/lab/r3/pacote/cenarios', `${id}.json`), 'utf8')).variaveis
const congelado = (nome: string): string => fs.readFileSync(path.join(RAIZ, 'server/estudos/__tests__/fixtures-v2', `${nome}.curriculo.json`), 'utf8')

async function main(): Promise<void> {
  const fluxo = await import('./fluxo')
  const ex = await import('./executor')
  const espera = async (i: Awaited<ReturnType<typeof fluxo.gerarAula>>): Promise<import('./executor').RunV2 | null> => {
    if (i.tipo === 'cache') return null
    for (;;) {
      const r = await ex.runV2(i.run.id)
      if (r.status !== 'running') return r
      await new Promise((ok) => setTimeout(ok, 2000))
    }
  }
  const perfilDe = (v: Record<string, unknown>): import('./recortes').PerfilV2 => ({
    idiomaExplicacao: String(v.idioma_explicacao),
    tipoEstudo: v.tipo_estudo === 'idioma' ? 'idioma' : 'engenharia',
    idiomaAlvo: (v.idioma_alvo as string | null) ?? null,
    pedidoOriginal: String(v.pedido_original),
    objetivoFormacao: String(v.objetivo_formacao),
    perfil: v.perfil_estudante as import('./recortes').PerfilV2['perfil'],
    restricoes: v.restricoes_e_preferencias as import('./recortes').PerfilV2['restricoes'],
    fontes: (v.fontes_disponiveis as string[]) ?? []
  })
  const resumo = (r: import('./executor').RunV2 | null): string => (r ? `${r.operation}: ${r.status} · ${r.durationMs ?? '—'} ms · ${r.model}/${r.effort}${r.error ? ` · ${r.error}` : ''}${r.validation ? ` · avisos ${JSON.stringify(JSON.parse(r.validation).avisos ?? []).slice(0, 300)}` : ''}` : 'cache')

  // ── B: escopo curto ──
  const b = await fluxo.criarTopico({ nome: 'count e for_each (smoke)', perfil: perfilDe(fixture('escopo-curto-controle')), arquitetoPerfil: 'astra' })
  const vb = await fluxo.importarCurriculo(b, congelado('escopo-curto'), 'currículo congelado B da bateria de viabilidade (91,5 na avaliação externa)')
  console.log('revisão:', resumo(await espera(await fluxo.revisar(vb.id))))
  const pb = (await fluxo.painel(b)) as import('../../../shared/estudosV2').PainelV2
  const prop = pb.propostas[0]
  console.log('veredito:', prop.revisao?.verdict, '· achados:', prop.achados.map((a) => `${a.findingId}/${a.severity}`).join(', ') || 'nenhum')
  await fluxo.aprovar(b, vb.id, null, !prop.revisao)
  const p2 = (await fluxo.painel(b)) as import('../../../shared/estudosV2').PainelV2
  const u01 = p2.unidades.find((u) => u.tipo === 'diagnostico')!
  const u02 = p2.unidades.find((u) => u.tipo === 'aula')!
  console.log('diagnóstico B:', resumo(await espera(await fluxo.gerarDiagnostico(b, u01.uid))))
  console.log('aula B:', resumo(await espera(await fluxo.gerarAula(b, u02.uid))))

  // ── A: mandarim (diagnóstico de idioma, sem inventar áudio) ──
  const a = await fluxo.criarTopico({ nome: 'Mandarim cotidiano (smoke)', perfil: perfilDe(fixture('mandarim')) })
  const va = await fluxo.importarCurriculo(a, congelado('mandarim'), 'currículo congelado A da bateria de viabilidade (86,5 na avaliação externa)')
  await fluxo.aprovar(a, va.id, null, true)
  const pa = (await fluxo.painel(a)) as import('../../../shared/estudosV2').PainelV2
  console.log('diagnóstico A:', resumo(await espera(await fluxo.gerarDiagnostico(a, pa.unidades.find((u) => u.tipo === 'diagnostico')!.uid))))
  console.log(`\ndados: ${dir} · tópicos ${b} (B) e ${a} (A)`)
}

void main().catch((e) => {
  console.error(e)
  process.exit(1)
})
