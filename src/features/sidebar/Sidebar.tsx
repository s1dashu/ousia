import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react"
import { createPortal } from "react-dom"
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragMoveEvent,
  type DragStartEvent,
} from "@dnd-kit/core"
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable"
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  useVelocity,
  type MotionValue,
} from "framer-motion"
import {
  ExtensionsGrid,
  Plus,
  Search,
  Settings,
} from "@/components/icons/nucleo-icons"

import ousiaLogo from "../../../docs/media/ousia-logo.png"

import type { ProjectRecord, SessionRecord } from "@/app/app-state"
import { getMessages } from "@/app/i18n"
import { Button } from "@/components/ui/button"
import type { OusiaLanguage, OusiaUpdateStatus } from "@/electron/chat-types"
import {
  escapeAttributeSelectorValue,
  getSortableData,
  sidebarCollisionDetection,
} from "@/features/sidebar/sidebar-dnd"
import {
  createSidebarDropAnimation,
  SIDEBAR_DRAG_LAND_EASE,
} from "@/features/sidebar/sidebar-drag-motion"
import {
  DragPreview,
  SidebarSection,
  SortableProjectSection,
  SortableSessionRow,
  type SidebarDragPreview,
} from "@/features/sidebar/SidebarItems"
import {
  handleTextButtonMouseDown,
  sidebarDragOverlayZIndex,
  sidebarEmptySectionRowXClass,
  sidebarFooterPaddingXClass,
  sidebarIconStrokeWidth,
  sidebarListGapClass,
  sidebarNavigationPaddingXClass,
  sidebarProjectSessionCompactCount,
  sidebarProjectSessionGridClass,
  sidebarProjectSessionPreviewCount,
  sidebarProjectSessionRowXClass,
  sidebarRowHeightClass,
  sidebarRowStateClass,
  sidebarScrollPaddingXClass,
  sidebarScrollRevealPadding,
  sidebarSelectedRowClass,
} from "@/features/sidebar/sidebar-layout"

type SidebarMoveSessionTarget = {
  sessionId: string
  targetProjectId?: string
  targetSessionId?: string
}

export type SidebarUtilityDestination = "new-task" | "search" | "extensions"

const sidebarDragTiltAt = 800
const sidebarDragTiltMax = 2.5

type SidebarProps = {
  activeSidebarUtilityDestination: SidebarUtilityDestination | null
  onCreateProjectSession: (projectId: string) => void
  onDeleteProject: (projectId: string) => void
  onArchiveSession: (sessionId: string) => void
  onExpandedProjectIdsChange: (projectIds: string[]) => void
  onMoveSession: (target: SidebarMoveSessionTarget) => void | Promise<void>
  onOpenProject: () => void
  onOpenSettings: () => void
  onSelectSidebarUtilityDestination: (
    destination: SidebarUtilityDestination
  ) => void
  onShowProjectInFolder: (projectId: string) => void
  onUpdateAction: () => void
  onRenameSession: (sessionId: string, title: string) => void
  onReorderProjects: (sourceProjectId: string, targetProjectId: string) => void
  onReorderSessions: (sourceSessionId: string, targetSessionId: string) => void
  onSelectSession: (sessionId: string) => void
  onScrollTargetHandled: () => void
  expandedProjectIds: string[]
  projects: ProjectRecord[]
  selectedSessionId: string
  scrollTargetSessionId: string
  sessionRunStatusById: Record<string, "idle" | "working">
  unreadCompletedSessionIds: Set<string>
  sessions: SessionRecord[]
  language: OusiaLanguage
  updateStatus: OusiaUpdateStatus
  style: CSSProperties
}

