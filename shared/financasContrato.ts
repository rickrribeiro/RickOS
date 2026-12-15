import { canal, definirContrato, retorno, v } from './contratos/rpc'
import type {
  Account,
  AccountBalanceHistory,
  AccountReserved,
  Budget,
  Category,
  FinanceRule,
  FinanceRuleSuggestion,
  Investment,
  InvestmentGroupDef,
  InvestmentHistory,
  InvestmentMovement,
  MudancaDeCategoria,
  NovaTransacao,
  PluggyInvestmentSyncResult,
  PluggySyncResult,
  RecurringOverride,
  RecurringSuggestion,
  ResultadoReclassificacao,
  ResultadoResetFinancas,
  RulePreviewItem,
  Transaction
} from './financas'

/**
 * Contratos públicos de Finanças (implementação: server/financas/rpc.ts; cliente: src/modules/finance/api.ts).
 * Nomes, ordem dos argumentos e retornos são os dos canais legados (inclusive os sem chamador no front:
 * `finance:resetImportedData`, `pluggy:reclassifyInvestments`, `accounts:update`).
 *
 * Validação por tipo de operação: CRIAR exige o que a interface oferece (tipo de categoria e de transação
 * income|expense); EDITAR aceita o texto gravado, para uma linha antiga (ou importada com outro tipo) continuar
 * editável e corrigível. Valores são números finitos quaisquer (negativos e decimais), sem arredondar nem converter.
 * Meses (YYYY-MM) e datas só têm o tamanho limitado: quem precisa validar o formato é o domínio (`setAccountReserved`).
 *
 * Descrições de transações, nomes de contas/investimentos e movimentações vêm do banco (Open Finance) ou de arquivo
 * importado, sem revisão do usuário: leituras que os devolvem são marcadas como conteúdo externo.
 */

const NOME = 500
const CURTO = 64
const COR = 64
const ICONE = 64
const CHAVE = 200
const MES = 32
const DATA = 64
const TEXTO = 10_000
/** Linhas por chamada em `transactions:bulk` e `financeRules:apply` (o legado não limitava; o corpo HTTP vai até 200 MiB). */
const LINHAS = 1_000_000

const leitura = { sensibilidade: 'pessoal', efeitos: [], aprovacaoHumana: false, duracaoTipicaMs: 200, conteudo: 'proprio' } as const
/** Devolve texto vindo do banco/arquivo importado (descrições, nomes): não confiável. */
const leituraImportada = { ...leitura, conteudo: 'externo' } as const
const escrita = { sensibilidade: 'pessoal', efeitos: ['banco'], reversivel: 'sim', aprovacaoHumana: false, duracaoTipicaMs: 200, conteudo: 'proprio' } as const
const exclusao = { ...escrita, reversivel: 'nao', aprovacaoHumana: true } as const
/** Sobrescreve dados do usuário em massa ou de forma irreversível (não é exclusão de uma linha). */
const escritaEmMassa = { ...escrita, reversivel: 'nao', aprovacaoHumana: true } as const
/** Open Finance (Pluggy): sai do computador e grava o que o banco mandou. */
const openFinance = { sensibilidade: 'pessoal', efeitos: ['rede', 'banco'], reversivel: 'nao', aprovacaoHumana: false, duracaoTipicaMs: 30_000, conteudo: 'externo' } as const

const TIPO_NOVO = ['income', 'expense'] as const
const NATUREZAS = ['normal', 'investment', 'transfer'] as const
/** Sobe (-1) ou desce (1). Falta um `v.um` numérico: 0 passa (o domínio troca a linha com ela mesma e renumera). */
const direcao = v.inteiro(-1, 1)
const idOuNada = v.anulavel(v.id())
const mesOpcional = v.opcional(v.texto(MES))

