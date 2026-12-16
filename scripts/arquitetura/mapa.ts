/**
 * Mapa de módulos do rickOS: a quem pertence cada caminho do repositório. Fonte única para a baseline
 * (`baseline.ts`), as regras de dependência (`server/__tests__/arquitetura-fronteiras.test.ts`) e o escopo de
 * tarefa (`escopo.ts`). Regra: o prefixo mais longo vence; o que não casa com nada é "desconhecido" e quebra a
 * regra de cobertura (todo arquivo novo precisa de dono).
 *
 * Categorias (docs/arquitetura/README.md):
 *   shell       composição da aplicação (boot, registro de RPC, roteamento, navegação)
 *   dominio     contexto delimitado de negócio (fatia vertical: servidor + shared + front)
 *   integrador  junta vários domínios para uma visão (Home, Jarvis); só consome contratos públicos
 *   plataforma  infraestrutura sem regra de negócio (banco, eventos, i18n, segurança, IA-gateway, UI base)
 *   hub         arquivo legado que concentra vários domínios; tem dono "legado" até ser desmontado
 */
export type Categoria = 'shell' | 'dominio' | 'integrador' | 'plataforma' | 'hub'

export interface Modulo {
  id: string
  categoria: Categoria
  /** prefixos de caminho (arquivo ou pasta, com "/" final) */
  caminhos: string[]
}

