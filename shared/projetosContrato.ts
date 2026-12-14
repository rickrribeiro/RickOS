import { canal, definirContrato, retorno, v, type Validador } from './contratos/rpc'
import type {
  ClaudeHookStatus,
  DelegationReview,
  GitBranchDetails,
  GithubIssue,
  GitScan,
  Project,
  ProjectCommit,
  ProjectCycle,
  ProjectDelegation,
  ProjectEvent,
  ProjectMilestone,
  ProjectNote,
  ProjectOverview,
  ProjectPatch,
  ProjectRepo,
  ProjectRepoInput,
  ProjectStatusPayload,
  ProjectSuggestionsResult,
  WorkspaceDuplicate
} from './projetos'
import type { TaskWithTag } from './timetracker'

/**
 * Contratos públicos de Projetos (implementação: server/projetos/rpc.ts; cliente: src/modules/projects/api.ts):
 * Central de Projetos (`projects`), marcos, ciclos, delegações ao Claude, notas, issues do GitHub e o painel de git.
 * Nomes, ordem dos argumentos e retornos são os dos canais legados, inclusive os sem chamador no front
 * (`projects:claudeSession`, chamado pelo hook do Claude Code; `projects:radarCheck`; `cycles:update`; `cycles:delete`).
 *
 * Validação por tipo de operação: a fronteira confere a FORMA (ids, tamanhos, booleanos, listas) e só fecha enums
 * onde o domínio já os exige ou onde o valor vai parar num arquivo do usuário (situação do projeto, marca do
 * roadmap, desfecho do ciclo, app de abrir pasta). Textos que o legado gravou livres (estágio, tipo de nota e de
 * evento, tamanho da próxima ação no patch) continuam texto, para linhas antigas seguirem editáveis.
 *
 * Permissões: nada aqui muda quem pode chamar. Todos os canais continuam `remota` (qualquer cliente autenticado),
 * como no legado; o que restringe caminhos de repositório é o domínio (`assertKnownRepo`/lista do último scan em
 * gitscan.ts). `agente.*` DESCREVE efeitos e riscos (classe declarativa/reservada em CLASSIFICACAO_DOS_METADADOS):
 * não autoriza nem expõe nenhum canal a agentes. Os canais que rodam IA, processos que mudam estado, rede para o
 * GitHub ou escrevem fora do banco (`~/.claude/settings.json`, ROADMAP do repositório, worktrees) estão marcados com
 * `aprovacaoHumana`.
 *
 * Conteúdo externo (não confiável): mensagens de commit, nomes de branch, títulos de PR/issue, arquivos dos
 * repositórios (README, ROADMAP), saída de IA (changelog, prompt de delegação, saída da delegação) e eventos que o
 * hook grava a partir do transcript.
 */

const NOME = 500
const CURTO = 64
const COR = 64
const DATA = 64
const CAMINHO = 4_096
const URL = 4_096
const TEXTO = 200_000
const LIMITE = v.opcional(v.inteiro(1, 100_000))

const STATUS = ['incubadora', 'fila', 'baixa', 'foco', 'pausado', 'concluido', 'encerrado'] as const
const TAMANHOS = ['rapida', 'longa'] as const
const MARCAS = [' ', 'x', '~', '-'] as const
const DESFECHOS_DE_CICLO = ['concluido', 'cancelado'] as const
const APPS = ['vscode', 'finder', 'terminal'] as const

const textoOuNada = v.anulavel(v.texto(TEXTO))
const nomeOuNada = v.anulavel(v.texto(NOME))
const urlOuNada = v.anulavel(v.texto(URL))
const dataOuNada = v.anulavel(v.texto(DATA))
const idOuNada = v.anulavel(v.id())
/** Argumentos finais que o legado aceitava omitidos ou null (`?? null` no handler): o cliente pode mandar null. */
const opcionalOuNada = <T>(base: Validador<T>) => v.opcional(v.anulavel(base))

