import fs from 'fs'
import path from 'path'
import { carregarCenario, OPERACOES, type Operacao } from './cenarios'
import { calcularIndicadores } from './indicadores'
import { respostaLegivel, textoPrincipal } from './leitura'
import { hash } from './prompts'
import { gravar, pastaExecucao, slug, type RegistroExecucao } from './registro'

/**
 * Importa uma resposta produzida FORA do laboratório (ex.: colada do ChatGPT) como execução da
 * rodada (variante G). Nada é inventado: modelo e data são os que o usuário informar; latência e
 * tokens ficam vazios. O prompt usado, se informado, é guardado junto.
 */
export interface PedidoImportacao {
  rodada: string
  cenario: string
  operacao: Operacao
  arquivo: string
  fonte: string
  modelo: string
  prompt?: string | null
  data?: string | null
  observacao?: string | null
  sobrescrever?: boolean
}

/**
 * Diferenças de ambiente CONHECIDAS de uma resposta importada de um chat (ex.: ChatGPT) em relação às
 * execuções do laboratório. São fatos sobre o método, não suposições sobre a configuração usada:
 * o que não foi informado fica "desconhecido".
 */
export const DIFERENCAS_CHAT_IMPORTADO = [
  'Instruções de sistema próprias do produto de chat, que o laboratório não vê nem controla (o ambiente custom não se aplica).',
  'Ferramentas (busca na web, execução de código, leitura de arquivos) podem estar disponíveis conforme o plano e as opções da conta; o uso não é registrado pelo laboratório.',
  'Memória e instruções personalizadas da conta podem influenciar a resposta, a menos que tenham sido desligadas numa conversa nova.',
  'Modelo, modo de raciocínio e esforço são os escolhidos na interface; só vale o que foi informado na importação.',
  'Latência, tokens e custo não são conhecidos; a resposta é copiada da interface (a formatação pode mudar na cópia).',
  'Uma única amostra; a data da geração é a informada.'
]

export function importarResposta(p: PedidoImportacao): { pasta: string; reg: RegistroExecucao } {
  if (!OPERACOES.includes(p.operacao)) throw new Error(`Operação inválida: ${p.operacao}`)
  if (!p.fonte?.trim()) throw new Error('Informe --fonte (ex.: ChatGPT).')
  if (!p.modelo?.trim()) throw new Error('Informe --modelo como aparecia na interface (ou "desconhecido").')
  const c = carregarCenario(p.cenario)
  if (!fs.existsSync(p.arquivo)) throw new Error(`Arquivo não encontrado: ${p.arquivo}`)
  const bruta = fs.readFileSync(p.arquivo, 'utf8')
  if (!bruta.trim()) throw new Error('Arquivo vazio.')
  const prompt = p.prompt ? fs.readFileSync(p.prompt, 'utf8') : null
  const variante = `G-${slug(p.fonte)}`
  const pasta = pastaExecucao(p.rodada, c.id, p.operacao, variante)
  const anterior = path.join(pasta, 'execucao.json')
  if (fs.existsSync(anterior) && !p.sobrescrever) throw new Error(`Já existe uma importação em ${path.basename(pasta)}. Use outra --rodada ou --sobrescrever.`)
  fs.rmSync(pasta, { recursive: true, force: true })
  const { markdown, json } = respostaLegivel(bruta)
  gravar(pasta, 'resposta-bruta.txt', bruta)
  gravar(pasta, 'resposta.md', `<!-- ${c.id} · ${p.operacao} · importada de ${p.fonte} -->\n\n${markdown}`)
  gravar(pasta, 'indicadores.json', calcularIndicadores(textoPrincipal(bruta, json), json, c, p.operacao))
  const arquivos = ['resposta-bruta.txt', 'resposta.md', 'indicadores.json', 'execucao.json']
  if (prompt) {
    gravar(pasta, 'prompt.md', prompt)
    arquivos.push('prompt.md')
  }
  const reg: RegistroExecucao = {
    formato: 'rickos-estudos-lab/1',
    id: path.basename(pasta),
    rodada: p.rodada,
    criadaEm: new Date().toISOString(),
    cenario: c.id,
    operacao: p.operacao,
    origem: 'externa',
    variante: { id: variante, rotulo: `Importada: ${p.fonte} (${p.modelo})`, motor: 'externo', modeloPedido: p.modelo, effortPedido: '(desconhecido)', ambiente: 'externo', instrucoesBase: null, prompt: prompt ? 'informado (prompt.md)' : 'não informado', contrato: 'livre' },
    efetivo: { cli: null, modelo: p.modelo, modeloFonte: 'informado pelo usuário na importação', effort: null, argumentos: null, cwd: null, schema: false, promptHash: prompt ? hash(prompt) : null, promptCaracteres: prompt?.length ?? null, camadasVisiveis: null },
    metricas: { duracaoMs: null, tokensEntrada: null, tokensEntradaCache: null, tokensSaida: null, tokensRaciocinio: null, custoInformadoUsd: null, observacao: 'Importada manualmente: latência, tokens e configuração do provedor não são conhecidos.' },
    status: 'importada',
    erro: null,
    externa: { fonte: p.fonte, modeloInformado: p.modelo, data: p.data ?? null, observacao: p.observacao ?? null, diferencasConhecidas: DIFERENCAS_CHAT_IMPORTADO },
    arquivos: arquivos.sort()
  }
  gravar(pasta, 'execucao.json', reg)
  return { pasta, reg }
}