function AnimatedDragPreview({
  lift,
  preview,
  reduceMotion,
  screenX,
  tiltGain,
}: {
  lift: MotionValue<number>
  preview: SidebarDragPreview
  reduceMotion: boolean
  screenX: MotionValue<number>
  tiltGain: MotionValue<number>
}) {
  const velocityX = useVelocity(screenX)
  const tiltTarget = useTransform(
    velocityX,
    [-sidebarDragTiltAt, sidebarDragTiltAt],
    [-sidebarDragTiltMax, sidebarDragTiltMax],
    { clamp: true }
  )
  const tiltSpring = useSpring(tiltTarget, {
    stiffness: 300,
    damping: 30,
    mass: 0.6,
  })
  const tilt = useTransform(() =>
    reduceMotion ? 0 : tiltSpring.get() * tiltGain.get()
  )
  const scale = useTransform(lift, [0, 1], [1, 1.02])
  const y = useTransform(lift, [0, 1], [0, -2])

  return (
    <motion.div
      data-sidebar-drag-preview=""
      className="relative will-change-transform"
      style={{
        rotate: tilt,
        scale,
        transformOrigin: "50% 65%",
        y,
      }}
    >
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[var(--ousia-sidebar-selected-radius)] shadow-[0_14px_30px_-17px_rgba(24,24,27,0.34),0_5px_14px_-8px_rgba(24,24,27,0.2)] dark:shadow-[0_16px_34px_-16px_rgba(0,0,0,0.8),0_5px_15px_-7px_rgba(0,0,0,0.58)]"
        style={{ opacity: lift }}
      />
      <div className="relative">
        <DragPreview preview={preview} />
      </div>
    </motion.div>
  )
}