// ── Metadados (declarativos; ver CLASSIFICACAO_DOS_METADADOS) ──
const leitura = { sensibilidade: 'pessoal', efeitos: [], aprovacaoHumana: false, duracaoTipicaMs: 200, conteudo: 'proprio' } as const
/** Lê o git ou arquivos do repositório (commits, branches, ROADMAP, README): conteúdo externo. */
const leituraDoRepositorio = { ...leitura, duracaoTipicaMs: 2_000, conteudo: 'externo' } as const
/** Devolve texto que veio de IA ou do GitHub e foi guardado no banco. */
const leituraExterna = { ...leitura, conteudo: 'externo' } as const
const escrita = { sensibilidade: 'pessoal', efeitos: ['banco'], reversivel: 'sim', aprovacaoHumana: false, duracaoTipicaMs: 200, conteudo: 'proprio' } as const
const exclusao = { ...escrita, reversivel: 'nao', aprovacaoHumana: true } as const
/** Escreve o ROADMAP_RICKOS.md do repositório do projeto (o git do usuário guarda a versão anterior). */
const arquivoDoRepositorio = { sensibilidade: 'pessoal', efeitos: ['arquivo'], reversivel: 'parcial', aprovacaoHumana: false, duracaoTipicaMs: 300, conteudo: 'externo' } as const
/** Roda git/gh que muda o repositório ou sai para o GitHub. */
const gitQueMuda = { sensibilidade: 'pessoal', efeitos: ['processo'], reversivel: 'nao', aprovacaoHumana: true, duracaoTipicaMs: 10_000, conteudo: 'externo' } as const
/** Chama IA (Claude Code CLI pelo gateway): sai do computador e grava o uso. */
/**
 * POLÍTICA EFETIVA (Fase 6A.3), imposta pelo servidor (403 fora deste computador, `server/index.ts`): canal com
 * efeito no host — comando que escreve arquivo ou roda processo, ou comando de git, hooks, processos ou delegações com efeito fora do banco —
 * é `visibilidade: 'local'`; também `detectRepos` (lista pastas no cadastro) e `draftPrompt` (agente com ferramentas
 * de leitura na pasta do projeto). Ficam remotos as consultas (inclusive leituras de git dos repositórios
 * cadastrados), a IA de texto sem ferramentas e a agenda. O teste de contrato de Projetos falha se um canal novo
 * com esses efeitos não for local.
 */
const ia = { sensibilidade: 'pessoal', efeitos: ['ia', 'banco'], reversivel: 'sim', aprovacaoHumana: true, duracaoTipicaMs: 60_000, conteudo: 'externo' } as const

/** Responsabilidade de cada canal (organização e revisão; declarativo). O `tsc` exige uma entrada por canal. */
export type Responsabilidade = 'consulta' | 'persistencia' | 'git' | 'hooks' | 'processos' | 'integracoes' | 'ia' | 'delegacoes'

