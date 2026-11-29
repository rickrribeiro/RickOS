import type { EstadoCalibracaoV2, NivelEspecifico } from '../../../shared/calibracaoInicial'
import type { BriefingExternoV2 as BriefingExternoV2View } from '../../../shared/autoriaExterna'
import type { EstadoPlanoV2, ProblemaPlano } from '../../../shared/planejamentoV2'
import type { ArtefatoVisivelV2, ConversaTutorV2, DiffV2, InicioV2View, MaterialV2, PainelV2, RevisaoTecnicaV2, RunV2View } from '../../../shared/estudosV2'
import type {
  MaterialView,
  DiagnosticoCodex,
  IaPerfisView,
  LessonRow,
  LessonView,
  ModeloImportOpts,
  ModeloPreview,
  RecalibracaoView,
  StartMode,
  PlanRow,
  RunRow,
  TurnRow,
  AdoptApply,
  AdoptPreview,
  GitConfig,
  GitStatus,
  LinkPreview,
  RestoreReport,
  SyncResult,
  AttemptRow,
  CardFilters,
  CardOut,
  CardStatus,
  CategoryRow,
  CheckpointInput,
  CheckpointRow,
  CheckpointTarget,
  ContinueAction,
  ImportFileIn,
  ImportPreviewItem,
  LibraryTopic,
  PinnedAction,
  QuestionInput,
  QuestionOut,
  QuestionRow,
  QueueFilters,
  Rating,
  ReviewItem,
  SourceInput,
  SourceRow,
  StateRow,
  StudyCardInput,
  TimeFilters,
  TimeOption,
  TopicInput,
  TopicRow,
  TopicStatus
} from '../../../shared/estudos'

/** `window.api.estudos`: canais `estudos:<método>` (server/estudos/rpc.ts) + evento `estudos:updated`. */
export interface EstudosApi {
  library(): Promise<LibraryTopic[]>
  topic(id: number): Promise<TopicRow | null>
  createTopic(input: TopicInput): Promise<TopicRow>
  createFuture(name: string): Promise<TopicRow>
  updateTopic(id: number, patch: Partial<TopicInput>): Promise<TopicRow>
  setTopicStatus(id: number, status: TopicStatus): Promise<TopicRow>
  continue(): Promise<ContinueAction>
  prefs(): Promise<{ newPerDay: number; pinned: PinnedAction | null }>
  setPinned(p: PinnedAction | null): Promise<void>
  setNewPerDay(n: number): Promise<void>
  timeOptions(minutes: number, filters?: TimeFilters): Promise<{ fits: TimeOption[]; fallback: TimeOption[] }>

  categories(): Promise<CategoryRow[]>
  createCategory(name: string): Promise<CategoryRow>
  renameCategory(id: number, name: string): Promise<void>
  deleteCategory(id: number): Promise<void>

  cards(f?: CardFilters): Promise<CardOut[]>
  createCard(input: StudyCardInput): Promise<CardOut>
  updateCard(id: number, input: StudyCardInput): Promise<CardOut>
  setCardStatus(id: number, status: CardStatus): Promise<void>
  setStateSuspended(stateId: number, suspended: boolean): Promise<void>
  deleteCard(id: number): Promise<void>
  queue(f?: QueueFilters): Promise<{ items: ReviewItem[]; newLeft: number; newPerDay: number; dueTotal: number }>
  review(stateId: number, rating: Rating): Promise<StateRow>

  sources(topicId: number, nodeId?: number | null): Promise<SourceRow[]>
  createSource(s: SourceInput): Promise<SourceRow>
  updateSource(id: number, patch: Partial<SourceInput>): Promise<SourceRow>
  deleteSource(id: number): Promise<void>
  previewImport(topicId: number, files: ImportFileIn[]): Promise<ImportPreviewItem[]>
  applyImport(
    topicId: number,
    nodeId: number | null,
    files: (ImportFileIn & { decision: 'create' | 'update' | 'skip'; title?: string })[]
  ): Promise<{ created: number; updated: number; skipped: number }>

  saveCheckpoint(c: CheckpointInput): Promise<CheckpointRow>
  checkpoint(topicId: number, nodeId: number | null, target: CheckpointTarget, refId?: number | null): Promise<CheckpointRow | null>

