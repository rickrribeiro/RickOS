import os from 'os'
import path from 'path'

/**
 * SMOKE REAL curto da F8 (pasta descartável; recusa o diretório padrão do app), sobre os dados do
 * smoke de F5/F7: Technical Reviewer na aula B U02 original e numa CÓPIA com um erro único
 * (registrada como versão nova, não atual; a original não muda); Interactive Tutor com a dúvida
 * "[2] some?", pista num exercício ativo e uma dúvida de mandarim.
 *   RICKOS_DATA_DIR=<pasta> npx tsx server/estudos/v2/smokeF8.ts
 */
const padrao = [path.join(os.homedir(), 'Library', 'Application Support', 'time-tracker'), path.join(os.homedir(), '.config', 'time-tracker')]
const dir = process.env.RICKOS_DATA_DIR
if (!dir || padrao.some((p) => path.resolve(dir) === path.resolve(p))) {
  console.error('Defina RICKOS_DATA_DIR para uma pasta descartável (nunca o banco real).')
  process.exit(1)
}
const CERTO = '**Desaparece o último índice anterior, `2`, não o índice da linha apagada.**'
const ERRADO = '**Desaparece o índice da linha apagada, `1`, mesmo que o `count` diminua pela extremidade.**'

async function main(): Promise<void> {
  const fluxo = await import('./fluxo')
  const fp = await import('./fluxoPratica')
  const f8 = await import('./fluxoF8')
  const ex = await import('./executor')
  const repo = await import('./repo')
  const { tx } = await import('../sql')
  const espera = async (i: import('./executor').InicioV2): Promise<string> => {
    if (i.tipo === 'cache') return 'cache'
    for (;;) {
      const r = await ex.runV2(i.run.id)
      if (r.status !== 'running') return `${r.operation}: ${r.status} · ${r.durationMs} ms · ${r.model}/${r.effort}${r.error ? ` · ${r.error}` : ''}${r.validation ? ` · avisos ${JSON.stringify(JSON.parse(r.validation).avisos ?? [])}` : ''}`
      await new Promise((ok) => setTimeout(ok, 2000))
    }
  }
  type P = import('../../../shared/estudosV2').PainelV2
  const pb = (await fluxo.painel(1)) as P
  const u02 = pb.unidades.find((u) => u.localId === 'U02')!
  const aulaId = u02.materialAtual!.id
  const original = await fluxo.abrirArtefato(aulaId, false)
  if (!original.markdown!.includes(CERTO)) throw new Error('frase de controle não encontrada na aula')
  const copia = await tx((db) => {
    const a = repo.artefato(db, aulaId)
    return repo.registrarArtefato(db, { topicId: 1, curriculumId: a.curriculumId, unitLocalId: a.unitLocalId, unitUid: a.unitUid, kind: 'aula', content: JSON.stringify({ conteudoMarkdown: original.markdown!.replace(CERTO, ERRADO) }), inputHash: 'copia-com-erro-injetado', promptId: 'smoke-f8', runId: null }).artefato
  })
  console.log('cópia com erro injetado:', copia.uid, '(versão', copia.version, ', não atual)')
  const [rOrig, rErro] = await Promise.all([espera(await f8.revisarTecnicamente(1, aulaId)), espera(await f8.revisarTecnicamente(1, copia.id))])
  console.log('\nTR aula original:', rOrig)
  console.log(JSON.stringify(await f8.revisaoTecnicaDe(aulaId), null, 2))
  console.log('\nTR cópia com erro:', rErro)
  console.log(JSON.stringify(await f8.revisaoTecnicaDe(copia.id), null, 2))

  console.log('\nTutor (leitura):', await espera(await f8.perguntarTutor({ topicId: 1, aulaArtifactId: aulaId, pergunta: 'Se roxa ficou na lista, por que [2] some?', trecho: CERTO.replace(/\*\*/g, ''), modo: 'leitura', atividade: null, idempotencyKey: 'smoke-f8-1' })))
  const praticaId = u02.pratica!.id
  const antes = await fp.abrirMaterial(praticaId)
  const ativo = antes.itens.find((i) => !i.tentativas.length && !i.solucao)!
  console.log('\nTutor (pista no exercício ativo', ativo.id, '):', await espera(await f8.perguntarTutor({ topicId: 1, aulaArtifactId: aulaId, pergunta: 'Me dê uma pista para este exercício, sem revelar a solução.', trecho: null, modo: 'pista', atividade: { artifactId: praticaId, itemId: ativo.id }, idempotencyKey: 'smoke-f8-2' })))
  console.log('condição da próxima resposta nesse item:', (await fp.abrirMaterial(praticaId)).itens.find((i) => i.id === ativo.id)!.proximaCondicao)
  const conv = await f8.conversaTutor(aulaId)
  for (const m of conv.mensagens) console.log(`\n[${m.papel}${m.tarefaId ? ` · ${m.tarefaId}` : ''}${m.requerRevelacao ? ' · requerRevelacao' : ''}]\n${m.texto}${m.diagnostico.length ? `\n(hipóteses: ${JSON.stringify(m.diagnostico)})` : ''}${m.sugestoes.length ? `\n(sugestões pendentes: ${JSON.stringify(m.sugestoes)})` : ''}`)

  const pa = (await fluxo.painel(2)) as P
  const aulaA = pa.unidades.find((u) => u.localId === 'U03')!.materialAtual!.id
  console.log('\nTutor mandarim:', await espera(await f8.perguntarTutor({ topicId: 2, aulaArtifactId: aulaA, pergunta: 'No aviso 今天上午九点不在学校门口见，在书店门口见, por que 不 vem antes de 在? Se eu escrever 在学校门口不见, muda o sentido?', trecho: null, modo: 'leitura', atividade: null, idempotencyKey: 'smoke-f8-3' })))
  for (const m of (await f8.conversaTutor(aulaA)).mensagens) console.log(`\n[${m.papel}]\n${m.texto}${m.diagnostico.length ? `\n(hipóteses: ${JSON.stringify(m.diagnostico)})` : ''}`)
}

void main().catch((e) => {
  console.error(e)
  process.exit(1)
})