export const contratoProjects = definirContrato('projects', {
  // consultas
  getAll: canal({ tipo: 'consulta', args: [], retorno: retorno<Project[]>(), agente: leitura, descricao: 'Todos os projetos.' }),
  get: canal({ tipo: 'consulta', args: [v.id()], retorno: retorno<Project | null>(), agente: leitura, descricao: 'Um projeto ou null.' }),
  repos: canal({ tipo: 'consulta', args: [v.opcional(v.id())], retorno: retorno<ProjectRepo[]>(), agente: leitura, descricao: 'Repositórios de workspace (de um projeto ou de todos).' }),
  workspaceDuplicates: canal({ tipo: 'consulta', args: [v.id()], retorno: retorno<WorkspaceDuplicate[]>(), agente: leitura, descricao: 'Projetos cadastrados à parte que são repositórios deste workspace (candidatos a incorporar), com as contagens por tabela.' }),
  events: canal({ tipo: 'consulta', args: [opcionalOuNada(v.id()), LIMITE], retorno: retorno<ProjectEvent[]>(), agente: leituraExterna, descricao: 'Histórico (de um projeto ou de todos), mais recentes primeiro; inclui o que o hook gravou a partir de IA.' }),
  tasks: canal({ tipo: 'consulta', args: [v.id(), LIMITE], retorno: retorno<TaskWithTag[]>(), agente: leitura, descricao: 'Tarefas do timer do projeto (Time Tracker), mais recentes primeiro.' }),
  hours: canal({ tipo: 'consulta', args: [v.texto(DATA), v.texto(DATA)], retorno: retorno<{ projectId: number; minutes: number }[]>(), agente: leitura, descricao: 'Minutos por projeto no intervalo.' }),
  unlinkedTags: canal({ tipo: 'consulta', args: [], retorno: retorno<{ tagId: number; tagName: string; tagColor: string; minutes: number }[]>(), agente: leitura, descricao: 'Tags com horas que não apontam para projeto.' }),
  overview: canal({ tipo: 'consulta', args: [], retorno: retorno<ProjectOverview[]>(), agente: { ...leituraDoRepositorio, conteudo: 'proprio' }, descricao: 'Painel: horas, tarefas, marcos, pulso e alertas por projeto (lê git log dos repositórios locais; só datas e contagens).' }),
  commits: canal({ tipo: 'consulta', args: [v.id(), LIMITE], retorno: retorno<ProjectCommit[]>(), agente: leituraDoRepositorio, descricao: 'Commits recentes dos repositórios do projeto (git log).' }),
  roadmap: canal({ tipo: 'consulta', args: [v.id()], retorno: retorno<{ path: string | null; exists: boolean; content: string }>(), agente: leituraDoRepositorio, descricao: 'Conteúdo do ROADMAP_RICKOS.md do repositório.' }),
  suggestions: canal({ tipo: 'consulta', args: [], retorno: retorno<ProjectSuggestionsResult>(), agente: leituraDoRepositorio, descricao: 'Pastas da pasta de projetos (setting projects_root) ainda não cadastradas, com README/package.json.' }),
  detectRepos: canal({ visibilidade: 'local', tipo: 'consulta', args: [v.texto(CAMINHO)], retorno: retorno<{ rootIsRepo: boolean; repos: ProjectRepoInput[] }>(), agente: { ...leituraDoRepositorio, aprovacaoHumana: true }, descricao: 'Repositórios git dentro de uma pasta (2 níveis) e a URL de origem. A pasta não é conferida contra os projetos.' }),
  hookStatus: canal({ tipo: 'consulta', args: [], retorno: retorno<ClaudeHookStatus>(), agente: leitura, descricao: 'Se o hook SessionEnd do Claude Code está instalado e ligado (lê ~/.claude/settings.json).' }),
  // persistência
  create: canal({
    tipo: 'comando',
    args: [v.texto(NOME), textoOuNada, urlOuNada, v.texto(COR), v.anulavel(v.texto(TEXTO)), opcionalOuNada(v.texto(CAMINHO)), v.opcional(v.texto(CURTO)), opcionalOuNada(v.texto(TEXTO)), opcionalOuNada(v.texto(TEXTO)), opcionalOuNada(v.texto(TEXTO))],
    retorno: retorno<Project>(),
    agente: escrita,
    descricao: 'Cria um projeto (estágio padrão ideia). O caminho local é gravado como veio.'
  }),
  update: canal({
    tipo: 'comando',
    args: [v.id(), v.texto(NOME), textoOuNada, urlOuNada, v.texto(COR), v.inteiro(0, 1), v.anulavel(v.texto(TEXTO)), opcionalOuNada(v.texto(CAMINHO)), v.opcional(v.texto(CURTO)), opcionalOuNada(v.texto(TEXTO)), opcionalOuNada(v.texto(TEXTO)), opcionalOuNada(v.texto(TEXTO))],
    retorno: retorno<Project>(),
    agente: escrita,
    descricao: 'Edita os dados básicos do projeto.'
  }),
  setStage: canal({ tipo: 'comando', args: [v.id(), v.texto(CURTO)], retorno: retorno<void>(), agente: escrita, descricao: 'Muda o estágio (arrastar no funil).' }),
  delete: canal({ tipo: 'comando', args: [v.id()], retorno: retorno<void>(), agente: exclusao, descricao: 'Exclui o projeto (repositórios de workspace saem; agentes perdem o vínculo).' }),
  ignoreSuggestion: canal({ tipo: 'comando', args: [v.texto(CAMINHO)], retorno: retorno<void>(), agente: escrita, descricao: 'Esconde uma pasta das sugestões.' }),
  restoreSuggestions: canal({ tipo: 'comando', args: [], retorno: retorno<void>(), agente: escrita, descricao: 'Volta a mostrar as pastas escondidas.' }),
  setRepos: canal({
    tipo: 'comando',
    args: [v.id(), v.lista(v.objetoCom({ path: v.texto(CAMINHO) }, { name: v.texto(NOME), githubRepoUrl: v.anulavel(v.texto(URL)) }), 1_000)],
    retorno: retorno<ProjectRepo[]>(),
    agente: escrita,
    descricao: 'Substitui os repositórios do workspace (caminho vazio sai; nome padrão = última parte do caminho).'
  }),
  absorb: canal({ tipo: 'comando', args: [v.id(), v.id()], retorno: retorno<boolean>(), agente: { ...exclusao, duracaoTipicaMs: 1_000 }, descricao: 'Incorpora o projeto (2º) no workspace (1º): move tudo o que aponta para ele e o apaga, numa transação.' }),
  patch: canal({ tipo: 'comando', args: [v.id(), v.objeto<ProjectPatch>()], retorno: retorno<Project>(), agente: escrita, descricao: 'Atualiza só os campos enviados (lista branca no domínio); próxima ação vira tarefa; mudanças entram no histórico.' }),
  setStatus: canal({
    tipo: 'comando',
    args: [v.id(), v.um(STATUS), v.opcional(v.objetoCom({}, { reason: textoOuNada, resumeAt: dataOuNada, resumeCondition: textoOuNada, nextAction: textoOuNada, retrospective: textoOuNada, note: textoOuNada }))],
    retorno: retorno<Project>(),
    agente: escrita,
    descricao: 'Muda a situação registrando a decisão no histórico (pausa, encerramento, retomada).'
  }),
  completeNextAction: canal({
    tipo: 'comando',
    args: [v.id(), textoOuNada, opcionalOuNada(v.um(TAMANHOS)), opcionalOuNada(v.id())],
    retorno: retorno<Project>(),
    agente: escrita,
    descricao: 'Conclui a próxima ação (fica no histórico; a tarefa vinculada é concluída) e define a seguinte.'
  }),
  addEvent: canal({ tipo: 'comando', args: [v.id(), v.texto(CURTO), textoOuNada], retorno: retorno<void>(), agente: escrita, descricao: 'Acrescenta uma entrada ao histórico.' }),
  linkTodos: canal({ tipo: 'comando', args: [v.lista(v.id(), 10_000), idOuNada, opcionalOuNada(v.id())], retorno: retorno<void>(), agente: escrita, descricao: 'Vincula tarefas do TODO ao projeto (e ao marco), pelo dono (tarefas).' }),
  setTodoMilestone: canal({ tipo: 'comando', args: [v.id(), idOuNada], retorno: retorno<void>(), agente: escrita, descricao: 'Põe uma tarefa num marco.' }),
  linkTag: canal({ tipo: 'comando', args: [v.id(), idOuNada], retorno: retorno<void>(), agente: escrita, descricao: 'Vincula uma tag do timer ao projeto (pelo dono, Time Tracker).' }),
  radarCheck: canal({ tipo: 'comando', args: [], retorno: retorno<number>(), agente: { ...escrita, duracaoTipicaMs: 5_000 }, descricao: 'Roda o radar agora: lê git dos projetos e pode gerar notificações; grava a hora da verificação.' }),
  // integrações externas
  setSchedule: canal({
    tipo: 'comando',
    args: [v.id(), v.lista(v.inteiro(0, 6), 7), v.anulavel(v.texto(CURTO)), v.anulavel(v.numero()), v.booleano()],
    retorno: retorno<{ eventLink: string | null }>(),
    agente: { ...escrita, efeitos: ['banco', 'rede'], reversivel: 'parcial', duracaoTipicaMs: 3_000 },
    descricao: 'Dias e horário de trabalho no projeto; com sincronização, cria/atualiza/apaga o evento recorrente no Google Agenda.'
  }),
  // arquivos do repositório
  roadmapSet: canal({ visibilidade: 'local', tipo: 'comando', args: [v.id(), v.inteiro(0), v.texto(TEXTO), v.um(MARCAS)], retorno: retorno<{ content: string }>(), agente: arquivoDoRepositorio, descricao: 'Marca um item do ROADMAP_RICKOS.md (a linha tem de conter o texto esperado).' }),
  roadmapCreate: canal({ visibilidade: 'local', tipo: 'comando', args: [v.id()], retorno: retorno<{ content: string }>(), agente: arquivoDoRepositorio, descricao: 'Cria o ROADMAP_RICKOS.md a partir do modelo (devolve o existente, se houver).' }),
  roadmapSetMany: canal({ visibilidade: 'local',
    tipo: 'comando',
    args: [v.id(), v.lista(v.objetoCom({ line: v.inteiro(0), expected: v.texto(TEXTO) }), 10_000), v.um(MARCAS)],
    retorno: retorno<{ content: string }>(),
    agente: arquivoDoRepositorio,
    descricao: 'Marca vários itens do ROADMAP_RICKOS.md de uma vez.'
  }),
  roadmapNumber: canal({ visibilidade: 'local', tipo: 'comando', args: [v.id()], retorno: retorno<{ content: string; added: number }>(), agente: arquivoDoRepositorio, descricao: 'Numera (#N) os itens do ROADMAP_RICKOS.md que ainda não têm número.' }),
  // hooks do Claude Code
  claudeSession: canal({ visibilidade: 'local',
    tipo: 'comando',
    args: [v.objetoCom({}, { cwd: v.texto(CAMINHO), transcriptPath: v.texto(CAMINHO), sessionId: v.texto(NOME), reason: v.anulavel(v.texto(NOME)) })],
    retorno: retorno<{ accepted: boolean; project: string | null; reason?: string }>(),
    agente: { ...ia, efeitos: ['ia', 'banco', 'processo'], duracaoTipicaMs: 100 },
    descricao: 'Chamado pelo hook SessionEnd do Claude Code: se a pasta é de um projeto, resume a sessão em segundo plano (IA) e preenche "onde parei". Responde na hora.'
  }),
  hookInstall: canal({ visibilidade: 'local', tipo: 'comando', args: [], retorno: retorno<ClaudeHookStatus>(), agente: { ...exclusao, efeitos: ['arquivo', 'banco'], reversivel: 'parcial' }, descricao: 'Instala o hook: grava o script e a chave do hook na pasta de dados e acrescenta a entrada em ~/.claude/settings.json (com cópia).' }),
  hookUninstall: canal({ visibilidade: 'local', tipo: 'comando', args: [], retorno: retorno<ClaudeHookStatus>(), agente: { ...exclusao, efeitos: ['arquivo'], reversivel: 'parcial' }, descricao: 'Tira a entrada de ~/.claude/settings.json e apaga o script.' }),
  hookConfig: canal({ tipo: 'comando', args: [v.booleano(), v.anulavel(v.texto(NOME))], retorno: retorno<ClaudeHookStatus>(), agente: escrita, descricao: 'Liga/desliga o "onde parei" automático e escolhe o modelo do resumo.' })
})