const LINHA_DE_TRANSACAO = v.objeto<NovaTransacao>({
  accountId: 'number',
  categoryId: 'number',
  amount: 'number',
  currency: 'string',
  type: 'string',
  description: 'string',
  date: 'string',
  ignoredReason: 'string',
  externalId: 'string',
  pending: 'number',
  investment: 'number',
  transfer: 'number',
  paymentMethod: 'string',
  recurring: 'number',
  installmentNumber: 'number',
  installmentTotal: 'number',
  refundOf: 'number'
})
const MUDANCA = v.objeto<MudancaDeCategoria>({ id: 'number', categoryId: 'number' })

export const contratoAccounts = definirContrato('accounts', {
  getAll: canal({ tipo: 'consulta', args: [], retorno: retorno<Account[]>(), agente: leituraImportada, descricao: 'Contas, por nome (as do Open Finance vêm com o nome do banco).' }),
  create: canal({ tipo: 'comando', args: [v.texto(NOME), v.texto(CURTO), v.numero()], retorno: retorno<Account>(), agente: escrita, descricao: 'Cria uma conta (nome, moeda, saldo).' }),
  update: canal({ tipo: 'comando', args: [v.id(), v.texto(NOME), v.texto(CURTO), v.numero()], retorno: retorno<void>(), agente: escrita, descricao: 'Edita nome, moeda e saldo da conta.' }),
  delete: canal({ tipo: 'comando', args: [v.id()], retorno: retorno<void>(), agente: exclusao, descricao: 'Exclui a conta.' }),
  balanceHistory: canal({ tipo: 'consulta', args: [], retorno: retorno<AccountBalanceHistory[]>(), agente: leitura, descricao: 'Saldo de cada conta por mês, como o Open Finance mandou.' }),
  reservedHistory: canal({ tipo: 'consulta', args: [], retorno: retorno<AccountReserved[]>(), agente: leitura, descricao: 'Saldo separado (manual) de cada conta por mês.' }),
  setReserved: canal({ tipo: 'comando', args: [v.id(), v.texto(MES), v.numero()], retorno: retorno<void>(), agente: escrita, descricao: 'Grava o saldo separado da conta no mês (YYYY-MM).' })
})

export const contratoCategories = definirContrato('categories', {
  getAll: canal({ tipo: 'consulta', args: [], retorno: retorno<Category[]>(), agente: leitura, descricao: 'Categorias (receitas e gastos), por tipo e nome.' }),
  create: canal({ tipo: 'comando', args: [v.texto(NOME), v.um(TIPO_NOVO), v.texto(COR)], retorno: retorno<Category>(), agente: escrita, descricao: 'Cria uma categoria (nome, income|expense, cor).' }),
  update: canal({ tipo: 'comando', args: [v.id(), v.texto(NOME), v.texto(COR)], retorno: retorno<void>(), agente: escrita, descricao: 'Edita nome e cor da categoria.' }),
  setFixedIncome: canal({ tipo: 'comando', args: [v.id(), v.booleano()], retorno: retorno<void>(), agente: escrita, descricao: 'Marca a receita como fixa (salário) ou extra.' }),
  delete: canal({ tipo: 'comando', args: [v.id()], retorno: retorno<void>(), agente: exclusao, descricao: 'Exclui a categoria: as transações ficam sem categoria; metas e regras dela somem.' })
})