  questions(f?: { topicId?: number | null; nodeId?: number | null; includeArchived?: boolean; allGroups?: boolean }): Promise<QuestionOut[]>
  createQuestion(q: QuestionInput): Promise<QuestionRow>
  updateQuestion(id: number, patch: Partial<QuestionInput> & { status?: 'active' | 'archived'; revisit?: boolean }): Promise<void>
  deleteQuestion(id: number): Promise<void>
  recordAttempt(id: number, a: { answer?: string | null; helpUsed?: string | null; outcome: AttemptRow['outcome'] }): Promise<AttemptRow>
  attempts(id: number): Promise<AttemptRow[]>

  uploadAttachment(name: string, mime: string, base64: string): Promise<{ fileName: string; ref: string; mime: string; size: number }>
  exportAll(): Promise<{ path: string; base64: string }[]>
  gitStatus(): Promise<GitStatus>
  gitPreview(cfg: Partial<GitConfig>): Promise<LinkPreview>
  gitLink(cfg: GitConfig & { previewId: string }): Promise<GitConfig>
  gitUnlink(): Promise<void>
  sync(): Promise<SyncResult>
  gitTree(): Promise<string[]>
  restoreFromRepo(): Promise<RestoreReport>
  recalibrar(topicId: number, pedido: string, ponto?: { startMode?: StartMode | null; startText?: string | null }): Promise<RunRow>
  recalibracao(topicId: number): Promise<RecalibracaoView | null>
  aplicarRecalibracao(suggestionId: number, escolhas?: Record<number, 'manter' | 'adiar' | 'remover'>): Promise<{ nodeIds: number[]; lessonId: number | null }>
  descartarRecalibracao(suggestionId: number): Promise<void>
  modeloExport(topicId: number, opts?: { aulas?: boolean; notas?: boolean }): Promise<{ nome: string; conteudo: string }>
  modeloPreview(json: string, topicId?: number | null): Promise<ModeloPreview>
  modeloImport(json: string, opts: ModeloImportOpts): Promise<{ topicId: number; itens: number; aulas: number; notas: number; primeiraAulaNodeId: number | null }>
  adoptPreview(subpath: string, topicId: number | null): Promise<AdoptPreview>
  adoptApply(input: AdoptApply): Promise<{ topicId: number; created: number; updated: number; skipped: number; images: number }>

  iaPerfis(): Promise<IaPerfisView>
  setIaPerfil(perfil: 'plano' | 'aula' | 'editorial', modelo: string, effort: string): Promise<void>
  iaDiagnostico(): Promise<DiagnosticoCodex>
  iaRuns(f?: { topicId?: number | null; nodeId?: number | null; limit?: number }): Promise<RunRow[]>
  iaCancel(runId: number): Promise<void>
  masterclass(topicId: number, pedido: string): Promise<RunRow>
  masterclassContext(topicId: number): Promise<{ chars: number; contexto: string }>
  plans(topicId: number): Promise<PlanRow[]>
  editPlan(planId: number, content: unknown): Promise<PlanRow>
  discardPlan(planId: number): Promise<void>
  approvePlan(planId: number, content?: unknown): Promise<{ nodeIds: number[]; lessonId: number | null }>
  lessons(topicId: number): Promise<LessonRow[]>
  openLesson(topicId: number, nodeId: number | null): Promise<LessonView>
  lesson(lessonId: number): Promise<LessonView>
  sendTurn(lessonId: number, text: string, clientKey: string): Promise<RunRow>
  retryTurn(lessonId: number): Promise<RunRow>
  appendToNote(topicId: number, nodeId: number | null, text: string): Promise<void>

  material(topicId: number, nodeId: number | null): Promise<MaterialView>
  prepareNode(topicId: number, nodeId: number | null, opts?: { vocabulario?: string[] }): Promise<RunRow>
  regenerateSection(topicId: number, nodeId: number | null, secao: string): Promise<RunRow>
  reviewNote(topicId: number, nodeId: number | null): Promise<RunRow>
  suggestSubtopics(topicId: number, nodeId: number | null, direcao?: string | null): Promise<RunRow>
  acceptEditorial(id: number, opts?: { text?: string | null; anchor?: string | null; replace?: boolean }): Promise<{ ok: true; content: string } | { ok: false; reason: 'stale' | 'ambiguous' | 'decided' }>
  decideSuggestion(id: number, status: 'rejected' | 'comment' | 'pending'): Promise<void>
  acceptSubtopic(id: number, opts?: { parentId?: number | null; title?: string | null; position?: number | null }): Promise<number>
  saveItemAsQuestion(topicId: number, nodeId: number | null, kind: 'recall' | 'exercise' | 'socratic', prompt: string, reference: string | null, hint: string | null): Promise<number>

