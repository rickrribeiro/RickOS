import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { AiConversation, AiConversationPatch, AiImageInput, AiPromptResponse, ConvEffort, ConvPermissionMode, RascunhoDoRunner, SlashCommandInfo } from '../../../../shared/aiConversations'
import { DRAFT_KEY } from '../../../../shared/aiConversations'
import {
  CONV_DEFAULT_EFFORT_KEY,
  CONV_DEFAULT_MODEL_KEY,
  CONV_EFFORTS,
  CONV_MODELS,
  DEFAULT_CONTEXT_WINDOW,
  MAX_IMAGES_PER_MESSAGE,
  PERMISSION_MODE_LABELS,
  convDefaultEffort,
  convDefaultModel
} from '../../../../shared/aiConversations'
import type { Agent, Skill } from '../../../../shared/agentes'
import { useProjetos } from '../../_shared/projetos'
import { isUnseen, useConvStore } from '../store/convStore'
import { timeAgo } from '../../../utils/dates'
import { ContextMeter, fmtCost, fmtTokens, TurnView } from '../components/runner/TurnView'
import { TerminalSessionsModal } from '../components/runner/TerminalSessionsModal'
import { ChangesPanel } from '../components/runner/ChangesPanel'
import { UsageLimits } from '../components/runner/UsageLimits'
import { imageFiles, prepareImage } from '../images'
import '../runner.css'
import { t as tr, getLocale } from '../../../i18n'
import { emSegundoPlano } from '../../../utils/segundoPlano'

/**
 * Prompt Runner: conversas com o Claude Code CLI local. Cada conversa é uma sessão do
 * CLI (continuada com --resume), com histórico salvo, tokens/contexto, fila de mensagens
 * e aprovação de permissões / respostas às perguntas do Claude pela interface.
 */

