/**
 * Contrato público do Prompt Runner (`conv:*`) e das skills do Claude Code (`claudeSkills:*`) (Fase 6B.0). Mesma
 * forma dos contratos de Projetos (`shared/projetosContrato.ts`): argumentos validados na fronteira, visibilidade
 * imposta pelo servidor, metadados declarativos para revisores e agentes.
 *
 * POLÍTICA EFETIVA (imposta pelo servidor, testada):
 *  - só deste computador (`visibilidade: 'local'`, 403 de fora): commit, descartar arquivo, PR, remover worktree e
 *    gravar skill (escreve configuração de agente que vale para sessões futuras);
 *  - remoto, com política POR CAMPO no handler (`server/aiconv/rpc.ts`): criar/editar conversa não escolhe
 *    `bypassPermissions` nem o comando do Claude de fora; apagar com remoção do worktree é só local; enviar mensagem de
 *    fora nunca roda em `bypassPermissions` (nem conversa antiga) e só roda na pasta de um projeto confirmada aqui;
 *  - aprovar plano só volta para `default`/`acceptEdits` (o validador fecha o enum).
 *
 * O que os agentes respondem (turnos, diffs, mensagens de commit sugeridas, sessões do terminal) é conteúdo
 * `externo`: dado não confiável, nunca instrução.
 */
import type { AiConversation, AiConversationPatch, AiImageInput, AiPendingQuestion, AiPromptResponse, AiTurn, ClaudeSkillInfo, ClaudeUsageSnapshot, ConvChanges, ConvFileDiff, ConvListPage, ConvListQuery, ConvTurnsPage, SlashCommandInfo, TerminalSession } from './aiConversations'
import { canal, definirContrato, retorno, v, type MetaAgente, type Validador } from './contratos/rpc'

const ID = 64
/** Id de sessão do Claude Code (UUID): é o que localiza o transcript no servidor. */
const sessao = (): Validador<string> => ({
  descricao: 'uuid',
  validar: (x) => (typeof x === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x) ? { ok: true, valor: x } : { ok: false, erro: 'id de sessão inválido' })
})
export const MODOS_DE_PERMISSAO = ['default', 'acceptEdits', 'plan', 'bypassPermissions'] as const
export const EFFORTS_DA_CONVERSA = ['', 'low', 'medium', 'high', 'xhigh', 'max'] as const
const IMAGEM_B64 = 7 * 1024 * 1024

const patch = (): Validador<AiConversationPatch> =>
  v.objetoCom(
    {},
    {
      title: v.texto(200),
      projectId: v.anulavel(v.id()),
      agentId: v.anulavel(v.texto(ID)),
      skillIds: v.lista(v.texto(200), 100),
      model: v.texto(100),
      effort: v.um(EFFORTS_DA_CONVERSA),
      permissionMode: v.um(MODOS_DE_PERMISSAO),
      pinned: v.booleano(),
      archived: v.booleano(),
      claudeCommand: v.texto(300),
      useWorktree: v.booleano()
    }
  ) as unknown as Validador<AiConversationPatch>