export const MODULOS: Modulo[] = [
  // ── shell ──
  { id: 'shell', categoria: 'shell', caminhos: ['server/index.ts', 'server/main.ts', 'src/App.tsx', 'src/main.tsx', 'src/iniciar.tsx', 'src/navigation.ts', 'electron/', 'index.html', 'src/vite-env.d.ts', 'src/modulos/', 'server/modulos.ts'] },
  // ── hubs legados (um dono só, "legado"; o ratchet mede quanto ainda passa por eles) ──
  { id: 'hub:rpc', categoria: 'hub', caminhos: ['server/rpc.ts'] },
  { id: 'hub:queries', categoria: 'hub', caminhos: ['server/database/queries.ts'] },
  { id: 'hub:schema', categoria: 'hub', caminhos: ['server/database/schema.ts', 'server/database/schemaPlanejamento.ts', 'server/database/aiSeeds.ts'] },
  { id: 'hub:tipos', categoria: 'hub', caminhos: ['src/types/'] },
  { id: 'hub:api', categoria: 'hub', caminhos: ['src/api/createApi.ts'] },
  { id: 'hub:catalogoIa', categoria: 'hub', caminhos: ['shared/prompts/catalogo.ts', 'shared/prompts/exemplos.ts', 'server/ia/__tests__/guardrails.test.ts'] },
  // ── plataforma ──
  { id: 'plataforma:banco', categoria: 'plataforma', caminhos: ['server/database/'] },
  // base do servidor: ambiente, configuração, permissões, segurança e cifra; não depende do banco (o banco depende dela)
  { id: 'plataforma:base', categoria: 'plataforma', caminhos: ['server/ambiente.ts', 'server/arquivosSeguros.ts', 'server/build.ts', 'server/config.ts', 'server/events.ts', 'server/exigirRuntimeNoBoot.ts', 'server/permissoes.ts', 'server/processos.ts', 'server/runtime.ts', 'server/seguranca.ts', 'server/services/secrets.ts', 'server/erros/registro.ts', 'server/erros/armazenamento.ts', 'server/erros/classificar.ts', 'shared/erros/'] },
  // serviços do servidor que usam o banco: configurações chave-valor, notificações, backup
  { id: 'plataforma:servidor', categoria: 'plataforma', caminhos: ['server/configuracoes.ts', 'server/confirmacaoLocal.ts', 'server/jobs.ts', 'server/services/notifications.ts', 'server/services/notificationsRpc.ts', 'server/backup/', 'shared/backup.ts', 'server/__tests__/'] },
  { id: 'plataforma:contratos', categoria: 'plataforma', caminhos: ['shared/contratos/', 'shared/modulos/', 'server/contratos.ts', 'server/manifesto.ts', 'src/api/contratos.ts', 'src/modulos/tipos.ts'] },
  // erros em runtime (Fase 7.1): o gravador é base (banco, jobs e RPC registram falhas); análise, CLI e skill ficam no módulo
  { id: 'erros', categoria: 'plataforma', caminhos: ['server/erros/', 'scripts/erros/', 'src/utils/registroDeErros.ts', 'docs/operacao/erros-em-runtime.md', '.claude/skills/analisar-logs/'] },
  { id: 'plataforma:i18n', categoria: 'plataforma', caminhos: ['server/i18n/', 'src/i18n/', 'shared/i18n.ts'] },
  { id: 'plataforma:ia', categoria: 'plataforma', caminhos: ['server/ia/', 'server/services/claude.ts', 'shared/prompts/definicao.ts', 'shared/prompts/motores.ts', 'shared/prompts/padroes.ts', 'shared/prompts/README.md', 'shared/prompts/ia/', 'shared/chatgpt.ts', 'shared/telemetriaDeAgentes.ts', 'shared/ia.ts'] },
  { id: 'plataforma:front', categoria: 'plataforma', caminhos: ['src/api/', 'src/components/', 'src/icons/', 'src/store/', 'src/styles/', 'src/utils/', 'src/index.css', 'src/modules/_shared/', 'shared/recargaDeChunk.ts'] },
  { id: 'plataforma:ferramentas', categoria: 'plataforma', caminhos: ['scripts/', 'experiments/'] },
  // ── domínios ──
  { id: 'agentes', categoria: 'dominio', caminhos: ['server/agentes/', 'src/modules/agentes/', 'shared/agentes'] },
  { id: 'automacoes', categoria: 'dominio', caminhos: ['server/automacoes/', 'src/modules/automations/', 'shared/automacoes', 'shared/prompts/automacoes/'] },
  { id: 'braindump', categoria: 'dominio', caminhos: ['src/modules/braindump/', 'shared/prompts/braindump/'] },
  { id: 'calendario', categoria: 'dominio', caminhos: ['server/calendario/', 'src/modules/calendar/', 'server/services/google.ts', 'shared/calendario.ts', 'shared/calendarioContrato.ts'] },
  { id: 'decisoes', categoria: 'dominio', caminhos: ['server/decisoes/', 'src/modules/decisoes/', 'shared/decisoes/', 'scripts/decisoes/', 'docs/decisoes/'] },
  { id: 'entretenimento', categoria: 'dominio', caminhos: ['server/entretenimento/', 'src/modules/entretenimento/', 'shared/entretenimento', 'shared/prompts/entretenimento/', 'docs/entretenimento.md'] },
  { id: 'estudos', categoria: 'dominio', caminhos: ['server/estudos/', 'src/modules/estudos/', 'shared/estudos', 'shared/prompts/estudos/', 'shared/aulaRica.ts', 'shared/aprovacaoCurriculo.ts', 'shared/autoriaExterna.ts', 'shared/briefingEstudo.ts', 'shared/calibracaoInicial.ts', 'shared/granularidade.ts', 'shared/planejamentoV2.ts', 'docs/estudos.md', 'docs/studies/'] },
  { id: 'financas', categoria: 'dominio', caminhos: ['shared/financas', 'server/financas/', 'src/modules/finance/', 'shared/finance.ts', 'shared/prompts/financas/', 'server/services/pluggy.ts', 'server/services/financeRules.ts', 'server/services/financeRuleSuggestions.ts', 'server/services/recurring.ts', 'server/services/refunds.ts'] },
  { id: 'habitos', categoria: 'dominio', caminhos: ['server/habitos/', 'src/modules/habits/', 'src/modules/goals/', 'shared/habitos'] },
  { id: 'links', categoria: 'dominio', caminhos: ['server/links/', 'src/modules/links/', 'shared/links/', 'shared/prompts/links/', 'docs/links/'] },
  { id: 'memoria', categoria: 'dominio', caminhos: ['server/memory/', 'src/modules/memory/', 'shared/memory.ts', 'shared/prompts/memoria/', 'docs/memoria/'] },
  { id: 'mensagens', categoria: 'dominio', caminhos: ['server/chats/', 'src/modules/chats/', 'src/modules/crm/', 'shared/chats.ts', 'shared/contatosContrato.ts', 'shared/prompts/mensagens/', 'shared/prompts/crm/', 'docs/mensagens.md'] },
  { id: 'noticias', categoria: 'dominio', caminhos: ['src/modules/news/', 'server/services/news.ts', 'server/services/newsRadar.ts', 'server/services/rss.ts', 'server/services/__tests__/newsRadar', 'shared/news.ts', 'shared/prompts/noticias/'] },
  { id: 'passagens', categoria: 'dominio', caminhos: ['server/flights/', 'src/modules/flights/', 'shared/flights.ts', 'shared/prompts/passagens/', 'docs/passagens.md'] },
  { id: 'projetos', categoria: 'dominio', caminhos: ['server/projetos/', 'src/modules/projects/', 'shared/roadmap.ts', 'shared/projetos.ts', 'shared/projetosContrato.ts', 'shared/prompts/projetos/', 'shared/prompts/github/', 'server/services/github.ts', 'server/services/gitscan.ts', 'server/services/projectHub.ts', 'server/services/projectRepos.ts', 'server/services/projectScan.ts', 'server/services/delegation.ts', 'server/services/claudeHook.ts', 'docs/ROADMAP_RICKOS.md'] },
  { id: 'promptRunner', categoria: 'dominio', caminhos: ['server/aiconv/', 'shared/aiConversations.ts', 'shared/promptRunnerContrato.ts', 'shared/prompts/promptRunner/', 'src/modules/promptRunner/'] },
  { id: 'configuracoes', categoria: 'dominio', caminhos: ['src/modules/settings/'] },
  { id: 'tarefas', categoria: 'dominio', caminhos: ['server/tarefas/', 'src/modules/todo/', 'src/modules/inbox/', 'shared/tarefas', 'shared/prompts/inbox/'] },
  { id: 'timetracker', categoria: 'dominio', caminhos: ['server/timetracker/', 'src/modules/timetracker/', 'shared/timetracker'] },
  { id: 'viagens', categoria: 'dominio', caminhos: ['server/viagens/', 'src/modules/travel/', 'src/modules/travel-stays/', 'shared/viagens.ts', 'shared/viagensContrato.ts', 'shared/prompts/viagens/'] },
  // ── integradores ──
  { id: 'home', categoria: 'integrador', caminhos: ['src/modules/home/', 'shared/prompts/home/'] },
  { id: 'jarvis', categoria: 'integrador', caminhos: ['src/modules/jarvis/', 'shared/prompts/assistente/'] },
]

const ORDENADOS = MODULOS.flatMap((m) => m.caminhos.map((c) => ({ c, m }))).sort((a, b) => b.c.length - a.c.length)

/** Módulo dono do caminho (relativo à raiz, com "/"), ou null se nenhum prefixo casa. */
export function moduloDe(caminho: string): Modulo | null {
  const p = caminho.replace(/\\/g, '/')
  // testes de um módulo pertencem ao módulo (server/<dom>/__tests__/ já cai no prefixo do domínio)
  for (const { c, m } of ORDENADOS) if (c.endsWith('/') ? p.startsWith(c) : p === c || p.startsWith(c)) return m
  return null
}

export const moduloPorId = (id: string): Modulo | undefined => MODULOS.find((m) => m.id === id)