  // Learning Engine v2 (piloto opt-in por tópico; server/estudos/v2/rpc.ts)
  v2Topicos(): Promise<{ id: number; name: string }[]>
  v2CriarTopico(input: V2NovoTopico): Promise<number>
  v2AtualizarTopico(topicId: number, input: V2NovoTopico): Promise<{ perfilMudou: boolean }>
  v2SetArquitetoPerfil(topicId: number, perfil: 'sol' | 'astra'): Promise<void>
  v2PularUnidade(topicId: number, unidadeUid: string, pulada: boolean): Promise<void>
  v2Calibracao(topicId: number): Promise<EstadoCalibracaoV2>
  v2CalibrarIniciar(topicId: number): Promise<void>
  v2CalibrarResponder(topicId: number, sessaoUid: string, sondaId: string, status: 'respondida' | 'pulada' | 'indisponivel', resposta: string | null): Promise<void>
  v2CalibrarEnviar(topicId: number, sessaoUid: string): Promise<void>
  v2CalibrarConfirmar(topicId: number, sessaoUid: string, respostas?: { incertezaId: string; resposta: string }[]): Promise<{ perfilVersao: number }>
  v2Esclarecer(topicId: number, respostas: { incertezaId: string; resposta: string }[]): Promise<{ perfilVersao: number }>
  v2CalibrarDescartar(topicId: number, sessaoUid: string): Promise<void>
  v2SemCalibracao(topicId: number, motivo: 'nao-necessaria' | 'pulada'): Promise<void>
  v2Painel(topicId: number): Promise<PainelV2>
  v2CartoesPorUnidade(topicId: number): Promise<{ unidadeUid: string; nodeId: number; ativos: number; sugeridos: number; vencidos: number; novos: number }[]>
  v2GerarCurriculo(topicId: number, forcarNova?: boolean, versaoPrompt?: '1.1' | '1.2' | '1.3'): Promise<InicioV2View>
  v2Revisar(curriculumId: number, forcarNova?: boolean, versaoPrompt?: '1.0' | '1.1'): Promise<InicioV2View>
  v2DecidirAchado(findingId: number, decisao: 'aceito' | 'recusado' | 'pendente', nota?: string | null): Promise<unknown>
  v2Corrigir(curriculumId: number): Promise<InicioV2View>
  v2Plano(topicId: number): Promise<EstadoPlanoV2>
  v2PlanoCriar(topicId: number): Promise<string>
  v2PlanoGerarMapa(topicId: number, planUid: string, forcarNova?: boolean): Promise<InicioV2View>
  v2PlanoEditarMapa(topicId: number, planUid: string, conteudo: string, baseSha: string): Promise<{ uid: string; status: string; problemas: ProblemaPlano[] }>
  v2PlanoAprovarMapa(topicId: number, planUid: string, sha: string): Promise<{ invalidadas: string[]; vigentes: string[] }>
  v2PlanoExpandir(topicId: number, planUid: string, fases?: string[], forcar?: boolean): Promise<{ fila: string[]; iniciada: string | null }>
  v2PlanoCancelar(topicId: number, planUid: string): Promise<number>
  v2PlanoCompor(topicId: number, planUid: string): Promise<{ uid: string; status: string; sha: string; problemas: ProblemaPlano[] }>
  v2PlanoPublicar(topicId: number, planUid: string, sha: string): Promise<{ curriculumId: number }>
  v2PlanoArquivar(topicId: number, planUid: string): Promise<void>
  v2PlanoDecidirProposta(topicId: number, planUid: string, parteUid: string, chave: string, decisao: 'resolvida' | 'rejeitada' | null, nota?: string | null): Promise<{ publicado: boolean; motivo: string | null }>
  v2Editar(curriculumId: number, conteudo: unknown, motivo?: string | null): Promise<number>
  v2Aprovar(topicId: number, curriculumId: number, ativoEsperado: number | null, semRevisao?: boolean, confirmacao?: { uid: string; versao: number }): Promise<number>
  v2Descartar(curriculumId: number): Promise<void>
  v2Diff(curriculumId: number): Promise<DiffV2 | null>
  v2GerarDiagnostico(topicId: number, unitUid: string, opts?: { forcarNova?: boolean; pedido?: string | null }): Promise<InicioV2View>
  v2GerarAula(topicId: number, unitUid: string, opts?: { forcarNova?: boolean; pedido?: string | null; versaoPrompt?: '1.0' | '1.1' }): Promise<InicioV2View>
  v2Abrir(artifactId: number): Promise<ArtefatoVisivelV2>
  v2Versoes(unitUid: string, kind: string): Promise<{ id: number; version: number; createdAt: string; atual: boolean; promptId: string | null; importada: boolean }[]>
  v2ExportarAula(topicId: number, unitUid: string, opts?: { versao?: '1.0' | '1.1'; pedido?: string | null }): Promise<BriefingExternoV2View>
  v2ImportarAula(input: { topicId: number; unitUid: string; markdown: string; origemDeclarada: string | null; curriculoIdEsperado: number; briefing: { promptId: string; sha256: string } | null }): Promise<{ artifactId: number; versao: number; virouAtual: boolean; duplicada: boolean; avisos: string[]; ajustes: string[] }>
  v2Selecionar(artifactId: number): Promise<void>
  v2Material(artifactId: number): Promise<MaterialV2>
  v2GerarPratica(topicId: number, aulaArtifactId: number, opts?: { forcarNova?: boolean; pedido?: string | null }): Promise<InicioV2View>
  v2GerarWorkshop(topicId: number, unitUid: string, opts?: { forcarNova?: boolean; pedido?: string | null }): Promise<InicioV2View>
  v2VersoesPratica(aulaUid: string): Promise<{ id: number; version: number; createdAt: string; atual: boolean }[]>
  v2Responder(input: { artifactId: number; itemId: string; answer: string; idempotencyKey: string; autoavaliacao?: 'consegui' | 'parcial' | 'nao-consegui' | 'pulei' | null }): Promise<{ material: MaterialV2; tentativaUid: string }>
  v2Pista(artifactId: number, itemId: string): Promise<MaterialV2>
  v2Revelar(artifactId: number, itemId: string): Promise<MaterialV2>
  v2Indisponivel(artifactId: number, itemId: string, motivo: 'recurso' | 'desistencia'): Promise<MaterialV2>
  v2Associar(artifactId: number, itemId: string, criterioUid: string, ativa: boolean): Promise<MaterialV2>
  v2Avaliar(tentativaUid: string, forcarNova?: boolean): Promise<InicioV2View>
  v2AprovarCartoes(ids: number[]): Promise<void>
  v2RecusarCartoes(ids: number[]): Promise<void>
  v2RevisarTecnicamente(topicId: number, artifactId: number, forcarNova?: boolean): Promise<InicioV2View>
  v2RevisaoTecnica(artifactId: number): Promise<RevisaoTecnicaV2>
  v2ConversaTutor(aulaArtifactId: number): Promise<ConversaTutorV2>
  v2PerguntarTutor(input: { topicId: number; aulaArtifactId: number; pergunta: string; trecho?: string | null; modo?: 'leitura' | 'explicacao' | 'pista' | 'feedback'; atividade?: { artifactId: number; itemId: string } | null; idempotencyKey: string }): Promise<InicioV2View>
  v2Concluir(topicId: number, unitUid: string, concluida: boolean): Promise<void>
  v2Cancelar(runId: number): Promise<void>
  v2Run(runId: number): Promise<RunV2View>
}

