import fs from 'fs'
import path from 'path'
import { lerFichas, pastaCega, promptDoJuiz } from './avaliacao'
import type { Operacao } from './cenarios'
import { executarPrompt } from './executar'
import { gravar } from './registro'
import { fichaEmBranco, validarFicha, type Ficha } from './rubrica'

/**
 * Juiz automático OPCIONAL: um modelo preenche fichas SÓ com as amostras cegas (sem chave). O
 * resultado fica em cego/<grupo>/juiz/ficha-<X>.json com `tipo: 'modelo'` e as violações da
 * validação (ex.: trecho citado que não existe na amostra) anotadas. Nunca substitui a ficha humana.
 */
export async function rodarJuiz(rodada: string, o: { motor: 'codex' | 'claude-code'; modelo: string; effort: string }): Promise<number> {
  const dir = pastaCega(rodada)
  if (!fs.existsSync(dir)) throw new Error('Gere o pacote cego antes (comando cegar).')
  const jaTem = new Set(lerFichas(rodada).filter((f) => f.ficha.tipo === 'modelo').map((f) => `${f.grupo}:${f.letra}`))
  let n = 0
  for (const g of fs.readdirSync(dir).filter((d) => fs.statSync(path.join(dir, d)).isDirectory())) {
    for (const f of fs.readdirSync(path.join(dir, g)).filter((x) => /^amostra-[A-Z]+\d*\.md$/.test(x))) {
      const letra = f.replace(/^amostra-|\.md$/g, '')
      if (jaTem.has(`${g}:${letra}`)) continue
      const { prompt, schema, amostra } = promptDoJuiz(rodada, g, letra)
      console.log(`→ juiz ${g} · ${letra}…`)
      const b = await executarPrompt({
        pasta: path.join(dir, g, 'juiz', `execucao-${letra}`),
        motor: o.motor,
        modelo: o.motor === 'codex' ? o.modelo : '',
        effort: o.effort,
        ambiente: 'native',
        instrucoesBase: null,
        entrada: prompt,
        schema,
        timeoutMs: 10 * 60_000
      })
      if (b.status !== 'ok') {
        console.log(`  erro: ${b.erro}`)
        continue
      }
      const [cenario, operacao] = g.split('__') as [string, Operacao]
      const base = fichaEmBranco({ amostra: letra, cenario, operacao, dominio: 'engenharia', tipo: 'modelo' })
      let parsed: { criterios?: Ficha['criterios']; achados?: Ficha['achados']; comentarioGeral?: string } = {}
      try {
        parsed = JSON.parse(b.bruta)
      } catch {
        console.log('  resposta do juiz não é JSON')
        continue
      }
      const { carregarCenario } = await import('./cenarios')
      const ficha: Ficha = { ...base, dominio: carregarCenario(cenario).dominio, avaliador: `${o.motor}/${b.efetivo.modelo ?? o.modelo}/${o.effort}`, criterios: parsed.criterios ?? {}, achados: parsed.achados, comentarioGeral: parsed.comentarioGeral ?? '' }
      const erros = validarFicha(ficha, amostra)
      gravar(path.join(dir, g, 'juiz'), `ficha-${letra}.json`, { ...ficha, validacao: erros })
      n++
    }
  }
  return n
}
