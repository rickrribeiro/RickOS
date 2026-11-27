import os from 'os'
import path from 'path'

/**
 * SMOKE REAL curto de F5/F7 (pasta descartável; recusa o diretório padrão do app).
 *   fase 1: prática da aula U02 (B), workshop U05 (B), aula U03 de mandarim (A) e a prática dela
 *   fase 2 (respostas em JSON): associa, responde, avalia (Learning Assessor) e percorre o workshop
 *   RICKOS_DATA_DIR=<pasta> npx tsx server/estudos/v2/smokeF5F7.ts fase1
 *   RICKOS_DATA_DIR=<pasta> npx tsx server/estudos/v2/smokeF5F7.ts fase2 <respostas.json>
 */
const padrao = [path.join(os.homedir(), 'Library', 'Application Support', 'time-tracker'), path.join(os.homedir(), '.config', 'time-tracker')]
const dir = process.env.RICKOS_DATA_DIR
if (!dir || padrao.some((p) => path.resolve(dir) === path.resolve(p))) {
  console.error('Defina RICKOS_DATA_DIR para uma pasta descartável (nunca o banco real).')
  process.exit(1)
}

async function main(): Promise<void> {
  const fluxo = await import('./fluxo')
  const fp = await import('./fluxoPratica')
  const ex = await import('./executor')
  const espera = async (i: import('./executor').InicioV2): Promise<string> => {
    if (i.tipo === 'cache') return 'cache'
    for (;;) {
      const r = await ex.runV2(i.run.id)
      if (r.status !== 'running') return `${r.operation}: ${r.status} · ${r.durationMs} ms · ${r.model}/${r.effort}${r.error ? ` · ${r.error}` : ''}${r.validation ? ` · ${JSON.stringify(JSON.parse(r.validation).avisos ?? []).slice(0, 400)}` : ''}`
      await new Promise((ok) => setTimeout(ok, 2000))
    }
  }
  type P = import('../../../shared/estudosV2').PainelV2
  const [B, A] = [1, 2]
  const pb = (await fluxo.painel(B)) as P
  const pa = (await fluxo.painel(A)) as P
  const u02 = pb.unidades.find((u) => u.localId === 'U02')!
  const u05 = pb.unidades.find((u) => u.localId === 'U05')!
  const u03a = pa.unidades.find((u) => u.localId === 'U03')!
  if (process.argv[2] === 'fase1') {
    const [r1, r2, r3] = await Promise.all([espera(await fp.gerarPratica(B, u02.materialAtual!.id)), espera(await fp.gerarWorkshop(B, u05.uid)), espera(await fluxo.gerarAula(A, u03a.uid))])
    console.log('prática B U02:', r1)
    console.log('workshop B U05:', r2)
    console.log('aula A U03:', r3)
    const pa2 = (await fluxo.painel(A)) as P
    console.log('prática A U03:', await espera(await fp.gerarPratica(A, pa2.unidades.find((u) => u.localId === 'U03')!.materialAtual!.id)))
    return
  }
  // fase 2: respostas preparadas a partir dos enunciados reais
  const resp = JSON.parse(require('fs').readFileSync(process.argv[3], 'utf8')) as { praticaB: { item: string; criterio: number; resposta: string }; workshopB: { previsao: string; parecer: string }; praticaA: { item: string; resposta: string } }
  const pb2 = (await fluxo.painel(B)) as P
  const praticaId = pb2.unidades.find((u) => u.localId === 'U02')!.pratica!.id
  let m = await fp.abrirMaterial(praticaId)
  const it = m.itens.find((i) => i.id === resp.praticaB.item)!
  await fp.associarCriterio(praticaId, it.id, it.criteriosDisponiveis[resp.praticaB.criterio].uid, true)
  const r = await fp.responder({ artifactId: praticaId, itemId: it.id, answer: resp.praticaB.resposta, idempotencyKey: `smoke-b-${it.id}`, autoavaliacao: null })
  console.log('avaliação prática B:', await espera(await fp.avaliarTentativa(r.tentativaUid)))
  m = await fp.abrirMaterial(praticaId)
  console.log('feedback:', JSON.stringify(m.itens.find((i) => i.id === it.id)!.tentativas[0].feedback, null, 2))
  const wId = pb2.unidades.find((u) => u.localId === 'U05')!.materialAtual!.id
  let w = await fp.abrirMaterial(wId)
  console.log('workshop etapas bloqueadas antes:', w.itens.map((i) => i.bloqueada), '· aviso de sequência:', w.sequenciaAviso)
  const w1 = await fp.responder({ artifactId: wId, itemId: w.itens[0].id, answer: resp.workshopB.previsao, idempotencyKey: 'smoke-w1', autoavaliacao: null })
  w = w1.material
  console.log('depois da previsão:', w.itens.map((i) => i.bloqueada))
  // percorre as etapas seguintes com o parecer na última
  for (let i = 1; i < w.itens.length; i++) {
    if (w.itens[i].bloqueada) break
    const last = i === w.itens.length - 1
    const rr = await fp.responder({ artifactId: wId, itemId: w.itens[i].id, answer: last ? resp.workshopB.parecer : `Comparando com a previsão: ${resp.workshopB.parecer}`, idempotencyKey: `smoke-w${i + 1}`, autoavaliacao: null })
    w = rr.material
    if (last) console.log('avaliação parecer workshop:', await espera(await fp.avaliarTentativa(rr.tentativaUid)))
  }
  const pa3 = (await fluxo.painel(A)) as P
  const praticaA = pa3.unidades.find((u) => u.localId === 'U03')!.pratica!.id
  const ma = await fp.abrirMaterial(praticaA)
  const ia = ma.itens.find((i) => i.id === resp.praticaA.item)!
  const ra = await fp.responder({ artifactId: praticaA, itemId: ia.id, answer: resp.praticaA.resposta, idempotencyKey: 'smoke-a', autoavaliacao: null })
  console.log('avaliação formativa A (sem associação):', await espera(await fp.avaliarTentativa(ra.tentativaUid)))
  const fin = (await fluxo.painel(B)) as P
  console.log('estado B U02:', JSON.stringify(fin.unidades.find((u) => u.localId === 'U02')!.criterios), '\ncontinuar B:', JSON.stringify(fin.continuar))
}

void main().catch((e) => {
  console.error(e)
  process.exit(1)
})