export const contratoMilestones = definirContrato('milestones', {
  getAll: canal({ tipo: 'consulta', args: [], retorno: retorno<ProjectMilestone[]>(), agente: leitura, descricao: 'Todos os marcos.' }),
  create: canal({ tipo: 'comando', args: [v.id(), v.texto(NOME), dataOuNada], retorno: retorno<ProjectMilestone>(), agente: escrita, descricao: 'Cria um marco.' }),
  toggle: canal({ tipo: 'comando', args: [v.id(), v.umNumero([0, 1] as const)], retorno: retorno<void>(), agente: escrita, descricao: 'Marca (1) ou desmarca (0) o marco como feito.' }),
  delete: canal({ tipo: 'comando', args: [v.id()], retorno: retorno<void>(), agente: exclusao, descricao: 'Exclui o marco.' }),
  update: canal({ tipo: 'comando', args: [v.id(), v.texto(NOME), dataOuNada, idOuNada, textoOuNada], retorno: retorno<void>(), agente: escrita, descricao: 'Edita título, data, ciclo e descrição do marco.' })
})

export const contratoCycles = definirContrato('cycles', {
  getAll: canal({ tipo: 'consulta', args: [opcionalOuNada(v.id())], retorno: retorno<ProjectCycle[]>(), agente: leituraExterna, descricao: 'Ciclos (de um projeto ou de todos); o changelog pode ter sido escrito por IA.' }),
  commits: canal({ tipo: 'consulta', args: [v.id()], retorno: retorno<{ hash: string; subject: string; date: string }[]>(), agente: leituraDoRepositorio, descricao: 'Commits do período do ciclo (git log).' }),
  create: canal({ tipo: 'comando', args: [v.id(), v.texto(NOME), textoOuNada, v.texto(DATA), dataOuNada], retorno: retorno<ProjectCycle>(), agente: escrita, descricao: 'Abre um ciclo (o projeto passa a contínuo; entra no histórico).' }),
  update: canal({ tipo: 'comando', args: [v.id(), v.texto(NOME), textoOuNada, dataOuNada], retorno: retorno<void>(), agente: escrita, descricao: 'Edita nome, objetivo e prazo do ciclo.' }),
  extend: canal({ tipo: 'comando', args: [v.id(), v.texto(DATA), textoOuNada], retorno: retorno<void>(), agente: escrita, descricao: 'Estende o prazo (conta a prorrogação; entra no histórico).' }),
  close: canal({ tipo: 'comando', args: [v.id(), v.um(DESFECHOS_DE_CICLO), textoOuNada], retorno: retorno<void>(), agente: escrita, descricao: 'Encerra o ciclo; concluído sem changelog ganha um agrupado pelos commits (git log, sem IA).' }),
  delete: canal({ tipo: 'comando', args: [v.id()], retorno: retorno<void>(), agente: exclusao, descricao: 'Exclui o ciclo (os marcos saem dele).' }),
  changelog: canal({ tipo: 'comando', args: [v.id(), v.booleano()], retorno: retorno<string>(), agente: { ...ia, efeitos: ['ia', 'banco'] }, descricao: 'Gera e grava o changelog do ciclo pelos commits; com IA (projetos.changelog), reescreve com o Claude.' })
})

