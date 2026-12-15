import { canal, definirContrato, retorno, v } from './rpc'

/**
 * Contrato `erros:*` (Fase 7.1, docs/operacao/erros-em-runtime.md): o front entrega ao servidor as falhas que só ele
 * vê (rejeição não tratada, erro global, falha em segundo plano). Tudo que chega é dado não confiável: o servidor
 * limita tamanhos aqui, refaz a redução e a sanitização (server/erros/registro.ts) e limita a frequência. Credenciais
 * de finalidade (hook, observação, agente) não alcançam o canal: só a sessão da interface.
 */
export const OPERACOES_DO_FRONT = ['segundo-plano', 'rejeicao-nao-tratada', 'erro-global'] as const

export const contratoErros = definirContrato('erros', {
  registrar: canal({
    tipo: 'comando',
    args: [
      v.objetoCom(
        { operacao: v.um(OPERACOES_DO_FRONT), classe: v.texto(80), mensagem: v.texto(2_000), pilha: v.texto(16_000) },
        { pagina: v.opcional(v.texto(60)), codigo: v.opcional(v.texto(60)) }
      )
    ],
    retorno: retorno<void>(),
    agente: { sensibilidade: 'publico', efeitos: ['arquivo'], reversivel: 'sim', aprovacaoHumana: false, duracaoTipicaMs: 5, conteudo: 'externo' },
    descricao: 'Registra uma falha do front no log local de erros (sanitizado no servidor).'
  })
})
