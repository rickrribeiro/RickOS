import os from 'os'
import path from 'path'

/**
 * SMOKE REAL do C3 (calibração inicial): pasta descartável, recusa o diretório padrão do app.
 * Uma execução por caso, sem comparação de motores nem notas.
 *  - Terraform básico/enferrujado + experiência adjacente forte + objetivo sênior: portão → ensino
 *    direto; Architect V1.1 + Reviewer V1 com o perfil real (calibração "não necessária"); aprovação;
 *    "Continuar"; primeira aula gerada de verdade.
 *  - Mandarim com exposição a HSK 1 (fixture do laboratório): calibração acionada manualmente;
 *    `planejar`; RESPOSTAS SINTÉTICAS DE TESTE (identificadas aqui e no nome do tópico);
 *    `interpretar`; confirmação; Architect + Reviewer; aprovação; "Continuar"; primeira aula.
 * Saídas integrais em SMOKE_OUT via gravar() (redação de caminhos/segredos).
 *   RICKOS_DATA_DIR=<pasta> SMOKE_OUT=<pasta> npx tsx server/estudos/v2/smokeCalibracao.ts [terraform|mandarim|tudo]
 */
const padrao = [path.join(os.homedir(), 'Library', 'Application Support', 'time-tracker'), path.join(os.homedir(), '.config', 'time-tracker')]
const dir = process.env.RICKOS_DATA_DIR
if (!dir || padrao.some((p) => path.resolve(dir) === path.resolve(p))) {
  console.error('Defina RICKOS_DATA_DIR para uma pasta descartável (nunca o banco real).')
  process.exit(1)
}
const OUT = process.env.SMOKE_OUT ?? ''
if (!OUT) {
  console.error('Defina SMOKE_OUT.')
  process.exit(1)
}

/** Respostas sintéticas de teste (NÃO são do usuário): por ordem de sonda; a 3ª em diante é pulada. */
const SINTETICAS_MANDARIM = [
  'Estudei as palavras do HSK 1 num aplicativo por uns quatro meses, há cerca de um ano. Reconheço caracteres simples como 你好, 谢谢, 我, 是 e 不, mas leio devagar e só escrevo digitando pinyin. Nunca conversei com um falante.',
  'Não sei.'
]