export const contratoDelegations = definirContrato('delegations', {
  getAll: canal({ tipo: 'consulta', args: [opcionalOuNada(v.id())], retorno: retorno<ProjectDelegation[]>(), agente: leituraExterna, descricao: 'Delegações (de um projeto ou de todas), com a saída do Claude.' }),
  review: canal({ tipo: 'consulta', args: [v.id()], retorno: retorno<DelegationReview>(), agente: leituraDoRepositorio, descricao: 'Commits, diff e arquivos não commitados do worktree da delegação (git, só leitura).' }),
  start: canal({ visibilidade: 'local',
    tipo: 'comando',
    args: [v.id(), textoOuNada, textoOuNada],
    retorno: retorno<ProjectDelegation>(),
    agente: { ...ia, efeitos: ['ia', 'banco', 'processo', 'arquivo'], reversivel: 'parcial', duracaoTipicaMs: 1_000 },
    descricao: 'Delega a próxima ação ao Claude (projetos.delegacao): cria worktree e branch ao lado do repositório e roda o Claude nele em segundo plano (pode editar e commitar no worktree). Responde com a delegação criada.'
  }),
  draftPrompt: canal({ visibilidade: 'local', tipo: 'comando', args: [v.id(), textoOuNada, textoOuNada], retorno: retorno<string>(), agente: ia, descricao: 'O Claude lê o repositório (só leitura) e devolve um prompt de delegação (projetos.montarDelegacao). Nada é executado.' }),
  cancel: canal({ visibilidade: 'local', tipo: 'comando', args: [v.id()], retorno: retorno<void>(), agente: { ...escrita, efeitos: ['banco', 'processo'], reversivel: 'nao' }, descricao: 'Interrompe o Claude da delegação e a marca cancelada.' }),
  discard: canal({ visibilidade: 'local', tipo: 'comando', args: [v.id()], retorno: retorno<void>(), agente: { ...gitQueMuda, efeitos: ['processo', 'arquivo', 'banco'] }, descricao: 'Descarta: remove o worktree (forçado) e apaga a branch.' }),
  accept: canal({ tipo: 'comando', args: [v.id()], retorno: retorno<void>(), agente: escrita, descricao: 'Marca a delegação como aceita (o merge é do usuário).' }),
  pr: canal({ visibilidade: 'local', tipo: 'comando', args: [v.id()], retorno: retorno<{ url: string }>(), agente: { ...gitQueMuda, efeitos: ['processo', 'rede', 'banco'] }, descricao: 'Envia a branch (git push) e abre o PR no GitHub (gh pr create).' })
})