function SidebarComponent({
  activeSidebarUtilityDestination,
  onCreateProjectSession,
  onDeleteProject,
  onArchiveSession,
  onExpandedProjectIdsChange,
  onMoveSession,
  onOpenProject,
  onOpenSettings,
  onSelectSidebarUtilityDestination,
  onShowProjectInFolder,
  onUpdateAction,
  onRenameSession,
  onReorderProjects,
  onReorderSessions,
  onSelectSession,
  onScrollTargetHandled,
  expandedProjectIds,
  projects,
  selectedSessionId,
  scrollTargetSessionId,
  sessionRunStatusById,
  unreadCompletedSessionIds,
  sessions,
  language,
  updateStatus,
  style,
}: SidebarProps) {
  const t = getMessages(language)
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null)
  const [editingSessionTitle, setEditingSessionTitle] = useState("")
  const [compactProjectSessionIds, setCompactProjectSessionIds] = useState<
    string[]
  >([])
  const [isProjectsCollapsed, setIsProjectsCollapsed] = useState(false)
  const [dragPreview, setDragPreview] = useState<SidebarDragPreview | null>(
    null
  )
  const reduceDragMotion = useReducedMotion() ?? false
  const dragScreenX = useMotionValue(0)
  const dragLift = useMotionValue(0)
  const dragTiltGain = useMotionValue(0)
  const shouldAnimateDrop = useMotionValue(false)
  const editingInputRef = useRef<HTMLInputElement>(null)
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const utilityDestinations = [
    {
      id: "new-task",
      icon: Plus,
      label: t.sidebar.utilityNewTask,
    },
    {
      id: "search",
      icon: Search,
      label: t.sidebar.utilitySearch,
    },
    {
      id: "extensions",
      icon: ExtensionsGrid,
      label: t.sidebar.utilityExtensions,
    },
  ] satisfies Array<{
    id: SidebarUtilityDestination
    icon: typeof Plus
    label: string
  }>
  const visibleUtilityDestinations = utilityDestinations
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 4,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  )
  const dropAnimation = useMemo(
    () => createSidebarDropAnimation(shouldAnimateDrop),
    [shouldAnimateDrop]
  )
  const visibleExpandedProjectIds = useMemo(() => {
    const projectIds = new Set(projects.map((project) => project.id))
    return new Set(
      expandedProjectIds.filter((projectId) => projectIds.has(projectId))
    )
  }, [expandedProjectIds, projects])

  useEffect(() => {
    if (!editingSessionId) {
      return
    }
    editingInputRef.current?.focus()
    editingInputRef.current?.select()
  }, [editingSessionId])

  useEffect(() => {
    if (!scrollTargetSessionId) {
      return
    }

    let animationFrameId = 0
    let nextAnimationFrameId = 0
    animationFrameId = window.requestAnimationFrame(() => {
      nextAnimationFrameId = window.requestAnimationFrame(() => {
        const container = scrollContainerRef.current
        const target = container?.querySelector<HTMLElement>(
          `[data-sidebar-session-id="${escapeAttributeSelectorValue(scrollTargetSessionId)}"]`
        )
        if (container && target) {
          const containerRect = container.getBoundingClientRect()
          const targetRect = target.getBoundingClientRect()
          const revealTop = containerRect.top + sidebarScrollRevealPadding
          const revealBottom = containerRect.bottom - sidebarScrollRevealPadding
          const isTargetVisible =
            targetRect.top >= revealTop && targetRect.bottom <= revealBottom

          if (!isTargetVisible) {
            const scrollDelta =
              targetRect.top < revealTop
                ? targetRect.top - revealTop
                : targetRect.bottom - revealBottom

            container.scrollTo({
              top: container.scrollTop + scrollDelta,
              behavior: "smooth",
            })
          }
        }
        onScrollTargetHandled()
      })
    })

    return () => {
      window.cancelAnimationFrame(animationFrameId)
      window.cancelAnimationFrame(nextAnimationFrameId)
    }
  }, [onScrollTargetHandled, scrollTargetSessionId])

  useEffect(() => {
    if (!dragPreview) {
      return
    }

    function clearDragPreview() {
      setDragPreview(null)
    }

    function handleVisibilityChange() {
      if (document.visibilityState !== "visible") {
        clearDragPreview()
      }
    }

    window.addEventListener("blur", clearDragPreview)
    document.addEventListener("visibilitychange", handleVisibilityChange)
    return () => {
      window.removeEventListener("blur", clearDragPreview)
      document.removeEventListener("visibilitychange", handleVisibilityChange)
    }
  }, [dragPreview])

  function startRenameSession(session: SessionRecord) {
    setEditingSessionId(session.id)
    setEditingSessionTitle(session.title)
  }

  function cancelRenameSession() {
    setEditingSessionId(null)
    setEditingSessionTitle("")
  }

  function commitRenameSession(session: SessionRecord) {
    const nextTitle = editingSessionTitle.trim()
    if (nextTitle && nextTitle !== session.title) {
      onRenameSession(session.id, nextTitle)
    }
    cancelRenameSession()
  }

  function toggleProject(projectId: string) {
    onExpandedProjectIdsChange(
      visibleExpandedProjectIds.has(projectId)
        ? expandedProjectIds.filter((id) => id !== projectId)
        : [...expandedProjectIds, projectId]
    )
  }

  function handleDragStart(event: DragStartEvent) {
    const data = getSortableData(event.active.data.current)
    if (!data) {
      return
    }
    shouldAnimateDrop.jump(false)
    dragScreenX.jump(0)
    dragLift.jump(0)
    dragTiltGain.jump(reduceDragMotion ? 0 : 1)
    if (!reduceDragMotion) {
      animate(dragLift, 1, {
        type: "spring",
        stiffness: 420,
        damping: 32,
        mass: 0.55,
      })
    }
    setDragPreview({
      ...data,
      id: String(event.active.id),
    })
  }

  function handleDragMove(event: DragMoveEvent) {
    if (!reduceDragMotion) {
      dragScreenX.set(event.delta.x)
    }
  }

  function settleDragPreview(animateLanding: boolean) {
    shouldAnimateDrop.jump(animateLanding && !reduceDragMotion)
    if (!shouldAnimateDrop.get()) {
      dragLift.jump(0)
      dragTiltGain.jump(0)
      return
    }
    animate(dragTiltGain, 0, {
      duration: 0.11,
      ease: SIDEBAR_DRAG_LAND_EASE,
    })
    animate(dragLift, 0, {
      duration: 0.15,
      ease: SIDEBAR_DRAG_LAND_EASE,
    })
  }

  function handleDragEnd(event: DragEndEvent) {
    const activeData = getSortableData(event.active.data.current)
    const overData = getSortableData(event.over?.data.current)
    if (!activeData || !overData || !event.over) {
      settleDragPreview(false)
      setDragPreview(null)
      return
    }

    if (activeData.kind === "session") {
      settleDragPreview(
        overData.kind === "session" && activeData.groupId === overData.groupId
      )
      const sourceSessionId = String(event.active.id)
      if (overData.kind === "session") {
        if (
          event.active.id !== event.over.id &&
          activeData.groupId === overData.groupId
        ) {
          onReorderSessions(sourceSessionId, String(event.over.id))
        } else if (
          activeData.groupId !== overData.groupId &&
          overData.groupId
        ) {
          void onMoveSession({
            sessionId: sourceSessionId,
            targetProjectId: overData.groupId,
            targetSessionId: String(event.over.id),
          })
        }
      } else if (overData.kind === "project") {
        void onMoveSession({
          sessionId: sourceSessionId,
          targetProjectId: String(event.over.id),
        })
      }
      setDragPreview(null)
      return
    }

    if (event.active.id === event.over.id) {
      settleDragPreview(activeData.kind === overData.kind)
      setDragPreview(null)
      return
    }

    settleDragPreview(activeData.kind === overData.kind)
    if (activeData.kind === "project" && overData.kind === "project") {
      onReorderProjects(String(event.active.id), String(event.over.id))
    }
    setDragPreview(null)
  }

  function handleDragCancel() {
    settleDragPreview(false)
    setDragPreview(null)
  }

  function renderSessionRow(session: SessionRecord, groupId: string) {
    return (
      <SortableSessionRow
        key={session.id}
        editingInputRef={editingInputRef}
        editingSessionId={editingSessionId}
        editingSessionTitle={editingSessionTitle}
        groupId={groupId}
        onCancelRename={cancelRenameSession}
        onCommitRename={commitRenameSession}
        onArchiveSession={onArchiveSession}
        onRenameTitleChange={setEditingSessionTitle}
        onSelectSession={onSelectSession}
        onStartRename={startRenameSession}
        selectedSessionId={selectedSessionId}
        session={session}
        sessionHasUnreadCompletion={unreadCompletedSessionIds.has(session.id)}
        sessionRunStatus={sessionRunStatusById[session.id] ?? "idle"}
        t={t}
      />
    )
  }

  function renderProjectsSection() {
    return (
      <SidebarSection
        id="projects"
        label={t.sidebar.projects}
        isCollapsed={isProjectsCollapsed}
        actionLabel={t.sidebar.createProject}
        toggleLabel={t.sidebar.toggleSection(t.sidebar.projects)}
        onAction={onOpenProject}
        onToggleCollapsed={() => setIsProjectsCollapsed((current) => !current)}
      >
        <SortableContext
          items={projects.map((project) => project.id)}
          strategy={verticalListSortingStrategy}
        >
          <div className={sidebarListGapClass}>
            {projects.map((project) => {
              const isExpanded = visibleExpandedProjectIds.has(project.id)
              const projectSessions = sessions.filter(
                (session) => session.projectId === project.id
              )
              const canCompactProjectSessions =
                projectSessions.length > sidebarProjectSessionPreviewCount
              const isProjectSessionListCompact =
                compactProjectSessionIds.includes(project.id)
              const visibleProjectSessions =
                canCompactProjectSessions && isProjectSessionListCompact
                  ? projectSessions.slice(0, sidebarProjectSessionCompactCount)
                  : projectSessions
              return (
                <SortableProjectSection
                  key={project.id}
                  hasWorkingSession={projectSessions.some(
                    (session) => sessionRunStatusById[session.id] === "working"
                  )}
                  isExpanded={isExpanded}
                  onCreateProjectSession={onCreateProjectSession}
                  onDeleteProject={onDeleteProject}
                  onShowProjectInFolder={onShowProjectInFolder}
                  onToggleProject={toggleProject}
                  project={project}
                  t={t}
                >
                  {isExpanded ? (
                    <div className="-my-1 overflow-visible py-1">
                      <SortableContext
                        items={visibleProjectSessions.map(
                          (session) => session.id
                        )}
                        strategy={verticalListSortingStrategy}
                      >
                        <div className={`${sidebarListGapClass} pt-px`}>
                          {projectSessions.length ? (
                            visibleProjectSessions.map((session) =>
                              renderSessionRow(session, project.id)
                            )
                          ) : (
                            <div
                              className={`grid ${sidebarRowHeightClass} ${sidebarProjectSessionGridClass} ${sidebarProjectSessionRowXClass} items-center text-sm text-muted-foreground/45`}
                            >
                              <span aria-hidden="true" />
                              <span>{t.sidebar.noSessions}</span>
                            </div>
                          )}
                          {canCompactProjectSessions ? (
                            <button
                              type="button"
                              className={[
                                `font-radix-regular grid ${sidebarRowHeightClass} items-center text-left text-xs text-muted-foreground/65 outline-none hover:text-muted-foreground focus-visible:text-muted-foreground`,
                                sidebarProjectSessionGridClass,
                                sidebarProjectSessionRowXClass,
                              ].join(" ")}
                              onMouseDown={handleTextButtonMouseDown}
                              onClick={() => {
                                setCompactProjectSessionIds((current) =>
                                  isProjectSessionListCompact
                                    ? current.filter((id) => id !== project.id)
                                    : [...current, project.id]
                                )
                              }}
                            >
                              <span aria-hidden="true" />
                              <span>
                                {isProjectSessionListCompact
                                  ? t.sidebar.showMore
                                  : t.sidebar.showLess}
                              </span>
                            </button>
                          ) : null}
                        </div>
                      </SortableContext>
                    </div>
                  ) : null}
                </SortableProjectSection>
              )
            })}
            {!projects.length ? (
              <div
                className={`${sidebarRowHeightClass} text-sm leading-[30px] text-muted-foreground/45 ${sidebarEmptySectionRowXClass}`}
              >
                {t.sidebar.noProjects}
              </div>
            ) : null}
          </div>
        </SortableContext>
      </SidebarSection>
    )
  }

  const dragOverlay = (
    <DragOverlay
      zIndex={sidebarDragOverlayZIndex}
      dropAnimation={dropAnimation}
    >
      {dragPreview ? (
        <AnimatedDragPreview
          lift={dragLift}
          preview={dragPreview}
          reduceMotion={reduceDragMotion}
          screenX={dragScreenX}
          tiltGain={dragTiltGain}
        />
      ) : null}
    </DragOverlay>
  )

  return (
    <aside
      className="ousia-sidebar-shell ousia-sidebar-theme flex min-h-0 shrink-0 flex-col bg-sidebar text-sidebar-foreground"
      style={style}
    >
      <div className="window-drag h-[var(--ousia-titlebar-height)] shrink-0" />

      <header
        aria-label="Ousia"
        className="flex h-8 shrink-0 items-center gap-2 pt-0.5 pr-3 pb-1.5 pl-4"
      >
        <span
          aria-hidden="true"
          className="flex size-4 shrink-0 -translate-x-[3px] items-center justify-center"
        >
          <img src={ousiaLogo} alt="" className="size-4 rounded-[4px]" />
        </span>
        <span className="-ml-[3px] truncate pt-px text-[18px] leading-[18px] font-semibold tracking-[-0.01em]">
          Ousia
        </span>
      </header>

      <nav
        aria-label={t.sidebar.utilityNavigation}
        className={`${sidebarNavigationPaddingXClass} shrink-0 pb-1`}
      >
        <div className="flex flex-col gap-0.5">
          {visibleUtilityDestinations.map((destination) => {
            const Icon = destination.icon
            const isActive = activeSidebarUtilityDestination === destination.id
            return (
              <Button
                key={destination.id}
                type="button"
                variant="ghost"
                className={[
                  `font-radix-regular mr-1 ${sidebarRowHeightClass} justify-start gap-2 rounded-[var(--ousia-sidebar-selected-radius)] border-0 bg-clip-border px-3 text-sm focus-visible:border-0`,
                  "ousia-squircle-corners",
                  isActive ? sidebarSelectedRowClass : sidebarRowStateClass,
                ].join(" ")}
                aria-current={isActive ? "page" : undefined}
                onClick={() =>
                  onSelectSidebarUtilityDestination(destination.id)
                }
              >
                <Icon
                  aria-hidden="true"
                  className="-ml-1"
                  size={18}
                  strokeWidth={sidebarIconStrokeWidth}
                />
                <span className="min-w-0 flex-1 truncate text-left">
                  {destination.label}
                </span>
              </Button>
            )
          })}
        </div>
      </nav>

      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollContainerRef}
          className={`ousia-hover-scrollbar ousia-sidebar-scrollbar h-full min-h-0 overflow-x-hidden overflow-y-auto ${sidebarScrollPaddingXClass} pb-2`}
        >
          <div className="ousia-sidebar-scrollbar-content">
            <DndContext
              sensors={sensors}
              collisionDetection={sidebarCollisionDetection}
              onDragAbort={handleDragCancel}
              onDragStart={handleDragStart}
              onDragMove={handleDragMove}
              onDragEnd={handleDragEnd}
              onDragCancel={handleDragCancel}
            >
              {renderProjectsSection()}
              {createPortal(dragOverlay, document.body)}
            </DndContext>
          </div>
        </div>
      </div>

      <div
        className={`${sidebarFooterPaddingXClass} flex items-center gap-1 py-2`}
      >
        <Button
          type="button"
          variant="ghost"
          className={`font-radix-regular ${sidebarRowHeightClass} min-w-0 flex-1 justify-start gap-2 rounded-lg text-sm ${sidebarRowStateClass}`}
          onClick={onOpenSettings}
        >
          <Settings
            aria-hidden="true"
            size={18}
            strokeWidth={sidebarIconStrokeWidth}
          />
          <span>{t.sidebar.settings}</span>
        </Button>
        {updateStatus.phase === "available" ||
        updateStatus.phase === "checking" ||
        updateStatus.phase === "downloading" ||
        updateStatus.phase === "downloaded" ||
        updateStatus.phase === "error" ? (
          <Button
            type="button"
            size="xs"
            variant={updateStatus.phase === "error" ? "destructive" : "default"}
            className="shrink-0 border-transparent"
            disabled={
              updateStatus.phase === "checking" ||
              updateStatus.phase === "downloading"
            }
            title={
              updateStatus.phase === "error"
                ? `${t.sidebar.updateFailed} ${updateStatus.message}`
                : updateStatus.phase === "downloaded"
                  ? t.sidebar.restartToUpdate
                  : updateStatus.phase === "checking"
                    ? t.sidebar.checkingForUpdate
                    : updateStatus.phase === "downloading"
                      ? t.sidebar.updating
                      : `${t.sidebar.update} ${updateStatus.version}`
            }
            onClick={onUpdateAction}
          >
            {updateStatus.phase === "downloaded"
              ? t.sidebar.restartToUpdate
              : updateStatus.phase === "checking"
                ? t.sidebar.checkingForUpdate
                : updateStatus.phase === "downloading"
                  ? t.sidebar.updating
                  : updateStatus.phase === "error"
                    ? t.sidebar.updateFailed
                    : t.sidebar.update}
          </Button>
        ) : null}
      </div>
    </aside>
  )
}

export const Sidebar = memo(SidebarComponent)