/** Lista JSON em texto (tags, skills padrão do agente); inválida → vazia. */
function parseTags(json: string): string[] {
  try {
    const v = JSON.parse(json)
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

/** Agentes e skills do catálogo (módulo agentes), lidos pelo contrato `window.api.agents` / `window.api.skills`. */
function useCatalogoDeAgentes(): { agents: Agent[]; skills: Skill[]; refreshAgents: () => Promise<void>; refreshSkills: () => Promise<void> } {
  const [agents, setAgents] = useState<Agent[]>([])
  const [skills, setSkills] = useState<Skill[]>([])
  const refreshAgents = useCallback(async () => setAgents(await window.api.agents.getAll()), [])
  const refreshSkills = useCallback(async () => setSkills(await window.api.skills.getAll()), [])
  return { agents, skills, refreshAgents, refreshSkills }
}

const LEGACY_TABS_KEY = 'rickos:promptRunnerTabs'
const COMPOSER_KEY = (id: string | null): string => `rickos:runnerComposer:${id ?? 'new'}`
const PROJECT_FILTER_KEY = 'rickos:runnerProjectFilter'
/** Texto que abre o autocompletar: um único token começando com "/". */
const SLASH_RE = /^\/([\w:.-]*)$/

const MODES: ConvPermissionMode[] = ['default', 'acceptEdits', 'plan', 'bypassPermissions']
const MODE_HINT: Record<ConvPermissionMode, string> = {
  default: tr('ai.perguntaAntesDeRodarComandos'),
  acceptEdits: tr('ai.editaArquivosSozinhoPerguntaAntes'),
  plan: tr('ai.soLeEPlanejaVoce'),
  bypassPermissions: tr('ai.rodaTudoSemPerguntarPerguntas')
}

interface DraftSettings {
  projectId: number | null
  agentId: string | null
  skillIds: string[]
  model: string
  effort: ConvEffort
  permissionMode: ConvPermissionMode
  useWorktree: boolean
  title: string
}

const EMPTY_DRAFT: DraftSettings = { projectId: null, agentId: null, skillIds: [], model: '', effort: '', permissionMode: 'default', useWorktree: false, title: '' }

function readStorage(key: string): string {
  try {
    return localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}
function writeStorage(key: string, v: string): void {
  try {
    if (v) localStorage.setItem(key, v)
    else localStorage.removeItem(key)
  } catch {
    // armazenamento indisponível
  }
}

const isTouch = (): boolean => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches

export function PromptRunnerPage(): React.ReactElement {
  const { skills, agents, refreshSkills, refreshAgents } = useCatalogoDeAgentes()
  const projects = useProjetos()
  const store = useConvStore()
  const { conversations, archived, showArchived, selectedId, turns, results } = store

  const [draft, setDraft] = useState<DraftSettings>(EMPTY_DRAFT)
  /** Padrão salvo em Configurações → IA (modelo/esforço de conversas novas). */
  const [defaults, setDefaults] = useState<{ model: string; effort: ConvEffort }>({ model: convDefaultModel(''), effort: convDefaultEffort('') })
  const [text, setText] = useState('')
  const [search, setSearch] = useState('')
  const [pane, setPane] = useState<'list' | 'chat'>('list')
  const [showTerminal, setShowTerminal] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [skillsOpen, setSkillsOpen] = useState(false)
  const [skillSearch, setSkillSearch] = useState('')
  const [editingTitle, setEditingTitle] = useState<string | null>(null)
  const [toast, setToast] = useState('')
  const [sending, setSending] = useState(false)
  /** Aviso de rascunho vindo de outra tela (ex.: prompt montado na delegação). */
  const [handoffNote, setHandoffNote] = useState('')
  const [images, setImages] = useState<AiImageInput[]>([])
  const [dragOver, setDragOver] = useState(false)
  const [showChanges, setShowChanges] = useState(false)
  const [changeCount, setChangeCount] = useState<number | null>(null)
  // filtro da lista: 'all' | 'none' (sem projeto) | id do projeto
  const [projectFilter, setProjectFilter] = useState<string>(() => readStorage(PROJECT_FILTER_KEY) || 'all')
  // autocompletar de "/" (skills e comandos do Claude Code)
  const [slashList, setSlashList] = useState<{ key: string; items: SlashCommandInfo[] } | null>(null)
  const [slashIdx, setSlashIdx] = useState(0)
  const [slashDismissed, setSlashDismissed] = useState(false)

  const messagesRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const stickBottom = useRef(true)
  /** Altura/posição antes de inserir mensagens antigas no topo, para não pular a rolagem. */
  const prependAnchor = useRef<{ height: number; top: number } | null>(null)
  const listEndRef = useRef<HTMLDivElement>(null)
  const handoffText = useRef<string | null>(null) // prompt recebido por hand-off, até o composer da conversa nova assumir

  const conv: AiConversation | null = useMemo(
    () =>
      conversations.find((c) => c.id === selectedId) ??
      archived.find((c) => c.id === selectedId) ??
      results?.items.find((c) => c.id === selectedId) ??
      null,
    [conversations, archived, results, selectedId]
  )
  const convTurns = selectedId ? turns[selectedId] ?? [] : []
  // configurações efetivas (conversa aberta ou rascunho de uma nova)
  const rawSettings: DraftSettings = conv
    ? {
        projectId: conv.projectId,
        agentId: conv.agentId,
        skillIds: conv.skillIds,
        model: conv.model,
        effort: conv.effort,
        permissionMode: conv.permissionMode,
        useWorktree: conv.useWorktree,
        title: conv.title
      }
    : draft
  // vazio (rascunho, conversas antigas ou importadas do terminal) = padrão das configurações
  const settings: DraftSettings = {
    ...rawSettings,
    model: rawSettings.model || defaults.model,
    effort: rawSettings.effort || defaults.effort
  }

  function flash(m: string): void {
    setToast(m)
    setTimeout(() => setToast(''), 2000)
  }

  // ── carga inicial + escuta ao vivo ──
  useEffect(() => {
    Promise.all([window.api.settings.get(CONV_DEFAULT_MODEL_KEY), window.api.settings.get(CONV_DEFAULT_EFFORT_KEY)])
      .then(([m, e]) => setDefaults({ model: convDefaultModel(m), effort: convDefaultEffort(e) }))
      .catch(() => {})
    emSegundoPlano(refreshSkills())
    emSegundoPlano(refreshAgents())
    store.listen()
    store.setViewing(true)
    emSegundoPlano(store.refresh().then(() => {
      const st = useConvStore.getState()
      if (st.selectedId) emSegundoPlano(st.loadTurns(st.selectedId))
    }))

    // hand-off de outras telas → conversa nova com o prompt preenchido
    let handoff: RascunhoDoRunner | null = null
    try {
      handoff = JSON.parse(readStorage(DRAFT_KEY) || 'null')
      if (!handoff) {
        // abas antigas do runner: aproveita o primeiro prompt não enviado
        const legacy = JSON.parse(readStorage(LEGACY_TABS_KEY) || '[]') as Array<{ userPrompt?: string; projectId?: number | null; agentId?: string | null; skillIds?: string[] }>
        const t = Array.isArray(legacy) ? legacy.find((x) => x.userPrompt?.trim()) : undefined
        if (t) handoff = t
      }
    } catch {
      handoff = null
    }
    writeStorage(DRAFT_KEY, '')
    writeStorage(LEGACY_TABS_KEY, '')
    if (handoff) {
      setDraft({
        ...EMPTY_DRAFT,
        projectId: typeof handoff.projectId === 'number' ? handoff.projectId : null,
        agentId: handoff.agentId ?? null,
        skillIds: Array.isArray(handoff.skillIds) ? handoff.skillIds : [],
        title: typeof handoff.title === 'string' ? handoff.title.slice(0, 120) : '',
        useWorktree: !!handoff.useWorktree && typeof handoff.projectId === 'number'
      })
      setHandoffNote(typeof handoff.note === 'string' ? handoff.note : '')
      handoffText.current = handoff.userPrompt ?? ''
      emSegundoPlano(useConvStore.getState().select(null))
      setText(handoffText.current)
      setPane('chat')
    }
    return () => store.setViewing(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // rascunho do composer por conversa
  useEffect(() => {
    // hand-off pendente: o 1º render ainda pode ter a conversa anterior selecionada (antes do select(null));
    // não deixa o rascunho dela sobrescrever o prompt recebido
    if (handoffText.current != null) {
      if (selectedId !== null) return
      const t = handoffText.current
      handoffText.current = null
      setText(t)
    } else {
      setText((cur) => (selectedId === null && cur ? cur : readStorage(COMPOSER_KEY(selectedId))))
    }
    stickBottom.current = true
    setMenuOpen(false)
    setSkillsOpen(false)
    setImages([])
    setChangeCount(null)
  }, [selectedId])

  // nº de arquivos alterados (badge), atualizado ao abrir e ao fim de cada turno
  const convCwd = conv?.cwd ?? null
  const convRunning = !!conv?.running
  useEffect(() => {
    if (!selectedId || !convCwd || convRunning) return
    let alive = true
    window.api.conv
      .changes(selectedId)
      .then(
        (c) =>
          alive &&
          setChangeCount(
            c.isRepo ? c.files.length : c.repos?.length ? c.repos.reduce((n, r) => n + r.changes.files.length, 0) : null // workspace: soma os repos
          )
      )
      .catch(() => alive && setChangeCount(null))
    return () => {
      alive = false
    }
  }, [selectedId, convCwd, convRunning])
  useEffect(() => {
    writeStorage(COMPOSER_KEY(selectedId), text)
  }, [text, selectedId])

  // rola para o fim enquanto o usuário estiver no fim
  useLayoutEffect(() => {
    const el = messagesRef.current
    if (!el) return
    const anchor = prependAnchor.current
    if (anchor) {
      // mensagens antigas entraram no topo: mantém na tela o que você estava lendo
      prependAnchor.current = null
      el.scrollTop = anchor.top + (el.scrollHeight - anchor.height)
      return
    }
    if (stickBottom.current) el.scrollTop = el.scrollHeight
  }, [convTurns])

  const hasOlderTurns = !!selectedId && !!store.turnsHasMore[selectedId]
  const loadingOlder = !!selectedId && store.loadingOlder === selectedId
  const loadOlder = useCallback(() => {
    const el = messagesRef.current
    const st = useConvStore.getState()
    if (!el || !selectedId || st.loadingOlder || !st.turnsHasMore[selectedId]) return
    prependAnchor.current = { height: el.scrollHeight, top: el.scrollTop }
    st.loadOlderTurns(selectedId).catch(() => {
      prependAnchor.current = null
    })
  }, [selectedId])

  // busca e filtro de projeto vão ao servidor (a lista é paginada); a busca espera você parar de digitar
  useEffect(() => {
    const projectId = projectFilter === 'all' ? null : projectFilter === 'none' ? 'none' : Number(projectFilter)
    const t = setTimeout(() => {
      useConvStore
        .getState()
        .setFilter({ q: search, projectId })
        .catch(() => undefined)
    }, search.trim() ? 300 : 0)
    return () => clearTimeout(t)
  }, [search, projectFilter])

  // rolagem infinita da lista de conversas
  const listCanLoadMore = results ? results.hasMore : showArchived ? store.hasMore.archived : store.hasMore.active
  useEffect(() => {
    const el = listEndRef.current
    if (!el || !listCanLoadMore) return
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) useConvStore.getState().loadMore().catch(() => undefined)
    })
    io.observe(el)
    return () => io.disconnect()
  }, [listCanLoadMore, results, showArchived, conversations.length, archived.length])

  // altura automática do textarea
  useLayoutEffect(() => {
    const ta = textareaRef.current
    if (!ta) return
    ta.style.height = 'auto'
    ta.style.height = Math.min(ta.scrollHeight, 260) + 'px'
  }, [text])

  const projectName = useCallback((id: number | null) => (id == null ? null : projects.find((p) => p.id === id)?.name ?? null), [projects])
  const agentName = (id: string | null): string | null => (id ? agents.find((a) => a.id === id)?.name ?? null : null)

  async function patch(p: AiConversationPatch): Promise<void> {
    if (conv) await store.update(conv.id, p)
    else setDraft((d) => ({ ...d, ...(p as Partial<DraftSettings>) }))
  }

  function applyAgent(agentId: string | null): void {
    const a = agents.find((x) => x.id === agentId)
    emSegundoPlano(patch({ agentId, ...(a ? { skillIds: parseTags(a.defaultSkillIds) } : {}) }))
  }

  function newConversation(): void {
    setHandoffNote('')
    emSegundoPlano(store.select(null))
    setDraft(conv ? { ...EMPTY_DRAFT, projectId: conv.projectId } : EMPTY_DRAFT)
    setText(readStorage(COMPOSER_KEY(null)))
    setPane('chat')
    setTimeout(() => textareaRef.current?.focus(), 0)
  }

  function open(id: string): void {
    emSegundoPlano(store.select(id))
    setPane('chat')
  }

  async function send(raw?: string): Promise<void> {
    const msg = (raw ?? text).trim()
    const imgs = raw === undefined ? images : []
    if ((!msg && !imgs.length) || sending) return
    setSending(true)
    try {
      let id = conv?.id
      if (!id) {
        const c = await store.create({
          ...draft,
          model: draft.model || defaults.model,
          effort: draft.effort || defaults.effort,
          useWorktree: draft.useWorktree && draft.projectId != null
        })
        id = c.id
        await store.select(id)
        writeStorage(COMPOSER_KEY(null), '')
        setHandoffNote('')
      }
      if (raw === undefined) {
        setText('')
        setImages([])
      }
      stickBottom.current = true
      await store.send(id, msg, imgs)
    } catch (e) {
      flash(e instanceof Error ? e.message : String(e))
    } finally {
      setSending(false)
    }
  }

  const respond = useCallback(
    async (requestId: string, r: AiPromptResponse) => {
      if (!selectedId) return
      await store.respond(selectedId, requestId, r)
      if (r.kind === 'chat') setTimeout(() => textareaRef.current?.focus(), 50)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedId]
  )

  function cycleMode(): void {
    const i = MODES.indexOf(settings.permissionMode)
    emSegundoPlano(patch({ permissionMode: MODES[(i + 1) % MODES.length] }))
  }

  function applySlash(c: SlashCommandInfo): void {
    setText(`/${c.name} `)
    setSlashDismissed(true)
    setTimeout(() => textareaRef.current?.focus(), 0)
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>): void {
    if (slashOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const n = slashMatches.length
        setSlashIdx((i) => (e.key === 'ArrowDown' ? (i + 1) % n : (i - 1 + n) % n))
        return
      }
      if ((e.key === 'Enter' && !e.shiftKey) || (e.key === 'Tab' && !e.shiftKey)) {
        e.preventDefault()
        applySlash(slashMatches[Math.min(slashIdx, slashMatches.length - 1)])
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setSlashDismissed(true)
        return
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !isTouch()) {
      e.preventDefault()
      emSegundoPlano(send())
    } else if (e.key === 'Tab' && e.shiftKey) {
      e.preventDefault()
      cycleMode()
    } else if (e.key === 'Escape' && conv?.running) {
      e.preventDefault()
      emSegundoPlano(store.cancel(conv.id))
    }
  }

  async function copyTerminalCommand(): Promise<void> {
    if (!conv) return
    setMenuOpen(false)
    const cmd = await window.api.conv.terminalCommand(conv.id)
    if (!cmd) return flash(tr('ai.aConversaAindaNaoTem'))
    try {
      await navigator.clipboard.writeText(cmd)
      flash(tr('ai.comandoCopiadoColeNoTerminal'))
    } catch {
      window.prompt(tr('ai.copieOComando'), cmd)
    }
  }

  async function resync(): Promise<void> {
    if (!conv) return
    setMenuOpen(false)
    try {
      const r = await window.api.conv.resync(conv.id)
      if (r.updated) {
        await store.loadTurns(conv.id)
        flash(tr('ai.atualizadoComOTerminal'))
      } else flash(tr('ai.nadaNovoNoTerminal'))
    } catch (e) {
      flash(e instanceof Error ? e.message : String(e))
    }
  }

  async function remove(): Promise<void> {
    if (!conv) return
    setMenuOpen(false)
    const msg = conv.running ? tr('ai.runner.deleteRunning') : tr('ai.runner.deleteConfirm')
    if (!window.confirm(msg)) return
    const dropWt =
      conv.useWorktree && !!conv.worktreeBranch && window.confirm(tr('ai.apagarTambemOWorktreeE', { worktreeBranch: conv.worktreeBranch }))
    await store.remove(conv.id, dropWt)
    setPane('list')
  }

  async function fork(): Promise<void> {
    if (!conv) return
    setMenuOpen(false)
    try {
      const f = await window.api.conv.fork(conv.id)
      await store.refresh()
      await store.select(f.id)
      flash(tr('ai.conversaRamificada'))
    } catch (e) {
      flash(e instanceof Error ? e.message : String(e))
    }
  }

  async function dropWorktree(): Promise<void> {
    if (!conv?.worktreeBranch) return
    setMenuOpen(false)
    if (!window.confirm(tr('ai.apagarOWorktreeEA', { worktreeBranch: conv.worktreeBranch }))) return
    try {
      await window.api.conv.removeWorktree(conv.id)
      setShowChanges(false)
      flash(tr('ai.worktreeRemovido'))
    } catch (e) {
      flash(e instanceof Error ? e.message : String(e))
    }
  }

  async function addImages(files: File[]): Promise<void> {
    if (!files.length) return
    const room = MAX_IMAGES_PER_MESSAGE - images.length
    if (room <= 0) return flash(tr('ai.maximoDeImagensPorMensagem', { MAX_IMAGES_PER_MESSAGE }))
    try {
      const prepared = await Promise.all(files.slice(0, room).map(prepareImage))
      setImages((cur) => [...cur, ...prepared].slice(0, MAX_IMAGES_PER_MESSAGE))
    } catch (e) {
      flash(e instanceof Error ? e.message : String(e))
    }
  }

  function pickImages(): void {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/png,image/jpeg,image/gif,image/webp'
    input.multiple = true
    input.onchange = () => addImages(imageFiles(input.files))
    input.click()
  }

  function scrollToPending(): void {
    const el = messagesRef.current?.querySelector('.cv-tool.pending, .cv-card.pending')
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  const list = results ? results.items : showArchived ? archived : conversations
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return list.filter(
      (c) =>
        (projectFilter === 'all' || (projectFilter === 'none' ? c.projectId == null : String(c.projectId) === projectFilter)) &&
        (!q || `${c.title} ${projectName(c.projectId) ?? ''}`.toLowerCase().includes(q))
    )
  }, [list, search, projectName, projectFilter])
  // projetos que aparecem no filtro: os que têm conversa (+ o filtrado, se sumiu)
  const filterProjects = useMemo(() => {
    const ids = new Set([...store.projectIds, ...[...conversations, ...archived].map((c) => c.projectId).filter((x): x is number => x != null)])
    if (/^\d+$/.test(projectFilter)) ids.add(Number(projectFilter))
    return projects.filter((p) => ids.has(p.id)).sort((a, b) => a.name.localeCompare(b.name))
  }, [conversations, archived, store.projectIds, projects, projectFilter])
  const hasNoProject = store.hasNoProject || projectFilter === 'none' || conversations.some((c) => c.projectId == null)

  // ── autocompletar de "/" ──
  const slashKey = `${selectedId ?? 'new'}|${settings.projectId ?? ''}`
  const slashQuery = SLASH_RE.exec(text)?.[1]
  const wantSlash = slashQuery !== undefined && !slashDismissed
  useEffect(() => {
    setSlashDismissed(false)
    setSlashIdx(0)
  }, [slashQuery])
  useEffect(() => {
    if (!wantSlash || slashList?.key === slashKey) return
    let alive = true
    window.api.conv
      .slashCommands(selectedId, settings.projectId)
      .then((items) => alive && setSlashList({ key: slashKey, items }))
      .catch(() => alive && setSlashList({ key: slashKey, items: [] }))
    return () => {
      alive = false
    }
  }, [wantSlash, slashKey, slashList?.key, selectedId, settings.projectId])
  const slashMatches = useMemo(() => {
    if (!wantSlash || !slashList || slashList.key !== slashKey) return []
    const q = (slashQuery ?? '').toLowerCase()
    const starts = slashList.items.filter((c) => c.name.toLowerCase().startsWith(q))
    const contains = slashList.items.filter((c) => !c.name.toLowerCase().startsWith(q) && (c.name.toLowerCase().includes(q) || c.description.toLowerCase().includes(q)))
    return [...starts, ...contains].slice(0, 30)
  }, [wantSlash, slashList, slashKey, slashQuery])
  const slashOpen = slashMatches.length > 0

  const activeAgent = agents.find((a) => a.id === settings.agentId) ?? null
  const agentSkillIds = activeAgent ? parseTags(activeAgent.defaultSkillIds) : []
  const pickerSkills = skills.filter((s) => {
    const q = skillSearch.trim().toLowerCase()
    return !q || s.name.toLowerCase().includes(q) || parseTags(s.tags).some((t) => t.includes(q))
  })
  const sortedPicker = [...pickerSkills].sort((a, b) => Number(agentSkillIds.includes(b.id)) - Number(agentSkillIds.includes(a.id)))
  const contextWindow = conv?.contextWindow || DEFAULT_CONTEXT_WINDOW
  const projectLocked = !!conv?.sessionId

  return (
    <div className="cv-page" data-pane={pane}>
      <div className={`cv-body ${conv && showChanges && conv.cwd ? 'with-changes' : ''}`}>
        {/* ── Lista de conversas ── */}
        <aside className="cv-side">
          <div className="cv-side-head">
            <h2>{tr('ai.promptRunner')}</h2>
            <div className="cv-side-actions">
              <button className="btn btn-primary btn-sm" onClick={newConversation}>
                {tr('ai.nova')}
              </button>
              <button className="btn btn-secondary btn-sm" onClick={() => setShowTerminal(true)} title={tr('ai.continuarUmaSessaoDoClaude')}>
                {tr('ai.terminal')}
              </button>
            </div>
          </div>
          <div className="cv-filters">
            <input type="text" className="cv-search" placeholder={tr('ai.buscarConversas')} value={search} onChange={(e) => setSearch(e.target.value)} />
            <select
              className={`cv-project-filter ${projectFilter !== 'all' ? 'cv-on' : ''}`}
              value={projectFilter}
              onChange={(e) => {
                setProjectFilter(e.target.value)
                writeStorage(PROJECT_FILTER_KEY, e.target.value === 'all' ? '' : e.target.value)
              }}
              title={tr('ai.filtrarPorProjeto')}
            >
              <option value="all">{tr('ai.todosOsProjetos')}</option>
              {hasNoProject && <option value="none">{tr('ai.semProjeto')}</option>}
              {filterProjects.map((p) => (
                <option key={p.id} value={String(p.id)}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="cv-list">
            {filtered.length === 0 && (
              <div className="empty-hint" style={{ fontSize: 12, padding: 16 }}>
                {results
                  ? results.loading
                    ? tr('ai.buscando')
                    : tr('ai.nenhumaConversaEncontrada')
                  : showArchived
                    ? tr('ai.nenhumaConversaArquivada')
                    : store.loaded
                      ? tr('ai.nenhumaConversaAindaComeceUma')
                      : tr('ai.carregando')}
              </div>
            )}
            {filtered.map((c) => {
              const ctxPct = c.contextTokens && (c.contextWindow || DEFAULT_CONTEXT_WINDOW) ? Math.round((c.contextTokens / (c.contextWindow || DEFAULT_CONTEXT_WINDOW)) * 100) : 0
              const fresh = c.id !== selectedId && isUnseen(c)
              return (
                <button
                  key={c.id}
                  className={`cv-item ${c.id === selectedId ? 'active' : ''} ${fresh ? 'unseen' : ''} ${c.pendingPrompts ? 'attn' : ''}`}
                  onClick={() => open(c.id)}
                >
                  <div className="cv-item-title">
                    {c.running && <span className="active-task-dot" style={{ width: 7, height: 7, flexShrink: 0 }} />}
                    {fresh && <span className="cv-unseen-dot" />}
                    <span className="cv-item-name">{c.title || tr('ai.novaConversa')}</span>
                    {!!c.pendingPrompts && <span className="cv-badge-attn" title={tr('ai.esperandoSuaResposta')}>🤚 {c.pendingPrompts}</span>}
                    {fresh && !c.pendingPrompts && <span className="cv-badge-new">{tr('ai.novaResposta')}</span>}
                    {!showArchived && (
                      <span
                        role="button"
                        tabIndex={0}
                        className={`cv-pin ${c.pinned ? 'on' : ''}`}
                        title={c.pinned ? tr('ai.desafixar') : tr('ai.fixarNoTopo')}
                        onClick={(e) => {
                          e.stopPropagation()
                          emSegundoPlano(store.update(c.id, { pinned: !c.pinned }))
                        }}
                        onKeyDown={(e) => {
                          if (e.key !== 'Enter' && e.key !== ' ') return
                          e.preventDefault()
                          e.stopPropagation()
                          emSegundoPlano(store.update(c.id, { pinned: !c.pinned }))
                        }}
                      >
                        📌
                      </span>
                    )}
                  </div>
                  <div className="cv-item-meta">
                    {c.origin === 'terminal' && <span title={tr('ai.veioDoTerminal')}>⌨️</span>}
                    {projectName(c.projectId) && <span>{projectName(c.projectId)}</span>}
                    <span>{timeAgo(c.updatedAt)}</span>
                    {ctxPct > 0 && <span className={ctxPct >= 85 ? 'cv-hot' : ''}>{ctxPct}{tr('ai.ctx')}</span>}
                    {!!c.queued?.length && <span>{tr('ai.naFila', { count: c.queued.length })}</span>}
                    <span
                      role="button"
                      tabIndex={0}
                      className="cv-pin cv-archive"
                      title={c.archived ? tr('ai.desarquivar') : tr('ai.arquivar')}
                      onClick={(e) => {
                        e.stopPropagation()
                        emSegundoPlano(store.update(c.id, { archived: !c.archived }))
                      }}
                      onKeyDown={(e) => {
                        if (e.key !== 'Enter' && e.key !== ' ') return
                        e.preventDefault()
                        e.stopPropagation()
                        emSegundoPlano(store.update(c.id, { archived: !c.archived }))
                      }}
                    >
                      {c.archived ? '📤' : '🗄️'}
                    </span>
                  </div>
                </button>
              )
            })}
            {listCanLoadMore && (
              <div ref={listEndRef} className="cv-list-more">
                <button className="cv-link" onClick={() => store.loadMore().catch(() => undefined)} disabled={store.loadingMore}>
                  {store.loadingMore ? tr('ai.carregando') : tr('ai.carregarMais')}
                </button>
              </div>
            )}
          </div>
          <UsageLimits />
          <button className="cv-side-foot" onClick={() => store.setShowArchived(!showArchived)}>
            {showArchived ? tr('ai.voltarAsConversas') : tr('ai.arquivadas')}
          </button>
        </aside>

        {/* ── Conversa ── */}
        <main className="cv-main">
          <div className="cv-head">
            <button className="btn btn-secondary btn-sm cv-back" onClick={() => setPane('list')}>
              ←
            </button>
            <div className="cv-head-title">
              {conv && editingTitle !== null ? (
                <input
                  autoFocus
                  value={editingTitle}
                  onChange={(e) => setEditingTitle(e.target.value)}
                  onBlur={() => {
                    emSegundoPlano(store.update(conv.id, { title: editingTitle }))
                    setEditingTitle(null)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                    if (e.key === 'Escape') setEditingTitle(null)
                  }}
                />
              ) : (
                <h3 onDoubleClick={() => conv && setEditingTitle(conv.title)} title={conv ? tr('ai.duploCliqueParaRenomear') : undefined}>
                  {conv ? conv.title || tr('ai.novaConversa') : draft.title || tr('ai.novaConversa')}
                </h3>
              )}
            </div>
            {toast && <span className="cv-toast">{toast}</span>}
            {conv?.worktreeBranch && (
              <span className="cv-chip cv-wt-chip" title={tr('ai.worktreeIsolado', { p0: conv.cwd ?? '' })}>
                🌿 {conv.worktreeBranch.replace(/^claude\//, '')}
              </span>
            )}
            {conv?.cwd && changeCount !== null && (
              <button className={`btn btn-secondary btn-sm ${showChanges ? 'cv-on' : ''}`} onClick={() => setShowChanges((v) => !v)} title={tr('ai.arquivosAlteradosDiffCommitE')}>
                📝 {changeCount > 0 ? tr('ai.mudanca', { count: changeCount }) : tr('ai.mudancas')}
              </button>
            )}
            {conv && (
              <div className="cv-head-stats">
                <ContextMeter used={conv.contextTokens} window={contextWindow} onCompact={conv.running ? undefined : () => send('/compact')} />
                <span className="cv-cost" title={tr('ai.entradaSaidaTokens', { p0: conv.totalInputTokens.toLocaleString(getLocale()), p1: conv.totalOutputTokens.toLocaleString(getLocale()) })}>
                  {tr('ai.saida', { p0: fmtCost(conv.totalCostUsd), p1: fmtTokens(conv.totalOutputTokens) })}
                </span>
              </div>
            )}
            {conv && (
              <div className="cv-menu-wrap">
                <button className="btn btn-secondary btn-sm" onClick={() => setMenuOpen((v) => !v)} title={tr('ai.maisAcoes')}>
                  ⋯
                </button>
                {menuOpen && (
                  <div className="cv-menu" onMouseLeave={() => setMenuOpen(false)}>
                    <button onClick={copyTerminalCommand} disabled={!conv.sessionId}>
                      {tr('ai.continuarNoTerminalCopiarComando')}
                    </button>
                    <button onClick={resync} disabled={!conv.sessionId || conv.running}>
                      {tr('ai.atualizarComOTerminal')}
                    </button>
                    <button onClick={fork} disabled={!conv.sessionId || conv.running} title={tr('ai.novaConversaComOMesmo')}>
                      {tr('ai.ramificarConversa')}
                    </button>
                    <button onClick={() => { setEditingTitle(conv.title); setMenuOpen(false) }}>{tr('ai.renomear')}</button>
                    <button onClick={() => { emSegundoPlano(store.update(conv.id, { pinned: !conv.pinned })); setMenuOpen(false) }}>{conv.pinned ? tr('ai.desafixar2') : tr('ai.fixar')}</button>
                    <button onClick={() => { emSegundoPlano(store.update(conv.id, { archived: !conv.archived })); setMenuOpen(false) }}>{conv.archived ? tr('ai.desarquivar2') : tr('ai.arquivar2')}</button>
                    {conv.worktreeBranch && (
                      <button className="danger" onClick={dropWorktree} disabled={conv.running}>
                        {tr('ai.removerWorktreeEBranch')}
                      </button>
                    )}
                    <button className="danger" onClick={remove}>{tr('ai.excluir')}</button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* configurações da conversa */}
          <div className="cv-settings">
            <label title={projectLocked ? tr('ai.aSessaoJaRodaNa') : tr('ai.rodaOClaudeDentroDa')}>
              📁
              <select value={settings.projectId ?? ''} disabled={projectLocked} onChange={(e) => patch({ projectId: e.target.value ? Number(e.target.value) : null })}>
                <option value="">{conv?.cwd && !conv.projectId ? tr('ai.pasta', { p0: conv.cwd.split('/').filter(Boolean).pop() }) : tr('ai.semProjeto')}</option>
                {projects.filter((p) => !p.archived || p.id === settings.projectId).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            {!conv?.cwd && settings.projectId != null && (
              <label title={tr('ai.criaUmGitWorktreeBranch')}>
                <input type="checkbox" checked={settings.useWorktree} onChange={(e) => patch({ useWorktree: e.target.checked })} />
                {tr('ai.worktreeIsolado2')}
              </label>
            )}
            <label title={tr('ai.agentePromptDeSistemaExtra')}>
              🤖
              <select value={settings.agentId ?? ''} onChange={(e) => applyAgent(e.target.value || null)}>
                <option value="">{tr('ai.semAgente')}</option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="cv-skills-wrap">
              <button className={`btn btn-secondary btn-sm ${settings.skillIds.length ? 'cv-on' : ''}`} onClick={() => setSkillsOpen((v) => !v)}>
                {tr('ai.skills')}{settings.skillIds.length ? ` (${settings.skillIds.length})` : ''}
              </button>
              {skillsOpen && (
                <div className="cv-skills-pop">
                  <input type="text" placeholder={tr('ai.buscarSkills')} value={skillSearch} onChange={(e) => setSkillSearch(e.target.value)} autoFocus />
                  <div className="cv-skills-actions">
                    <button className="cv-link" onClick={() => patch({ skillIds: skills.filter((s) => s.isFavorite).map((s) => s.id) })}>{tr('ai.favoritas')}</button>
                    <button className="cv-link" onClick={() => patch({ skillIds: [] })}>{tr('ai.limpar')}</button>
                    <button className="cv-link" style={{ marginLeft: 'auto' }} onClick={() => setSkillsOpen(false)}>{tr('ai.fechar')}</button>
                  </div>
                  <div className="cv-skills-list">
                    {sortedPicker.length === 0 && <div className="empty-hint" style={{ fontSize: 12 }}>{tr('ai.nenhumaSkill')}</div>}
                    {sortedPicker.map((s) => (
                      <label key={s.id} className="skill-check-row">
                        <input
                          type="checkbox"
                          checked={settings.skillIds.includes(s.id)}
                          onChange={() =>
                            patch({ skillIds: settings.skillIds.includes(s.id) ? settings.skillIds.filter((x) => x !== s.id) : [...settings.skillIds, s.id] })
                          }
                        />
                        <span>
                          {s.isFavorite ? '★ ' : ''}
                          {s.name}
                          {agentSkillIds.includes(s.id) ? tr('ai.doAgente') : ''}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <label title={tr('ai.modelo')}>
              🧠
              <select value={settings.model} onChange={(e) => patch({ model: e.target.value })}>
                {CONV_MODELS.map((x) => (
                  <option key={x.v} value={x.v}>
                    {x.label}
                  </option>
                ))}
                {!CONV_MODELS.some((x) => x.v === settings.model) && <option value={settings.model}>{settings.model}</option>}
              </select>
            </label>
            <label title={tr('ai.esforcoDeRaciocinioEffort')}>
              ⚡
              <select value={settings.effort} onChange={(e) => patch({ effort: e.target.value as ConvEffort })}>
                {CONV_EFFORTS.map((x) => (
                  <option key={x.v} value={x.v}>
                    {tr('ai.esforco', { label: x.label })}
                  </option>
                ))}
              </select>
            </label>
            {conv && (conv.agentId || conv.skillIds.length > 0) && (
              <span className="cv-settings-hint">
                {agentName(conv.agentId) ? tr('ai.agente', { p0: agentName(conv.agentId) }) : ''}
                {conv.agentId && conv.skillIds.length ? ' + ' : ''}
                {conv.skillIds.length ? tr('ai.skillS', { count: conv.skillIds.length }) : ''} {tr('ai.noPromptDeSistema')}
              </span>
            )}
          </div>

          {/* mensagens */}
          <div
            className="cv-messages"
            ref={messagesRef}
            onScroll={(e) => {
              const el = e.currentTarget
              stickBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
              if (el.scrollTop < 120 && hasOlderTurns) loadOlder()
            }}
          >
            {convTurns.length === 0 && (
              <div className="cv-empty">
                <div style={{ fontSize: 30 }}>💬</div>
                <p>
                  {conv ? tr('ai.conversaVazia') : tr('ai.novaConversaComOClaude')} {tr('ai.asMensagensSeguintesContinuamA')}
                </p>
                <ul>
                  <li><kbd>Enter</kbd> {tr('ai.envia')} <kbd>Shift</kbd>+<kbd>Enter</kbd> {tr('ai.quebraLinha')}</li>
                  <li><kbd>Shift</kbd>+<kbd>Tab</kbd> {tr('ai.trocaOModoDePermissao')} <kbd>Esc</kbd> {tr('ai.interrompe')}</li>
                  <li>{tr('ai.mensagensEnviadasDuranteUmaExecucao')}</li>
                  <li>{tr('ai.digite')} <code className="md-code">/</code> {tr('ai.paraUsarSuasSkillsE')}</li>
                  <li>{tr('ai.coleArrasteOuAnexeImagens')}</li>
                </ul>
              </div>
            )}
            {hasOlderTurns && (
              <div className="cv-older">
                <button className="btn btn-secondary btn-sm" onClick={loadOlder} disabled={loadingOlder}>
                  {loadingOlder
                    ? tr('ai.carregando')
                    : tr('ai.mensagensAnteriores', { p0: conv?.turnCount && conv.turnCount > convTurns.length ? ` (${conv.turnCount - convTurns.length})` : '' })}
                </button>
              </div>
            )}
            {convTurns.map((t, i) => (
              <TurnView key={t.id} turn={t} onRespond={respond} onRetry={i === convTurns.length - 1 && !conv?.running ? (p) => send(p) : undefined} />
            ))}
          </div>

          {!conv && handoffNote && (
            <div className="cv-handoff">
              <span>{handoffNote}</span>
              <button className="cv-link" onClick={() => setHandoffNote('')} title={tr('ai.fechar')}>
                ✕
              </button>
            </div>
          )}

          {/* fila + atenção */}
          {conv && !!conv.pendingPrompts && (
            <button className="cv-attn" onClick={scrollToPending}>
              {tr('ai.claudeEstaEsperandoSuaResposta')}
            </button>
          )}
          {conv && !!conv.queued?.length && (
            <div className="cv-queue">
              {conv.queued.map((q, i) => (
                <div key={i} className="cv-queue-item">
                  <span>⏳ {q}</span>
                  <button className="cv-link" onClick={() => window.api.conv.removeQueued(conv.id, i)} title={tr('ai.tirarDaFila')}>
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* composer */}
          <div
            className={`cv-composer ${dragOver ? 'drag' : ''}`}
            onDragOver={(e) => {
              if (Array.from(e.dataTransfer.types).includes('Files')) {
                e.preventDefault()
                setDragOver(true)
              }
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              setDragOver(false)
              const files = imageFiles(e.dataTransfer.files)
              if (files.length) {
                e.preventDefault()
                emSegundoPlano(addImages(files))
              }
            }}
          >
            {images.length > 0 && (
              <div className="cv-attach">
                {images.map((im, i) => (
                  <div key={i} className="cv-attach-item">
                    <img src={im.thumb} alt="" />
                    <button onClick={() => setImages((cur) => cur.filter((_, k) => k !== i))} title={tr('ai.remover')}>
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}
            {slashOpen && (
              <div className="cv-slash" role="listbox">
                {slashMatches.map((c, i) => (
                  <button
                    key={c.name}
                    role="option"
                    aria-selected={i === slashIdx}
                    className={`cv-slash-item ${i === slashIdx ? 'on' : ''}`}
                    onMouseEnter={() => setSlashIdx(i)}
                    onMouseDown={(e) => {
                      e.preventDefault()
                      applySlash(c)
                    }}
                  >
                    <span className="cv-slash-name">
                      /{c.name}
                      {c.argumentHint && <span className="cv-slash-hint"> {c.argumentHint}</span>}
                    </span>
                    <span className="cv-slash-desc">{c.description}</span>
                    <span className="cv-slash-src">{c.source}</span>
                  </button>
                ))}
              </div>
            )}
            <textarea
              onPaste={(e) => {
                const files = imageFiles(e.clipboardData?.items)
                if (files.length) {
                  e.preventDefault()
                  emSegundoPlano(addImages(files))
                }
              }}
              ref={textareaRef}
              rows={1}
              value={text}
              placeholder={conv?.running ? tr('ai.mensagemEntraNaFila') : conv ? tr('ai.responder') : tr('ai.oQueVamosFazer')}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKeyDown}
            />
            <div className="cv-composer-bar">
              <select
                className={`cv-mode cv-mode-${settings.permissionMode}`}
                value={settings.permissionMode}
                onChange={(e) => patch({ permissionMode: e.target.value as ConvPermissionMode })}
                title={tr('ai.shiftTabAlterna', { p0: MODE_HINT[settings.permissionMode] })}
              >
                {MODES.map((m) => (
                  <option key={m} value={m}>
                    🛡️ {PERMISSION_MODE_LABELS[m]}
                  </option>
                ))}
              </select>
              <button className="btn btn-secondary btn-sm cv-clip" onClick={pickImages} title={tr('ai.anexarImagensTambemDaPara')}>
                📎
              </button>
              <span className="cv-composer-hint">{MODE_HINT[settings.permissionMode]}</span>
              <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
                {conv?.running && (
                  <button className="btn btn-danger btn-sm" onClick={() => store.cancel(conv.id)} title={tr('ai.interromperEsc')}>
                    {tr('ai.parar')}
                  </button>
                )}
                <button className="btn btn-primary btn-sm" onClick={() => send()} disabled={(!text.trim() && !images.length) || sending}>
                  {conv?.running ? tr('ai.naFila2') : tr('ai.enviar')}
                </button>
              </div>
            </div>
          </div>
        </main>
        {conv && showChanges && conv.cwd && <ChangesPanel conv={conv} onClose={() => setShowChanges(false)} onCount={setChangeCount} />}
      </div>

      {showTerminal && (
        <TerminalSessionsModal
          projectName={projectName}
          onClose={() => setShowTerminal(false)}
          onOpen={async (id) => {
            setShowTerminal(false)
            await store.refresh()
            open(id)
          }}
        />
      )}
    </div>
  )
}