export const contratoProjectNotes = definirContrato('projectNotes', {
  getAll: canal({ tipo: 'consulta', args: [v.id()], retorno: retorno<ProjectNote[]>(), agente: leitura, descricao: 'Notas, links e decisões do projeto.' }),
  save: canal({
    tipo: 'comando',
    args: [v.objetoCom({ projectId: v.id(), kind: v.texto(CURTO), title: v.texto(NOME), body: textoOuNada, url: urlOuNada }, { id: v.anulavel(v.id()), pinned: v.inteiro(0, 1) })],
    retorno: retorno<ProjectNote>(),
    agente: escrita,
    descricao: 'Cria (sem id) ou edita uma nota; decisão nova entra no histórico.'
  }),
  delete: canal({ tipo: 'comando', args: [v.id()], retorno: retorno<void>(), agente: exclusao, descricao: 'Exclui a nota.' })
})

export const contratoGithub = definirContrato('github', {
  getIssues: canal({ tipo: 'consulta', args: [], retorno: retorno<GithubIssue[]>(), agente: leituraExterna, descricao: 'Issues espelhadas do GitHub e as locais.' }),
  sync: canal({ visibilidade: 'local', tipo: 'comando', args: [], retorno: retorno<number>(), agente: { ...escrita, efeitos: ['rede', 'banco', 'processo'], reversivel: 'parcial', duracaoTipicaMs: 15_000, conteudo: 'externo' }, descricao: 'Sincroniza as issues dos repositórios dos projetos (API do GitHub ou gh; substitui as espelhadas, sincronizar de novo refaz) e grava a hora.' }),
  createLocal: canal({ tipo: 'comando', args: [v.texto(NOME), v.texto(NOME), textoOuNada], retorno: retorno<GithubIssue>(), agente: escrita, descricao: 'Cria uma issue local (ainda não enviada ao GitHub).' }),
  deleteIssue: canal({ tipo: 'comando', args: [v.id()], retorno: retorno<void>(), agente: exclusao, descricao: 'Apaga a issue do banco (local ou espelhada; nada muda no GitHub).' }),
  createOnGithub: canal({ visibilidade: 'local', tipo: 'comando', args: [v.id()], retorno: retorno<GithubIssue>(), agente: { ...ia, efeitos: ['ia', 'rede', 'processo', 'banco'], reversivel: 'nao' }, descricao: 'Cria no GitHub uma issue local, pelo Claude com gh (github.criarIssue).' })
})

