import { definirChamada, ex } from '../definicao'
import { F_RECALIBRAR, INSTRUCOES_COMUNS } from './pedagogia/textos'
import { PERFIL_PLANO } from './perfis'
import { prepararTutor, type ParamsTutor } from './masterclass'

/**
 * Estudos → "ficou avançado demais": nova sequência inicial para o roteiro aprovado, sem duplicar a
 * árvore (prompt F). Saída: SCHEMA_RECALIBRAR. Aplicar exige a minha aprovação.
 * Usado em: server/estudos/recalibrar.ts.
 */
export const estudosRecalibrar = definirChamada<ParamsTutor>({
  id: 'estudos.recalibrar',
  modulo: 'estudos',
  tipo: 'executa',
  motor: 'codex',
  modelo: PERFIL_PLANO.modelo,
  effort: PERFIL_PLANO.effort,
  arquivo: 'estudos/recalibrar.ts + estudos/pedagogia/textos.ts',
  usadoEm: 'server/estudos/recalibrar.ts',
  sistema: INSTRUCOES_COMUNS,
  template: `## Instrução pedagógica (F — recalibrar o início)
${F_RECALIBRAR}

## O que eu disse
{{pedido}}

## Contexto enviado pelo app (ponto de partida, briefing do roteiro, mapa com IDs e o que cada item já tem)
{{contexto}}

## Contrato de saída
JSON: diagnostico, pontoDePartida ({destino, autonomiaAtual, adjacentes, fonte, hipotese, perguntaPratica, exigeParaAcompanhar}), entrada ({titulo, porque, modulos[...]}), ajustes ([{id, acao: manter|adiar|remover, motivo}]), abertura ({titulo, situacao, aula, primeiroPasso, pergunta}).`,
  preparar: prepararTutor,
  exemplo: { idioma: 'pt-BR', idiomaAlvo: '—', contexto: ex('ponto de partida, briefing, mapa com IDs'), pedido: ex('ficou avançado demais: só mantive módulos prontos') }
})