export const contratoTransactions = definirContrato('transactions', {
  getAll: canal({ tipo: 'consulta', args: [mesOpcional], retorno: retorno<Transaction[]>(), agente: leituraImportada, descricao: 'Transações do mês (YYYY-MM) ou de todos, mais recentes primeiro.' }),
  create: canal({
    tipo: 'comando',
    args: [idOuNada, idOuNada, v.numero(), v.texto(CURTO), v.um(TIPO_NOVO), v.anulavel(v.texto(TEXTO)), v.texto(DATA)],
    retorno: retorno<Transaction>(),
    agente: escrita,
    descricao: 'Lança uma transação (conta, categoria, valor, moeda, income|expense, descrição, data) e recalcula estornos e recorrência.'
  }),
  update: canal({
    tipo: 'comando',
    args: [v.id(), idOuNada, idOuNada, v.numero(), v.texto(CURTO), v.texto(CURTO), v.anulavel(v.texto(TEXTO)), v.texto(DATA)],
    retorno: retorno<void>(),
    agente: escrita,
    descricao: 'Edita a transação (tipo: o texto gravado) e recalcula estornos e recorrência.'
  }),
  delete: canal({ tipo: 'comando', args: [v.id()], retorno: retorno<void>(), agente: exclusao, descricao: 'Exclui a transação e recalcula estornos e recorrência.' }),
  recurringOverrides: canal({ tipo: 'consulta', args: [], retorno: retorno<RecurringOverride[]>(), agente: leitura, descricao: 'Decisões do usuário sobre recorrência, por estabelecimento.' }),
  recurringSuggestions: canal({ tipo: 'consulta', args: [], retorno: retorno<RecurringSuggestion[]>(), agente: leituraImportada, descricao: 'Estabelecimentos com padrão de recorrência ainda não decididos.' }),
  setRecurring: canal({
    tipo: 'comando',
    args: [v.texto(TEXTO), v.anulavel(v.booleano())],
    retorno: retorno<number>(),
    agente: escrita,
    descricao: 'Fixa (true/false) ou devolve à detecção automática (null) a recorrência do estabelecimento; devolve quantas transações mudaram.'
  }),
  setIgnored: canal({ tipo: 'comando', args: [v.id(), v.anulavel(v.texto(TEXTO))], retorno: retorno<void>(), agente: escrita, descricao: 'Ignora a transação nos cálculos (motivo) ou volta a contá-la (null, desfaz o par de estorno).' }),
  setPaymentMethod: canal({ tipo: 'comando', args: [v.id(), v.anulavel(v.texto(CURTO))], retorno: retorno<void>(), agente: escrita, descricao: 'Define a forma de pagamento (null = não identificada).' }),
  setKind: canal({ tipo: 'comando', args: [v.id(), v.um(NATUREZAS)], retorno: retorno<void>(), agente: escrita, descricao: 'Natureza: normal, aplicação/resgate de investimento ou transferência entre contas.' }),
  bulk: canal({
    tipo: 'comando',
    args: [v.lista(LINHA_DE_TRANSACAO, LINHAS)],
    retorno: retorno<number>(),
    agente: { ...escritaEmMassa, duracaoTipicaMs: 2_000 },
    descricao: 'Importa transações (arquivo): aplica as regras às sem categoria, insere numa transação e recalcula estornos e recorrência.'
  })
})

export const contratoFinance = definirContrato('finance', {
  resetImportedData: canal({
    tipo: 'comando',
    args: [],
    retorno: retorno<ResultadoResetFinancas>(),
    agente: { ...exclusao, efeitos: ['banco', 'arquivo'], reversivel: 'parcial', duracaoTipicaMs: 5_000 },
    descricao: 'Manutenção: backup completo do banco e depois zera transações, investimentos e contas (categorias, metas e regras ficam).'
  })
})

