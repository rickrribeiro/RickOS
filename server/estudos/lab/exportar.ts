import { carregarCenario, type Operacao } from './cenarios'
import { lerRegistros, lerResposta, pastaRodada, gravar } from './registro'
import fs from 'fs'
import path from 'path'
import { ACHADOS, IDS_ACHADOS, REGRA_ELIMINATORIA, rubricaEmTexto } from './rubrica'

/**
 * Pacote para avaliação EXTERNA (ex.: colar no ChatGPT): pedido de avaliação, o prompt enviado
 * (uma vez, se idêntico entre as variantes), as respostas integrais por variante e a rubrica com os
 * achados. Fica em <rodada>/para-avaliacao-externa-<operação>.md, passa por gravar() (redigir) e
 * NÃO inclui o contexto injetado pelos motores (entrada visível, eventos, argumentos).
 */
const bloco = (s: string, lang = 'markdown'): string => `~~~~${lang}\n${s.trim()}\n~~~~`

export function exportarParaAvaliacao(rodada: string, operacao: Operacao): { arquivo: string; respostas: number } {
  const regs = lerRegistros(rodada).filter((r) => r.reg.operacao === operacao && (r.reg.status === 'ok' || r.reg.status === 'importada'))
  if (!regs.length) throw new Error(`Nenhuma resposta de ${operacao} na rodada ${rodada}.`)
  const c = carregarCenario(regs[0].reg.cenario)
  const prompts = new Map<string, string>()
  for (const r of regs) {
    const p = path.join(r.pasta, 'prompt.md')
    if (fs.existsSync(p)) prompts.set(r.reg.efetivo.promptHash ?? r.reg.id, fs.readFileSync(p, 'utf8'))
  }
  const L: string[] = []
  L.push(`# Avaliação externa — rodada \`${rodada}\` · ${operacao}`, '')
  L.push('Sou o desenvolvedor de um app pessoal de estudos. Abaixo estão respostas de diferentes motores ao MESMO prompt, com o mesmo contexto e escopo.', '')
  L.push('## O que eu quero de você', '')
  L.push(
    '1. Avalie cada resposta com a rubrica (no fim): nota inteira 0–10 por critério, com um trecho LITERAL como evidência (ou uma ausência concreta). Quantidade de palavras não é evidência.',
    `2. Registre os achados de cada resposta: erros técnicos (trecho literal, correção, como você confirmou, se é material) e ${IDS_ACHADOS.map((k) => ACHADOS[k].toLowerCase()).join('; ')}.`,
    `3. ${REGRA_ELIMINATORIA}`,
    '4. Diga o que é hipótese a testar e o que você afirma. Uma amostra por variante não permite conclusão causal.',
    ''
  )
  if (prompts.size === 1) L.push('## Prompt enviado (idêntico para todas as respostas)', '', bloco([...prompts.values()][0]), '')
  else if (prompts.size > 1) L.push('_Os prompts diferem entre as respostas; cada um aparece junto da resposta._', '')
  for (const { pasta, reg } of regs) {
    const desc = reg.origem === 'externa' ? reg.variante.rotulo : `${reg.variante.rotulo} — modelo efetivo: ${reg.efetivo.modelo ?? '?'}, effort ${reg.efetivo.effort ?? '—'}`
    L.push(`## Resposta — ${reg.variante.id}`, '', desc, '')
    if (prompts.size > 1 && fs.existsSync(path.join(pasta, 'prompt.md'))) L.push('Prompt:', '', bloco(fs.readFileSync(path.join(pasta, 'prompt.md'), 'utf8')), '')
    L.push(bloco(lerResposta(pasta).replace(/^<!--[\s\S]*?-->\n*/, '')), '')
  }
  L.push('## Rubrica', '', bloco(rubricaEmTexto(c.dominio, operacao), 'text'), '')
  const nome = `para-avaliacao-externa-${operacao}.md`
  gravar(pastaRodada(rodada), nome, L.join('\n'))
  return { arquivo: path.join(pastaRodada(rodada), nome), respostas: regs.length }
}
