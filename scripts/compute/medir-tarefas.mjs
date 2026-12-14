#!/usr/bin/env node
/**
 * Medição de tarefas de QUALQUER projeto (Fase 6C, Compute agnóstico): o rickOS coordena trabalho de vários projetos
 * (mutation testing, suítes longas, integração, E2E, builds Docker, análise estática, segurança, subagentes), então a
 * decisão sobre o notebook não pode depender só da suíte do rickOS. Este script não supõe npm, Node, nem a estrutura
 * do rickOS no projeto medido: cada tarefa é um programa com argumentos (sem shell) numa pasta, declarado num
 * MANIFESTO PRIVADO que fica fora do repositório público. Node só é preciso para rodar o próprio script.
 *
 *   node medir-tarefas.mjs --manifesto <arquivo.json> [--tarefas a,b] [--concorrencia 1,2,4] [--carga-de-fundo cpu:4]
 *                          [--relatorio <pasta>] [--sem-sonda]
 *   node medir-tarefas.mjs --sinteticas [--concorrencia 1,2,4] ...     (só as cargas sintéticas, sem manifesto)
 *
 * Manifesto (JSON; exemplo em docs/compute/manifesto-exemplo.json):
 *   { "tarefas": [ { "id": "unitarios", "autorizada": true, "pasta": "/caminho/do/projeto", "programa": "make",
 *       "argumentos": ["test"], "timeoutMin": 60, "ambiente": { "CI": "1" }, "herdarAmbiente": ["DOCKER_HOST"],
 *       "homeIsolado": true, "repeticoes": 1, "concorrente": true } ] }
 *   - "autorizada": true é obrigatório em cada tarefa: só entra o que você declarou que pode rodar nesta máquina
 *     (projeto profissional: conforme a política dele). Sem isso a tarefa é recusada.
 *   - "sintetica": "cpu" | "memoria" | "io" | "arvore" | "misto" no lugar de programa/pasta (ver CARGAS abaixo).
 *   - Ambiente: lista curta (PATH, idioma, proxy) + "ambiente" + nomes em "herdarAmbiente". Nada de tokens por padrão.
 *   - "homeIsolado" (padrão true): HOME numa pasta temporária. Use false só se a ferramenta precisar da sua config.
 *   - "concorrente": false tira a tarefa das rodadas concorrentes (ex.: uma que ocupa uma porta fixa).
 *
 * O relatório NÃO leva pasta, programa, argumentos, ambiente nem saída das tarefas: só o id que você escolheu, uma
 * impressão (hash) da definição para saber se as duas máquinas mediram a mesma coisa, e os números. A saída de cada
 * tarefa vai para um log na pasta temporária, apagada no fim (use --manter para ver). Escolha ids sem nomes
 * de empresa ou de repositório.
 *
 * Rodadas: (1) sequencial: cada tarefa sozinha (repetições); (2) para cada nível de --concorrencia N > 1: N cópias de
 * cada tarefa marcada como concorrente ao mesmo tempo, e a capacidade resultante (tarefas por hora) comparada com a
 * sequencial. Com a sonda ligada, cada etapa diz o quanto a máquina ficou menos responsiva enquanto ela rodava: é o
 * que se ganha no Mac ao mandar essa tarefa para outra máquina, mesmo que lá ela demore mais.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { argumentos, ambienteCurto, arred, cabecalhoDaMaquina, criarSessao, descreverMaquina, emParalelo, gravarRelatorio, hashCurto, iniciarCargaDeFundo, medir, referenciaDaSonda, tabelaDeEtapas } from './nucleo.mjs'

const VERSAO_DO_SCRIPT = 1
const { opt, flag } = argumentos()

/**
 * Cargas sintéticas representativas de tarefas longas. Cada uma faz uma QUANTIDADE FIXA de trabalho (igual nas duas
 * máquinas, para comparar): a máquina mais lenta demora mais, e a concorrência aparece no tempo do conjunto.
 *  cpu     `processos` processos, cada um com `milhoes` milhões de sha256 (suíte/mutation testing limitada por CPU);
 *  memoria um processo que aloca e toca `mb` MB e segura enquanto faz `milhoes`/2 de CPU (build/E2E, Docker);
 *  io      `arquivos` escritas de 64 KB com fsync (banco de testes, cache de build);
 *  arvore  `subprocessos` processos curtos em sequência (runners que criam um processo por teste);
 *  misto   CPU + memória + I/O + subprocessos ao mesmo tempo (um subagente que compila e testa).
 * Padrões fixos (não dependem da máquina): milhoes 60, processos 4, mb 4096, arquivos 3000, subprocessos 400.
 */