export const contratoFinanceRules = definirContrato('financeRules', {
  getAll: canal({ tipo: 'consulta', args: [], retorno: retorno<FinanceRule[]>(), agente: leitura, descricao: 'Regras de categorização, por prioridade.' }),
  create: canal({ tipo: 'comando', args: [v.id(), v.texto(TEXTO)], retorno: retorno<void>(), agente: escrita, descricao: 'Cria uma regra (categoria, palavras-chave) no fim da prioridade.' }),
  update: canal({ tipo: 'comando', args: [v.id(), v.id(), v.texto(TEXTO), v.booleano()], retorno: retorno<void>(), agente: escrita, descricao: 'Edita categoria, palavras-chave e se a regra está ativa.' }),
  delete: canal({ tipo: 'comando', args: [v.id()], retorno: retorno<void>(), agente: exclusao, descricao: 'Exclui a regra.' }),
  move: canal({ tipo: 'comando', args: [v.id(), direcao], retorno: retorno<void>(), agente: escrita, descricao: 'Sobe (-1) ou desce (1) a regra na prioridade.' }),
  preview: canal({ tipo: 'consulta', args: [mesOpcional], retorno: retorno<RulePreviewItem[]>(), agente: leituraImportada, descricao: 'O que as regras mudariam nas transações sem categoria ou em "Outros" (do mês ou de todos).' }),
  apply: canal({
    tipo: 'comando',
    args: [v.lista(MUDANCA, LINHAS)],
    retorno: retorno<void>(),
    agente: escritaEmMassa,
    descricao: 'Aplica as categorias da prévia (e desfaz a marcação automática de transferência dessas transações).'
  }),
  // comando, não consulta: ao listar, apaga/reescreve as pendentes cujas palavras já viraram regra (listRuleSuggestions)
  suggestions: canal({
    tipo: 'comando',
    args: [],
    retorno: retorno<FinanceRuleSuggestion[]>(),
    agente: { ...escrita, reversivel: 'nao', conteudo: 'externo' },
    descricao: 'Sugestões de regra da IA pendentes de aprovação (descarta as palavras que já viraram regra).'
  }),
  analyzing: canal({ tipo: 'consulta', args: [], retorno: retorno<boolean>(), agente: leitura, descricao: 'Se uma análise de regras está rodando no servidor.' }),
  suggest: canal({
    tipo: 'comando',
    args: [mesOpcional],
    retorno: retorno<FinanceRuleSuggestion[]>(),
    agente: { sensibilidade: 'pessoal', efeitos: ['banco', 'ia'], reversivel: 'sim', aprovacaoHumana: true, duracaoTipicaMs: 120_000, conteudo: 'externo' },
    descricao: 'Manda as descrições das transações (do mês ou de todos) à IA, grava as sugestões novas e devolve as pendentes.'
  }),
  approveSuggestion: canal({ tipo: 'comando', args: [v.id(), v.id(), v.texto(TEXTO)], retorno: retorno<void>(), agente: escrita, descricao: 'Aprova a sugestão (categoria e palavras-chave possivelmente editadas) como regra.' }),
  rejectSuggestion: canal({ tipo: 'comando', args: [v.id()], retorno: retorno<void>(), agente: escrita, descricao: 'Rejeita a sugestão (fica registrada para não ser sugerida de novo).' })
})

export const contratoBudgets = definirContrato('budgets', {
  getForMonth: canal({ tipo: 'consulta', args: [v.texto(MES)], retorno: retorno<Budget[]>(), agente: leitura, descricao: 'Metas de gasto do mês (YYYY-MM).' }),
  set: canal({ tipo: 'comando', args: [v.id(), v.texto(MES), v.numero()], retorno: retorno<void>(), agente: escrita, descricao: 'Grava a meta da categoria no mês.' })
})

export const contratoInvestments = definirContrato('investments', {
  getAll: canal({ tipo: 'consulta', args: [], retorno: retorno<Investment[]>(), agente: leituraImportada, descricao: 'Investimentos, por nome.' }),
  history: canal({ tipo: 'consulta', args: [], retorno: retorno<InvestmentHistory[]>(), agente: leitura, descricao: 'Valor de cada investimento por mês (e encerramentos).' }),
  create: canal({
    tipo: 'comando',
    args: [v.texto(NOME), v.anulavel(v.texto(NOME)), v.numero(), v.texto(CURTO), mesOpcional, v.manterOuLimpar(v.texto(CHAVE))],
    retorno: retorno<Investment>(),
    agente: escrita,
    descricao: 'Cria o investimento com o valor inicial no mês (padrão: atual) e o grupo (null = inferido pelo tipo).'
  }),
  setGroup: canal({ tipo: 'comando', args: [v.id(), v.anulavel(v.texto(CHAVE))], retorno: retorno<void>(), agente: escrita, descricao: 'Muda o grupo do investimento (null = volta a inferir pelo tipo).' }),
  setValue: canal({ tipo: 'comando', args: [v.id(), v.texto(MES), v.numero()], retorno: retorno<void>(), agente: escrita, descricao: 'Grava o valor do investimento no mês (reabre se estava encerrado).' }),
  delete: canal({ tipo: 'comando', args: [v.id()], retorno: retorno<void>(), agente: exclusao, descricao: 'Exclui o investimento de todos os meses.' }),
  close: canal({ tipo: 'comando', args: [v.id(), v.texto(MES)], retorno: retorno<void>(), agente: exclusao, descricao: 'Encerra a partir do mês: apaga os registros desse mês em diante (e o investimento, se não sobrar nenhum).' }),
  rename: canal({ tipo: 'comando', args: [v.id(), v.texto(NOME)], retorno: retorno<void>(), agente: escrita, descricao: 'Renomeia o investimento.' }),
  movements: canal({ tipo: 'consulta', args: [], retorno: retorno<InvestmentMovement[]>(), agente: leituraImportada, descricao: 'Movimentações do Open Finance (aportes, resgates, proventos, impostos), por data.' })
})