export interface V2NovoTopico {
  nome: string
  tipoEstudo: 'engenharia' | 'idioma' | 'outro'
  idiomaExplicacao: string
  idiomaAlvo: string | null
  pedidoOriginal: string
  objetivoFormacao: string
  conhecimentoEspecifico: string
  conhecimentosAdjacentes: string[]
  nivelEspecifico: NivelEspecifico | null
  restricoes: string[]
  decisoesReservadas: string[]
  /** Ritmo das aulas (orienta só o Curriculum Architect); null = não informado. */
  granularidade: 'focada' | 'equilibrada' | 'extensa' | null
  preferenciaDescricao: string | null
  arquitetoPerfil: 'sol' | 'astra'
}

export const ESTUDOS_METHODS: (keyof EstudosApi)[] = [
  'library',
  'topic',
  'createTopic',
  'createFuture',
  'updateTopic',
  'setTopicStatus',
  'continue',
  'prefs',
  'setPinned',
  'setNewPerDay',
  'timeOptions',
  'categories',
  'createCategory',
  'renameCategory',
  'deleteCategory',
  'cards',
  'createCard',
  'updateCard',
  'setCardStatus',
  'setStateSuspended',
  'deleteCard',
  'queue',
  'review',
  'sources',
  'createSource',
  'updateSource',
  'deleteSource',
  'previewImport',
  'applyImport',
  'saveCheckpoint',
  'checkpoint',
  'questions',
  'createQuestion',
  'updateQuestion',
  'deleteQuestion',
  'recordAttempt',
  'attempts',
  'uploadAttachment',
  'exportAll',
  'gitStatus',
  'gitPreview',
  'gitLink',
  'gitUnlink',
  'sync',
  'gitTree',
  'restoreFromRepo',
  'modeloExport',
  'recalibrar',
  'recalibracao',
  'aplicarRecalibracao',
  'descartarRecalibracao',
  'modeloPreview',
  'modeloImport',
  'adoptPreview',
  'adoptApply',
  'iaPerfis',
  'setIaPerfil',
  'iaDiagnostico',
  'iaRuns',
  'iaCancel',
  'masterclass',
  'masterclassContext',
  'plans',
  'editPlan',
  'discardPlan',
  'approvePlan',
  'lessons',
  'openLesson',
  'lesson',
  'sendTurn',
  'retryTurn',
  'appendToNote',
  'material',
  'prepareNode',
  'regenerateSection',
  'reviewNote',
  'suggestSubtopics',
  'acceptEditorial',
  'decideSuggestion',
  'acceptSubtopic',
  'saveItemAsQuestion',
  'v2Topicos',
  'v2CriarTopico',
  'v2AtualizarTopico',
  'v2SetArquitetoPerfil',
  'v2PularUnidade',
  'v2Calibracao',
  'v2CalibrarIniciar',
  'v2CalibrarResponder',
  'v2CalibrarEnviar',
  'v2CalibrarConfirmar',
  'v2CalibrarDescartar',
  'v2SemCalibracao',
  'v2Esclarecer',
  'v2Painel',
  'v2CartoesPorUnidade',
  'v2GerarCurriculo',
  'v2Revisar',
  'v2DecidirAchado',
  'v2Corrigir',
  'v2Plano',
  'v2PlanoCriar',
  'v2PlanoGerarMapa',
  'v2PlanoEditarMapa',
  'v2PlanoAprovarMapa',
  'v2PlanoExpandir',
  'v2PlanoCancelar',
  'v2PlanoCompor',
  'v2PlanoPublicar',
  'v2PlanoArquivar',
  'v2PlanoDecidirProposta',
  'v2Editar',
  'v2Aprovar',
  'v2Descartar',
  'v2Diff',
  'v2GerarDiagnostico',
  'v2GerarAula',
  'v2Abrir',
  'v2Versoes',
  'v2ExportarAula',
  'v2ImportarAula',
  'v2Selecionar',
  'v2Material',
  'v2GerarPratica',
  'v2GerarWorkshop',
  'v2VersoesPratica',
  'v2Responder',
  'v2Pista',
  'v2Revelar',
  'v2Indisponivel',
  'v2Associar',
  'v2Avaliar',
  'v2AprovarCartoes',
  'v2RecusarCartoes',
  'v2RevisarTecnicamente',
  'v2RevisaoTecnica',
  'v2ConversaTutor',
  'v2PerguntarTutor',
  'v2Concluir',
  'v2Cancelar',
  'v2Run'
]

export interface EstudosWindowApi extends EstudosApi {
  onUpdated(cb: (p: { kind: string; topicId: number | null }) => void): () => void
  onSync(cb: (p: { phase: 'running' | 'done'; result?: SyncResult }) => void): () => void
  onIa(cb: (p: IaEvent) => void): () => void
  /** Execuções do Learning Engine v2 (ids próprios). */
  onV2Ia(cb: (p: { runId: number; status: RunV2View['status']; operation: RunV2View['operation']; topicId: number; error?: string }) => void): () => void
}

export interface IaEvent {
  runId: number
  status: RunRow['status']
  operation: RunRow['operation']
  topicId: number | null
  nodeId: number | null
  section: string | null
  error?: string
}