const PROGRAMA_DE_CARGA = `
const p=JSON.parse(process.env.RICKOS_CARGA);const cp=require('child_process'),crypto=require('crypto'),fs=require('fs'),path=require('path'),os=require('os');
const cpu=(m)=>{let h=Buffer.alloc(32);for(let i=0;i<m*1e6;i++)h=crypto.createHash('sha256').update(h).digest()};
if(p.papel==='raiz'){let vivos=p.filhos.length;for(const f of p.filhos){const c=cp.spawn(process.execPath,['-e',process.env.RICKOS_PROGRAMA],{stdio:'inherit',env:{...process.env,RICKOS_CARGA:JSON.stringify(f)}});c.on('exit',(k)=>{if(k)process.exitCode=k;if(--vivos===0)process.exit()})}}
else if(p.papel==='cpu')cpu(p.milhoes);
else if(p.papel==='mem'){const b=Buffer.alloc(p.mb*1048576);for(let i=0;i<b.length;i+=4096)b[i]=1;cpu(p.milhoes);if(b[0]!==1)process.exit(9)}
else if(p.papel==='io'){const d=fs.mkdtempSync(path.join(os.tmpdir(),'io-'));const b=Buffer.alloc(65536,7);for(let i=0;i<p.arquivos;i++){const h=fs.openSync(path.join(d,'a'+(i%64)),'w');fs.writeSync(h,b);fs.fsyncSync(h);fs.closeSync(h)}fs.rmSync(d,{recursive:true,force:true})}
else if(p.papel==='arvore'){for(let i=0;i<p.subprocessos;i++){const r=cp.spawnSync(process.execPath,['-e','let s=0;for(let i=0;i<2e6;i++)s+=i'],{stdio:'ignore'});if(r.status!==0)process.exit(8)}}
`
function parametrosSinteticos(t) {
  const n = (k, padrao) => Number(t[k] ?? padrao)
  const todos = { milhoes: n('milhoes', 60), processos: n('processos', 4), mb: n('mb', 4096), arquivos: n('arquivos', 3000), subprocessos: n('subprocessos', 400) }
  const usados = { cpu: ['milhoes', 'processos'], memoria: ['mb', 'milhoes'], io: ['arquivos'], arvore: ['subprocessos'], misto: ['milhoes', 'mb', 'arquivos', 'subprocessos'] }[t.sintetica]
  return Object.fromEntries(usados.map((k) => [k, todos[k]]))
}
function filhosDaCarga(tipo, p) {
  if (tipo === 'cpu') return Array.from({ length: p.processos }, () => ({ papel: 'cpu', milhoes: p.milhoes }))
  if (tipo === 'memoria') return [{ papel: 'mem', mb: p.mb, milhoes: p.milhoes / 2 }]
  if (tipo === 'io') return [{ papel: 'io', arquivos: p.arquivos }]
  if (tipo === 'arvore') return [{ papel: 'arvore', subprocessos: p.subprocessos }]
  return [
    { papel: 'cpu', milhoes: p.milhoes },
    { papel: 'mem', mb: Math.round(p.mb / 2), milhoes: p.milhoes / 4 },
    { papel: 'io', arquivos: Math.round(p.arquivos / 3) },
    { papel: 'arvore', subprocessos: Math.round(p.subprocessos / 4) }
  ]
}
const CARGAS = { cpu: 1, memoria: 1, io: 1, arvore: 1, misto: 1 }
const SINTETICAS_PADRAO = ['cpu', 'memoria', 'io', 'arvore', 'misto'].map((s) => ({ id: `sintetica-${s}`, sintetica: s, autorizada: true }))