export const contratoGit = definirContrato('git', {
  details: canal({ tipo: 'consulta', args: [v.texto(CAMINHO), v.anulavel(v.texto(NOME)), v.anulavel(v.texto(CAMINHO))], retorno: retorno<GitBranchDetails>(), agente: leituraDoRepositorio, descricao: 'Commits, arquivos e diff de uma branch (o repositório tem de estar no último scan).' }),
  scan: canal({ visibilidade: 'local',
    tipo: 'comando',
    args: [v.opcional(v.objetoCom({}, { prs: v.booleano(), refreshPrs: v.booleano() }))],
    retorno: retorno<GitScan>(),
    agente: { ...leituraDoRepositorio, efeitos: ['rede'], reversivel: 'sim', duracaoTipicaMs: 10_000 },
    descricao: 'Varre repositórios, worktrees e branches (git, só leitura) e, salvo prs: false, consulta os PRs no GitHub (gh). Nada é gravado.'
  }),
  summary: canal({ visibilidade: 'local', tipo: 'comando', args: [], retorno: retorno<GitScan>(), agente: { ...leituraDoRepositorio, efeitos: ['rede'], reversivel: 'sim', duracaoTipicaMs: 10_000 }, descricao: 'O último scan (até 10 min) ou um novo, com PRs.' }),
  prune: canal({ visibilidade: 'local', tipo: 'comando', args: [v.texto(CAMINHO)], retorno: retorno<string>(), agente: gitQueMuda, descricao: 'git worktree prune no repositório (tem de estar no scan).' }),
  fetch: canal({ visibilidade: 'local', tipo: 'comando', args: [v.texto(CAMINHO)], retorno: retorno<string>(), agente: { ...gitQueMuda, efeitos: ['processo', 'rede'], reversivel: 'sim', aprovacaoHumana: false }, descricao: 'git fetch --all --prune no repositório (tem de estar no scan).' }),
  deleteBranch: canal({ visibilidade: 'local', tipo: 'comando', args: [v.texto(CAMINHO), v.texto(NOME)], retorno: retorno<string>(), agente: { ...gitQueMuda, efeitos: ['processo', 'arquivo'] }, descricao: 'Apaga uma branch já integrada (e o worktree dela). Repositório e branch têm de estar no scan.' }),
  createPr: canal({ visibilidade: 'local', tipo: 'comando', args: [v.texto(CAMINHO), v.texto(NOME)], retorno: retorno<{ url: string }>(), agente: { ...gitQueMuda, efeitos: ['processo', 'rede'] }, descricao: 'Envia a branch e abre o PR (gh pr create --fill).' }),
  openPath: canal({ visibilidade: 'local', tipo: 'comando', args: [v.texto(CAMINHO), v.um(APPS)], retorno: retorno<void>(), agente: { ...gitQueMuda, reversivel: 'sim', aprovacaoHumana: false, duracaoTipicaMs: 1_000, conteudo: 'proprio' }, descricao: 'Abre a pasta (repositório ou worktree do scan) no VS Code, no Finder ou no Terminal deste computador.' })
})