async function main(): Promise<void> {
  const caso = process.argv[2] ?? 'tudo'
  const fluxo = await import('./fluxo')
  const cal = await import('./calibracao')
  const ex = await import('./executor')
  const rec = await import('./recortes')
  const { read, one, all } = await import('../sql')
  const { gravar } = await import('../lab/registro')
  const { portaoCalibracao } = await import('../../../shared/calibracaoInicial')
  type P = import('../../../shared/estudosV2').PainelV2
  const log = (s: string): void => console.log(s)

  const esperarRun = async (filtro: string, topicId: number): Promise<void> => {
    for (;;) {
      const n = await read((db) => one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM study_v2_runs WHERE topicId = ? AND status = 'running' AND operation LIKE ?`, [topicId, filtro])!.n)
      if (!n) return
      await new Promise((ok) => setTimeout(ok, 3000))
    }
  }
  const runs = (topicId: number) => read((db) => all<{ id: number; operation: string; status: string; durationMs: number | null; model: string; effort: string; error: string | null; validation: string | null }>(db, 'SELECT id, operation, status, durationMs, model, effort, error, validation FROM study_v2_runs WHERE topicId = ? ORDER BY id', [topicId]))
  const perfilAtual = (topicId: number) => read((db) => (one<{ content: string; version: number; origin: string }>(db, 'SELECT content, version, origin FROM study_v2_profiles WHERE topicId = ? ORDER BY version DESC LIMIT 1', [topicId])!))

  async function curriculoEAula(topicId: number, pref: string): Promise<void> {
    const pf = JSON.parse((await perfilAtual(topicId)).content)
    // o que o Architect e o Reviewer recebem como perfil (mesmo snapshot aprovado)
    gravar(OUT, `${pref}-perfil-enviado-ao-arquiteto.json`, rec.dadosArquiteto(pf, { competenciasDemonstradas: [], unidadesConcluidas: [], duvidasRegistradas: [], errosRegistrados: [] }))
    log(`[${pref}] gerando currículo (Architect V1.1)…`)
    await fluxo.gerarCurriculo(topicId)
    await esperarRun('arquiteto', topicId)
    await new Promise((ok) => setTimeout(ok, 2000))
    log(`[${pref}] revisão automática (Reviewer V1)…`)
    await esperarRun('revisor', topicId)
    let p = (await fluxo.painel(topicId)) as P
    const prop = p.propostas[0]
    if (!prop) throw new Error(`[${pref}] sem proposta: ${JSON.stringify(await runs(topicId))}`)
    gravar(OUT, `${pref}-curriculo-proposto.json`, prop.conteudo)
    if (prop.revisao) gravar(OUT, `${pref}-revisao.json`, prop.revisao.conteudo)
    const unidades = prop.conteudo.fases.flatMap((f) => f.unidades.map((u) => `${u.id} [${u.tipo}] ${u.titulo}${u.preRequisitos.length ? ` (pré: ${u.preRequisitos.join(',')})` : ''}`))
    log(`[${pref}] unidades:\n  ${unidades.join('\n  ')}`)
    log(`[${pref}] revisão: ${prop.revisao?.verdict ?? 'sem revisão'}`)
    const achadosDiag = (prop.revisao?.conteudo.achados ?? []).filter((a) => /diagn/i.test(JSON.stringify(a)))
    log(`[${pref}] achados do Reviewer que citam diagnóstico: ${achadosDiag.length}${achadosDiag.length ? ` → ${achadosDiag.map((a) => `${a.id}/${a.severidade}: ${a.impacto} → ${a.proposta}`.slice(0, 300)).join(' | ')}` : ''}`)
    await fluxo.aprovar(topicId, prop.id, null, false)
    p = (await fluxo.painel(topicId)) as P
    log(`[${pref}] Continuar após aprovar: ${JSON.stringify(p.continuar)}`)
    gravar(OUT, `${pref}-continuar.json`, p.continuar)
    const alvo = p.unidades.find((u) => u.uid === p.continuar.unidadeUid)
    if (alvo?.tipo === 'aula') {
      log(`[${pref}] gerando a primeira aula recomendada (${alvo.localId})…`)
      const i = await fluxo.gerarAula(topicId, alvo.uid)
      if (i.tipo === 'execucao') await esperarRun('aula', topicId)
      p = (await fluxo.painel(topicId)) as P
      const u = p.unidades.find((x) => x.uid === alvo.uid)!
      if (u.materialAtual) {
        const a = await fluxo.abrirArtefato(u.materialAtual.id, false)
        gravar(OUT, `${pref}-primeira-aula-${u.localId}.md`, a.markdown ?? '')
        log(`[${pref}] primeira aula ${u.localId}: ${(a.markdown ?? '').length} caracteres`)
      }
    }
    for (const r of await runs(topicId)) log(`[${pref}] run ${r.id} ${r.operation}: ${r.status} · ${r.durationMs} ms · ${r.model}/${r.effort}${r.error ? ` · ${r.error}` : ''}${r.validation ? ` · avisos ${JSON.stringify(JSON.parse(r.validation).avisos ?? [])}` : ''}`)
  }

  if (caso === 'terraform' || caso === 'tudo') {
    const perfil = {
      idiomaExplicacao: 'pt-BR',
      tipoEstudo: 'engenharia' as const,
      idiomaAlvo: null,
      pedidoOriginal: 'Quero aprender Terraform até alcançar o nível de um engenheiro DevOps/Infra sênior.',
      objetivoFormacao: 'Projetar, revisar e operar infraestrutura como código com Terraform em nível sênior: módulos, estado remoto, múltiplos ambientes, CI/CD e mudanças seguras em produção.',
      perfil: {
        declarado: {
          conhecimentoEspecifico: 'Usei Terraform há alguns anos para coisas simples (buckets e uma VPC). Esqueci quase tudo e nunca estruturei módulos nem estado remoto.',
          conhecimentosAdjacentes: [
            'Experiência: engenharia de software há 10 anos, com arquitetura de backends em Go e Node (não indica domínio do assunto)',
            'Experiência: opero clusters Kubernetes na AWS em produção (não indica domínio do assunto)',
            'Experiência: automatizei provisionamento com Ansible e pipelines de CI/CD (não indica domínio do assunto)'
          ],
          nivelEspecifico: 'basico' as const
        },
        evidencias: [],
        hipoteses: []
      },
      restricoes: { declaradas: ['Aprendo melhor com texto e exemplos práticos do que com vídeos.'], decisoesReservadas: [] },
      fontes: []
    }
    const id = await fluxo.criarTopico({ nome: 'Terraform (smoke C3)', perfil, arquitetoPerfil: 'sol' })
    const g = portaoCalibracao({ nivelEspecifico: 'basico', conhecimentoEspecifico: perfil.perfil.declarado.conhecimentoEspecifico })
    log(`[terraform] portão: ${JSON.stringify(g)}`)
    gravar(OUT, 'terraform-portao.json', g)
    await cal.semCalibracao(id, g.recomendacao === 'ensino-direto' ? 'nao-necessaria' : 'pulada')
    await curriculoEAula(id, 'terraform')
  }

  if (caso === 'mandarim' || caso === 'tudo') {
    const perfil = {
      idiomaExplicacao: 'pt-BR',
      tipoEstudo: 'idioma' as const,
      idiomaAlvo: 'mandarim',
      pedidoOriginal: 'Quero sair do meu nível inicial de mandarim e alcançar HSK 2, mas quero conseguir usar o idioma em situações do cotidiano, não apenas passar na prova.',
      objetivoFormacao: 'Construir competências compatíveis com HSK 2 conforme a versão a confirmar, com compreensão e produção em situações cotidianas.',
      perfil: { declarado: { conhecimentoEspecifico: 'Já estudei conteúdo de HSK 1; não há avaliação recente nem domínio comprovado por habilidade.', conhecimentosAdjacentes: [], nivelEspecifico: 'basico' as const }, evidencias: [], hipoteses: [] },
      restricoes: { declaradas: ['Não restringir a formação à memorização de listas ou preparação de prova.'], decisoesReservadas: ['Versão do padrão HSK a confirmar.'] },
      fontes: []
    }
    const id = await fluxo.criarTopico({ nome: 'Mandarim (smoke C3 · respostas sintéticas de teste)', perfil, arquitetoPerfil: 'sol' })
    const g = portaoCalibracao({ nivelEspecifico: 'basico', conhecimentoEspecifico: perfil.perfil.declarado.conhecimentoEspecifico })
    log(`[mandarim] portão: ${JSON.stringify(g)} (calibração acionada manualmente, como o estudante pode fazer)`)
    gravar(OUT, 'mandarim-portao.json', g)
    await cal.iniciarCalibracao(id)
    await esperarRun('calibracao', id)
    // plano INTEGRAL (inclui o guia privado) só para revisão externa; o cliente nunca o recebe
    const planoEv = await read((db) => one<{ payload: string }>(db, "SELECT payload FROM study_v2_events WHERE topicId = ? AND type = 'calibracao-plano' ORDER BY id DESC LIMIT 1", [id]))
    if (!planoEv) throw new Error(`planejar sem plano: ${JSON.stringify(await runs(id))}`)
    const plano = JSON.parse(planoEv.payload).saida as { status: string; sondas: { id: string; enunciadoMarkdown: string; tempoEstimadoMin: number }[] }
    gravar(OUT, 'mandarim-calibracao-plano-integral.json', plano)
    const vis = await cal.estadoCalibracao(id)
    gravar(OUT, 'mandarim-calibracao-visao-do-cliente.json', vis)
    log(`[mandarim] planejar: ${plano.status}, ${plano.sondas.length} sondas, ${plano.sondas.reduce((a, s) => a + s.tempoEstimadoMin, 0)} min; guia privado na visão do cliente? ${/oQueDiscrimina|indicadoresInterpretacao/.test(JSON.stringify(vis)) ? 'SIM (FALHA)' : 'não'}`)
    if (vis.sessao?.fase === 'sondando') {
      const respostas: { sondaId: string; status: string; resposta: string | null; sintetica: boolean }[] = []
      for (const [i, s] of plano.sondas.entries()) {
        const r = SINTETICAS_MANDARIM[i]
        if (r) await cal.responderSonda(id, vis.sessao.uid, s.id, 'respondida', r)
        else await cal.responderSonda(id, vis.sessao.uid, s.id, 'pulada', null)
        respostas.push({ sondaId: s.id, status: r ? 'respondida' : 'pulada', resposta: r ?? null, sintetica: true })
      }
      gravar(OUT, 'mandarim-respostas-sinteticas.json', respostas)
      await cal.enviarRespostas(id, vis.sessao.uid)
      await esperarRun('calibracao', id)
    }
    const fim = await cal.estadoCalibracao(id)
    gravar(OUT, 'mandarim-calibracao-proposta.json', fim)
    log(`[mandarim] proposta: ${fim.sessao?.fase} · origem ${fim.sessao?.proposta?.origem} · evidências ${fim.sessao?.proposta?.saida.evidencias.length ?? 0}`)
    if (fim.sessao?.fase === 'proposta') await cal.confirmarCalibracao(id, fim.sessao.uid)
    else await cal.semCalibracao(id, 'pulada')
    gravar(OUT, 'mandarim-perfil-confirmado.json', JSON.parse((await perfilAtual(id)).content))
    await curriculoEAula(id, 'mandarim')
  }
  void ex
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