// ── manifesto ─────────────────────────────────────────────────────────────────────────────────────────────────────
function carregarTarefas() {
  let tarefas
  if (flag('--sinteticas')) tarefas = SINTETICAS_PADRAO
  else {
    const arq = opt('--manifesto')
    if (!arq) {
      console.error('uso: node medir-tarefas.mjs --manifesto <arquivo.json> | --sinteticas  [--concorrencia 1,2,4] [--carga-de-fundo cpu:4]')
      process.exit(2)
    }
    tarefas = JSON.parse(fs.readFileSync(arq, 'utf8')).tarefas
  }
  const so = opt('--tarefas')?.split(',')
  if (so) tarefas = tarefas.filter((t) => so.includes(t.id))
  if (!Array.isArray(tarefas) || !tarefas.length) (console.error('nenhuma tarefa'), process.exit(2))
  const ids = new Set()
  for (const t of tarefas) {
    const erro = (m) => (console.error(`tarefa ${t.id ?? '?'}: ${m}`), process.exit(2))
    if (!t.id || !/^[a-z0-9][a-z0-9-]{0,40}$/.test(t.id)) erro('id obrigatório, só letras minúsculas, números e hífen (é o único nome que vai ao relatório)')
    if (ids.has(t.id)) erro('id repetido')
    ids.add(t.id)
    if (t.autorizada !== true) erro('falta "autorizada": true (declare que esta tarefa pode rodar nesta máquina)')
    if (t.sintetica) {
      if (!CARGAS[t.sintetica]) erro(`carga sintética desconhecida: ${t.sintetica}`)
    } else {
      if (typeof t.programa !== 'string' || !t.programa) erro('falta "programa"')
      if (t.argumentos != null && !(Array.isArray(t.argumentos) && t.argumentos.every((a) => typeof a === 'string'))) erro('"argumentos" é uma lista de textos (não há shell)')
      if (typeof t.pasta !== 'string' || !fs.existsSync(t.pasta) || !fs.statSync(t.pasta).isDirectory()) erro('"pasta" inexistente')
    }
  }
  return tarefas
}

const tarefas = carregarTarefas()
const niveis = (opt('--concorrencia') ?? '1,2').split(',').map(Number).filter((n) => Number.isInteger(n) && n >= 1)
const pastaRelatorio = path.resolve(opt('--relatorio') ?? 'rickos-medicao-tarefas')
const { TMP, sanitizar, limpar, aoLimpar, adicionarTroca } = criarSessao({ prefixo: 'rickos-tarefas-', manter: flag('--manter') })
for (const t of tarefas) if (t.pasta) adicionarTroca(path.resolve(t.pasta), `<pasta:${t.id}>`)

let sonda = null
function rodarTarefa(t, rotulo, copia = 0) {
  const tmpTarefa = fs.mkdtempSync(path.join(TMP, `${t.id}-`))
  const home = path.join(tmpTarefa, 'home')
  fs.mkdirSync(home)
  const env = ambienteCurto({ TMPDIR: tmpTarefa, TMP: tmpTarefa, TEMP: tmpTarefa, ...(t.homeIsolado === false ? { HOME: os.homedir() } : { HOME: home, USERPROFILE: home }), ...(t.ambiente ?? {}) }, t.herdarAmbiente ?? [])
  const timeoutMs = Number(t.timeoutMin ?? 120) * 60_000
  const log = path.join(TMP, `${t.id}-${rotulo}-${copia}.log`)
  const nome = `${t.id} (${rotulo}${copia ? ` #${copia}` : ''})`
  if (t.sintetica) {
    const carga = { papel: 'raiz', filhos: filhosDaCarga(t.sintetica, parametrosSinteticos(t)) }
    return medir(nome, process.execPath, ['-e', PROGRAMA_DE_CARGA], { cwd: tmpTarefa, env: { ...env, RICKOS_CARGA: JSON.stringify(carga), RICKOS_PROGRAMA: PROGRAMA_DE_CARGA }, log, timeoutMs, referencia: sonda, sanitizar })
  }
  return medir(nome, t.programa, t.argumentos ?? [], { cwd: t.pasta, env, log, timeoutMs, referencia: sonda, sanitizar })
}