export const CONTRATOS_DE_PROJETOS = [contratoProjects, contratoMilestones, contratoCycles, contratoDelegations, contratoProjectNotes, contratoGithub, contratoGit] as const

type CanaisDe<C extends { ns: string; canais: object }> = `${C['ns']}:${keyof C['canais'] & string}`
type CanalDeProjetos = CanaisDe<(typeof CONTRATOS_DE_PROJETOS)[number]>

/** Organização por responsabilidade (pedido da Fase 5b). Declarativo: não muda permissão nem comportamento. */
export const RESPONSABILIDADE: Record<CanalDeProjetos, Responsabilidade> = {
  'projects:getAll': 'consulta',
  'projects:get': 'consulta',
  'projects:repos': 'consulta',
  'projects:workspaceDuplicates': 'consulta',
  'projects:events': 'consulta',
  'projects:tasks': 'consulta',
  'projects:hours': 'consulta',
  'projects:unlinkedTags': 'consulta',
  'projects:overview': 'consulta',
  'projects:commits': 'git',
  'projects:roadmap': 'consulta',
  'projects:suggestions': 'consulta',
  'projects:detectRepos': 'git',
  'projects:hookStatus': 'hooks',
  'projects:create': 'persistencia',
  'projects:update': 'persistencia',
  'projects:setStage': 'persistencia',
  'projects:delete': 'persistencia',
  'projects:ignoreSuggestion': 'persistencia',
  'projects:restoreSuggestions': 'persistencia',
  'projects:setRepos': 'persistencia',
  'projects:absorb': 'persistencia',
  'projects:patch': 'persistencia',
  'projects:setStatus': 'persistencia',
  'projects:completeNextAction': 'persistencia',
  'projects:addEvent': 'persistencia',
  'projects:linkTodos': 'persistencia',
  'projects:setTodoMilestone': 'persistencia',
  'projects:linkTag': 'persistencia',
  'projects:radarCheck': 'persistencia',
  'projects:setSchedule': 'integracoes',
  'projects:roadmapSet': 'persistencia',
  'projects:roadmapCreate': 'persistencia',
  'projects:roadmapSetMany': 'persistencia',
  'projects:roadmapNumber': 'persistencia',
  'projects:claudeSession': 'hooks',
  'projects:hookInstall': 'hooks',
  'projects:hookUninstall': 'hooks',
  'projects:hookConfig': 'hooks',
  'milestones:getAll': 'consulta',
  'milestones:create': 'persistencia',
  'milestones:toggle': 'persistencia',
  'milestones:delete': 'persistencia',
  'milestones:update': 'persistencia',
  'cycles:getAll': 'consulta',
  'cycles:commits': 'git',
  'cycles:create': 'persistencia',
  'cycles:update': 'persistencia',
  'cycles:extend': 'persistencia',
  'cycles:close': 'persistencia',
  'cycles:delete': 'persistencia',
  'cycles:changelog': 'ia',
  'delegations:getAll': 'delegacoes',
  'delegations:review': 'delegacoes',
  'delegations:start': 'delegacoes',
  'delegations:draftPrompt': 'ia',
  'delegations:cancel': 'delegacoes',
  'delegations:discard': 'delegacoes',
  'delegations:accept': 'delegacoes',
  'delegations:pr': 'delegacoes',
  'projectNotes:getAll': 'consulta',
  'projectNotes:save': 'persistencia',
  'projectNotes:delete': 'persistencia',
  'github:getIssues': 'consulta',
  'github:sync': 'integracoes',
  'github:createLocal': 'persistencia',
  'github:deleteIssue': 'persistencia',
  'github:createOnGithub': 'ia',
  'git:details': 'git',
  'git:scan': 'git',
  'git:summary': 'git',
  'git:prune': 'processos',
  'git:fetch': 'processos',
  'git:deleteBranch': 'processos',
  'git:createPr': 'processos',
  'git:openPath': 'processos'
}