const imagens = (): Validador<AiImageInput[]> =>
  v.lista(v.objetoCom({ mediaType: v.um(['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const), data: v.texto(IMAGEM_B64) }, { thumb: v.texto(100_000) }), 8) as unknown as Validador<AiImageInput[]>
const resposta = (): Validador<AiPromptResponse> =>
  v.objetoCom(
    { kind: v.um(['allow', 'deny', 'answer', 'approvePlan', 'chat'] as const) },
    { always: v.booleano(), message: v.texto(4000), answers: v.objeto<Record<string, string>>(), mode: v.um(['default', 'acceptEdits'] as const) }
  ) as unknown as Validador<AiPromptResponse>

const leitura: MetaAgente = { sensibilidade: 'pessoal', efeitos: [], aprovacaoHumana: false, duracaoTipicaMs: 200, conteudo: 'externo' }
const escrita: MetaAgente = { sensibilidade: 'pessoal', efeitos: ['banco'], reversivel: 'sim', aprovacaoHumana: false, duracaoTipicaMs: 200, conteudo: 'proprio' }
/** Roda o agente (Claude Code) com ferramentas na pasta da conversa: sai do computador e age nele. */
const execucao: MetaAgente = { sensibilidade: 'pessoal', efeitos: ['ia', 'processo', 'arquivo', 'banco'], reversivel: 'parcial', aprovacaoHumana: true, duracaoTipicaMs: 60_000, conteudo: 'externo' }
const gitQueMuda: MetaAgente = { sensibilidade: 'pessoal', efeitos: ['processo', 'arquivo'], reversivel: 'nao', aprovacaoHumana: true, duracaoTipicaMs: 5_000, conteudo: 'externo' }

export const contratoConv = definirContrato('conv', {
  list: canal({ tipo: 'consulta', args: [v.opcional(v.objeto<ConvListQuery>())], retorno: retorno<ConvListPage>(), agente: leitura, descricao: 'Conversas (com filtro e cursor).' }),
  get: canal({
    tipo: 'consulta',
    args: [v.texto(ID), v.opcional(v.objetoCom({}, { limit: v.inteiro(1, 500), sinceId: v.anulavel(v.inteiro(0)) }))],
    retorno: retorno<{ conversation: AiConversation; turns: AiTurn[]; hasMoreTurns: boolean } | null>(),
    agente: leitura,
    descricao: 'Conversa e os turnos mais recentes (respostas do agente: conteúdo externo).'
  }),
  olderTurns: canal({ tipo: 'consulta', args: [v.texto(ID), v.inteiro(0), v.opcional(v.inteiro(1, 500))], retorno: retorno<ConvTurnsPage>(), agente: leitura, descricao: 'Turnos anteriores.' }),
  create: canal({ tipo: 'comando', args: [v.opcional(patch())], retorno: retorno<AiConversation>(), agente: escrita, descricao: 'Cria conversa. De fora: sem bypassPermissions nem comando do Claude.' }),
  update: canal({ tipo: 'comando', args: [v.texto(ID), patch()], retorno: retorno<AiConversation | null>(), agente: escrita, descricao: 'Edita conversa. De fora: não muda para bypassPermissions nem troca o comando do Claude.' }),
  delete: canal({ tipo: 'comando', args: [v.texto(ID), v.opcional(v.booleano())], retorno: retorno<boolean>(), agente: { ...escrita, reversivel: 'nao', aprovacaoHumana: true }, descricao: 'Apaga a conversa; remover o worktree junto é só local.' }),
  send: canal({ tipo: 'comando', args: [v.texto(ID), v.texto(200_000), v.opcional(imagens())], retorno: retorno<boolean>(), agente: execucao, descricao: 'Envia mensagem: roda o Claude Code na pasta da conversa (ou entra na fila).' }),
  fork: canal({ tipo: 'comando', args: [v.texto(ID)], retorno: retorno<AiConversation>(), agente: escrita, descricao: 'Ramifica a conversa (mesmo histórico, sessão nova no próximo envio).' }),
  changes: canal({ tipo: 'consulta', args: [v.texto(ID)], retorno: retorno<ConvChanges>(), agente: leitura, descricao: 'Arquivos alterados na pasta da conversa.' }),
  fileDiff: canal({ tipo: 'consulta', args: [v.texto(ID), v.texto(4096), v.opcional(v.texto(1024))], retorno: retorno<ConvFileDiff>(), agente: leitura, descricao: 'Diff de um arquivo da conversa.' }),
  commit: canal({ visibilidade: 'local', tipo: 'comando', args: [v.texto(ID), v.texto(20_000), v.opcional(v.lista(v.texto(4096), 5000)), v.opcional(v.texto(1024))], retorno: retorno<string>(), agente: gitQueMuda, descricao: 'Commit na pasta da conversa.' }),
  discard: canal({ visibilidade: 'local', tipo: 'comando', args: [v.texto(ID), v.texto(4096), v.opcional(v.texto(1024))], retorno: retorno<boolean>(), agente: gitQueMuda, descricao: 'Descarta as mudanças de um arquivo.' }),
  pr: canal({ visibilidade: 'local', tipo: 'comando', args: [v.texto(ID), v.opcional(v.texto(1024))], retorno: retorno<string>(), agente: { ...gitQueMuda, efeitos: ['processo', 'rede'] }, descricao: 'Push e pull request (gh).' }),
  suggestCommit: canal({ tipo: 'comando', args: [v.texto(ID), v.opcional(v.texto(1024))], retorno: retorno<string>(), agente: { sensibilidade: 'pessoal', efeitos: ['ia', 'banco'], reversivel: 'sim', aprovacaoHumana: true, duracaoTipicaMs: 20_000, conteudo: 'externo' }, descricao: 'Sugere mensagem de commit (IA de texto, sem ferramentas).' }),
  removeWorktree: canal({ visibilidade: 'local', tipo: 'comando', args: [v.texto(ID)], retorno: retorno<boolean>(), agente: gitQueMuda, descricao: 'Apaga o worktree e a branch da conversa.' }),
  cancel: canal({ tipo: 'comando', args: [v.texto(ID)], retorno: retorno<boolean>(), agente: { ...escrita, efeitos: ['processo', 'banco'] }, descricao: 'Interrompe o turno (encerra o grupo de processos do agente).' }),
  markSeen: canal({ tipo: 'comando', args: [v.texto(ID)], retorno: retorno<boolean>(), agente: escrita, descricao: 'Marca como vista.' }),
  slashCommands: canal({ tipo: 'consulta', args: [v.anulavel(v.texto(ID)), v.opcional(v.id())], retorno: retorno<SlashCommandInfo[]>(), agente: leitura, descricao: 'Comandos / para o autocompletar.' }),
  respond: canal({
    tipo: 'comando',
    args: [v.texto(ID), v.texto(200), resposta()],
    retorno: retorno<boolean>(),
    agente: { ...execucao, duracaoTipicaMs: 200 },
    descricao: 'Resposta humana a um pedido pendente do agente (permissão, pergunta, plano). Aprovar plano só volta para default/acceptEdits.'
  }),
  pendingQuestions: canal({ tipo: 'consulta', args: [], retorno: retorno<AiPendingQuestion[]>(), agente: leitura, descricao: 'Perguntas (AskUserQuestion) esperando resposta nas conversas em execução; responder é conv:respond.' }),
  removeQueued: canal({ tipo: 'comando', args: [v.texto(ID), v.inteiro(0, 1000)], retorno: retorno<void>(), agente: escrita, descricao: 'Tira uma mensagem da fila.' }),
  usageLimits: canal({ tipo: 'consulta', args: [v.opcional(v.booleano())], retorno: retorno<ClaudeUsageSnapshot>(), agente: leitura, descricao: 'Limites de uso das contas (roda /usage e o app-server do Codex localmente, sem prompt).' }),
  terminalSessions: canal({ tipo: 'consulta', args: [], retorno: retorno<TerminalSession[]>(), agente: leitura, descricao: 'Sessões do Claude Code no terminal (pastas e títulos).' }),
  importTerminal: canal({ tipo: 'comando', args: [sessao(), v.opcional(v.texto(4096))], retorno: retorno<AiConversation>(), agente: escrita, descricao: 'Importa uma sessão do terminal. A pasta de configuração só pode ser ~/.claude ou ~/.claude-<nome>.' }),
  resync: canal({ tipo: 'comando', args: [v.texto(ID)], retorno: retorno<{ updated: boolean }>(), agente: escrita, descricao: 'Recarrega os turnos do transcript.' }),
  terminalCommand: canal({ tipo: 'consulta', args: [v.texto(ID)], retorno: retorno<string | null>(), agente: leitura, descricao: 'Comando para continuar a conversa no terminal (texto; nada é executado).' })
})

export const contratoClaudeSkills = definirContrato('claudeSkills', {
  list: canal({ tipo: 'consulta', args: [v.opcional(v.booleano())], retorno: retorno<ClaudeSkillInfo[]>(), agente: leitura, descricao: 'Skills e comandos do Claude Code do usuário e dos projetos.' }),
  read: canal({ tipo: 'consulta', args: [v.texto(1024)], retorno: retorno<{ info: ClaudeSkillInfo; content: string }>(), agente: leitura, descricao: 'Conteúdo de uma skill.' }),
  save: canal({
    visibilidade: 'local',
    tipo: 'comando',
    args: [v.texto(1024), v.texto(500_000)],
    retorno: retorno<ClaudeSkillInfo>(),
    agente: { sensibilidade: 'pessoal', efeitos: ['arquivo'], reversivel: 'parcial', aprovacaoHumana: true, duracaoTipicaMs: 200, conteudo: 'proprio' },
    descricao: 'Grava uma skill: configuração que todo agente futuro carrega. Só deste computador.'
  })
})

export const CONTRATOS_DO_PROMPT_RUNNER = [contratoConv, contratoClaudeSkills] as const