export const contratoInvestmentGroups = definirContrato('investmentGroups', {
  getAll: canal({ tipo: 'consulta', args: [], retorno: retorno<InvestmentGroupDef[]>(), agente: leitura, descricao: 'Grupos de investimento, na ordem da tela.' }),
  create: canal({ tipo: 'comando', args: [v.texto(NOME), v.texto(ICONE)], retorno: retorno<InvestmentGroupDef>(), agente: escrita, descricao: 'Cria um grupo no fim da lista (antes de "Outros").' }),
  update: canal({ tipo: 'comando', args: [v.texto(CHAVE), v.texto(NOME), v.texto(ICONE)], retorno: retorno<void>(), agente: escrita, descricao: 'Edita nome e ícone do grupo.' }),
  delete: canal({ tipo: 'comando', args: [v.texto(CHAVE)], retorno: retorno<void>(), agente: exclusao, descricao: 'Exclui um grupo criado (os padrão não); os itens voltam ao grupo inferido.' }),
  move: canal({ tipo: 'comando', args: [v.texto(CHAVE), direcao], retorno: retorno<void>(), agente: escrita, descricao: 'Troca a posição do grupo com o vizinho (-1 sobe, 1 desce).' })
})

export const contratoPluggy = definirContrato('pluggy', {
  sync: canal({
    tipo: 'comando',
    args: [mesOpcional],
    retorno: retorno<PluggySyncResult>(),
    agente: openFinance,
    descricao: 'Importa/atualiza as transações do Open Finance (só as novas do mês, se informado), grava a hora da sincronização e recalcula estornos e recorrência.'
  }),
  status: canal({ tipo: 'consulta', args: [], retorno: retorno<boolean>(), agente: leitura, descricao: 'Se as credenciais e o item do Pluggy estão configurados.' }),
  reclassifyInvestments: canal({
    tipo: 'comando',
    args: [],
    retorno: retorno<ResultadoReclassificacao>(),
    agente: { ...openFinance, aprovacaoHumana: true, duracaoTipicaMs: 60_000 },
    descricao: 'Manutenção: rebusca as transações no Pluggy e recalcula só a marcação de investimento das importadas.'
  }),
  syncInvestments: canal({
    tipo: 'comando',
    args: [],
    retorno: retorno<PluggyInvestmentSyncResult>(),
    agente: openFinance,
    descricao: 'Sincroniza os investimentos e as movimentações do Open Finance e grava a hora da sincronização.'
  }),
  connectToken: canal({
    tipo: 'comando',
    args: [],
    retorno: retorno<string>(),
    agente: { ...openFinance, efeitos: ['rede'], reversivel: 'sim', duracaoTipicaMs: 3_000 },
    descricao: 'Cria no Pluggy um token para abrir o Pluggy Connect (vincular um banco). Nada é gravado.'
  })
})

export const CONTRATOS_DE_FINANCAS = [
  contratoAccounts,
  contratoCategories,
  contratoTransactions,
  contratoFinance,
  contratoFinanceRules,
  contratoBudgets,
  contratoInvestments,
  contratoInvestmentGroups,
  contratoPluggy
] as const