const relatorio = { versaoDoScript: VERSAO_DO_SCRIPT, tipo: 'tarefas', iniciadoEm: new Date().toISOString(), etapas: [], capacidade: [], avisos: [] }
async function main() {
  relatorio.maquina = descreverMaquina(relatorio.avisos, TMP)
  relatorio.tarefas = tarefas.map((t) => ({
    id: t.id,
    tipo: t.sintetica ? `sintética ${t.sintetica}` : 'projeto',
    ...(t.sintetica ? { parametros: parametrosSinteticos(t) } : {}),
    impressao: hashCurto({ programa: t.programa, argumentos: t.argumentos, sintetica: t.sintetica, parametros: t.sintetica ? parametrosSinteticos(t) : null, ambiente: Object.keys(t.ambiente ?? {}).sort(), versao: VERSAO_DO_SCRIPT }),
    concorrente: t.concorrente !== false
  }))
  if (!flag('--sem-sonda')) relatorio.sonda = sonda = referenciaDaSonda()
  const fundo = iniciarCargaDeFundo(opt('--carga-de-fundo'), path.join(TMP))
  aoLimpar(fundo.parar)
  relatorio.cargaDeFundo = fundo.descricao

  console.log('\n▸ sequencial')
  const porTarefa = new Map()
  for (const t of tarefas) {
    for (let i = 0; i < Number(t.repeticoes ?? 1); i++) {
      const r = await rodarTarefa(t, 'sozinha', Number(t.repeticoes ?? 1) > 1 ? i + 1 : 0)
      relatorio.etapas.push(r)
      if (r.codigo === 0) porTarefa.set(t.id, [...(porTarefa.get(t.id) ?? []), r.paredeS])
    }
  }
  for (const n of niveis.filter((x) => x > 1)) {
    console.log(`\n▸ ${n} ao mesmo tempo`)
    for (const t of tarefas.filter((x) => x.concorrente !== false)) {
      const e = await emParalelo(`${t.id}: ${n} cópias CONCORRENTES`, Array.from({ length: n }, (_, i) => () => rodarTarefa(t, `${n}x`, i + 1)))
      relatorio.etapas.push(e)
      const sozinha = porTarefa.get(t.id)
      if (sozinha?.length && e.codigo === 0) {
        const s = sozinha.reduce((a, b) => a + b, 0) / sozinha.length
        relatorio.capacidade.push({
          tarefa: t.id,
          copias: n,
          sozinhaS: arred(s),
          conjuntoS: e.paredeS,
          tarefasPorHoraSozinha: arred(3600 / s),
          tarefasPorHoraConcorrente: arred((3600 * n) / e.paredeS),
          ganho: arred((s * n) / e.paredeS)
        })
      }
    }
  }
}

let falha = null
try {
  await main()
} catch (e) {
  falha = e instanceof Error ? e.message : String(e)
  console.error(`\nERRO: ${sanitizar(falha)}`)
} finally {
  relatorio.terminadoEm = new Date().toISOString()
  relatorio.erro = falha ? sanitizar(falha) : null
  relatorio.cargaFinal = os.loadavg().map(arred)
  limpar()
  relatorio.temporarioRemovido = !fs.existsSync(TMP)
  gravarRelatorio(pastaRelatorio, 'tarefas', relatorio, sanitizar, resumo)
  process.exitCode = falha ? 1 : relatorio.etapas.some((e) => e.codigo !== 0) ? 3 : 0
}

function resumo(r) {
  const l = [`# Medição de tarefas (${r.maquina?.plataforma ?? '?'} ${r.maquina?.arquitetura ?? ''})`, '', ...cabecalhoDaMaquina(r), '', '## Tarefas', '', '| Id | Tipo | Impressão | Concorrente |', '|---|---|---|---|']
  for (const t of r.tarefas ?? []) l.push(`| ${t.id} | ${t.tipo}${t.parametros ? ` (${Object.entries(t.parametros).map(([k, v]) => `${k} ${v}`).join(', ')})` : ''} | ${t.impressao} | ${t.concorrente ? 'sim' : 'não'} |`)
  l.push('', '## Etapas', '', ...tabelaDeEtapas(r.etapas ?? []))
  if (r.capacidade?.length) {
    l.push('', '## Capacidade', '', '| Tarefa | Cópias | Sozinha (s) | Conjunto (s) | Tarefas/h sozinha | Tarefas/h concorrente | Ganho |', '|---|---|---|---|---|---|---|')
    for (const c of r.capacidade) l.push(`| ${c.tarefa} | ${c.copias} | ${c.sozinhaS} | ${c.conjuntoS} | ${c.tarefasPorHoraSozinha} | ${c.tarefasPorHoraConcorrente} | ${c.ganho}× |`)
  }
  l.push('', 'Ganho = quantas vezes mais tarefas por hora com N cópias juntas do que uma por vez. Perto de 1× = a máquina já está saturada com uma: uma segunda máquina soma capacidade. Sonda alta = a máquina fica lenta para quem a usa enquanto a tarefa roda.', '', `Temporário removido: ${r.temporarioRemovido ? 'sim' : 'NÃO'}`)
  return l.join('\n') + '\n'
}
