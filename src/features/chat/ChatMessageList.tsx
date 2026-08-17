import { memo, useMemo } from "react"
import {
  Copy,
  FileImage,
  FileText,
  GitBranch,
  LoaderCircle,
  Paperclip,
} from "@/components/icons/nucleo-icons"
import { Streamdown } from "streamdown"
import "streamdown/styles.css"

import type { getMessages } from "@/app/i18n"
import type { OusiaChatAttachmentSummary } from "@/electron/chat-types"
import type { ChatItem } from "@/features/chat/chat-events"
import { formatBytes } from "@/features/chat/chat-format"
import { CHAT_CONTENT_MAX_WIDTH_CLASS } from "@/features/chat/chat-layout"
import { LoadingState } from "@/features/chat/LoadingState"
import { ToolCallGroupView, ToolCallView } from "@/features/chat/ChatToolCall"
import { cn } from "@/lib/utils"
import { useToast } from "@/components/ui/toast"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { writeTextToClipboard } from "@/features/chat/chat-history-clipboard"

type ChatMessageListProps = {
  highlightedItemId: string
  items: ChatItem[]
  isAgentWorking: boolean
  onBranchFromMessage: (itemId: string) => void
  onPreserveScrollAnchor: (element: HTMLElement) => void
  projectPath?: string
  sessionId?: string
  showTurnWaitIndicator: boolean
  t: ReturnType<typeof getMessages>
}

const STREAMDOWN_LINK_SAFETY = { enabled: false } as const
const STREAMDOWN_ANIMATION = {
  animation: "blurIn",
  duration: 420,
  easing: "cubic-bezier(0.22, 0.61, 0.25, 1)",
  sep: "word",
  stagger: 55,
} as const
const ASSISTANT_TIME_FORMATTER = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
})

export const ChatMessageList = memo(function ChatMessageList({
  highlightedItemId,
  items,
  isAgentWorking,
  onBranchFromMessage,
  onPreserveScrollAnchor,
  projectPath,
  sessionId,
  showTurnWaitIndicator,
  t,
}: ChatMessageListProps) {
  const visibleItems = useMemo(
    () => items.filter(shouldRenderChatItem),
    [items]
  )
  const renderItems = useMemo(
    () => groupVisibleItems(visibleItems),
    [visibleItems]
  )
  const footerItemIds = useMemo(
    () => footerItemIdsForVisibleItems(visibleItems, isAgentWorking),
    [isAgentWorking, visibleItems]
  )

  return (
    <div className={CHAT_CONTENT_MAX_WIDTH_CLASS}>
      {renderItems.length ? (
        <>
          {renderItems.map((item, index) => (
            <div
              className={cn(
                "ousia-chat-message-contain",
                chatRenderItemSpacingClass(item, renderItems[index - 1]),
                item.kind === "single" && item.item.id === highlightedItemId
                  ? "rounded-xl outline-2 outline-primary/20"
                  : ""
              )}
              data-chat-message-id={
                item.kind === "single" ? item.item.id : undefined
              }
              data-chat-message-role={chatRenderItemRole(item)}
              key={chatRenderItemId(item)}
            >
              <ChatItemView
                item={item}
                showAssistantFooter={
                  item.kind === "single" && footerItemIds.has(item.item.id)
                }
                onBranchFromMessage={onBranchFromMessage}
                onPreserveScrollAnchor={onPreserveScrollAnchor}
                projectPath={projectPath}
                sessionId={sessionId}
                t={t}
              />
            </div>
          ))}
          {showTurnWaitIndicator ? (
            <div
              className={cn(
                "ousia-chat-message-contain",
                chatWaitIndicatorSpacingClass(renderItems.at(-1))
              )}
            >
              <AgentTurnWaitIndicator t={t} />
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  )
})

function shouldRenderChatItem(item: ChatItem) {
  return item.role !== "thinking" || item.status !== "finished"
}

function chatItemSpacingClass(item: ChatItem, previousItem?: ChatItem) {
  if (!previousItem) {
    return "mt-0"
  }

  if (item.role === "tool") {
    return previousItem.role === "tool"
      ? "mt-[var(--ousia-chat-spacing-tool-consecutive)]"
      : "mt-[var(--ousia-chat-spacing-before-tool)]"
  }

  if (previousItem.role === "tool") {
    return "mt-[var(--ousia-chat-spacing-after-tool)]"
  }

  if (item.role === "user" && previousItem.role === "assistant") {
    return "mt-[var(--ousia-chat-spacing-user-after-assistant)]"
  }

  return "mt-[var(--ousia-chat-spacing-default)]"
}

type ChatRenderItem =
  | { kind: "single"; item: ChatItem }
  | {
      kind: "toolGroup"
      id: string
      items: Extract<ChatItem, { role: "tool" }>[]
    }

function groupVisibleItems(items: ChatItem[]): ChatRenderItem[] {
  const grouped: ChatRenderItem[] = []
  let pendingTools: Extract<ChatItem, { role: "tool" }>[] = []

  const flushTools = () => {
    if (!pendingTools.length) {
      return
    }
    if (pendingTools.length === 1) {
      grouped.push({ kind: "single", item: pendingTools[0] })
    } else {
      grouped.push({
        kind: "toolGroup",
        id: `tool-group-${pendingTools[0].id}-${pendingTools.at(-1)?.id}`,
        items: pendingTools,
      })
    }
    pendingTools = []
  }

  items.forEach((item) => {
    if (item.role === "tool" && shouldGroupToolItem(item)) {
      pendingTools.push(item)
      return
    }
    flushTools()
    grouped.push({ kind: "single", item })
  })
  flushTools()

  return grouped
}

function shouldGroupToolItem(item: ChatItem) {
  if (item.role !== "tool") {
    return false
  }
  return false
}

function chatRenderItemSpacingClass(
  item: ChatRenderItem,
  previousItem?: ChatRenderItem
) {
  return chatItemSpacingClass(
    chatRenderItemPrimaryItem(item),
    previousItem ? chatRenderItemPrimaryItem(previousItem) : undefined
  )
}

function chatWaitIndicatorSpacingClass(previousItem?: ChatRenderItem) {
  if (!previousItem) {
    return "mt-0"
  }

  const previousPrimaryItem = chatRenderItemPrimaryItem(previousItem)
  return previousPrimaryItem.role === "tool" ? "mt-5" : "mt-6"
}

function chatRenderItemPrimaryItem(item: ChatRenderItem) {
  return item.kind === "single" ? item.item : item.items[0]
}

function chatRenderItemRole(item: ChatRenderItem) {
  return item.kind === "single" ? item.item.role : "tool"
}

function chatRenderItemId(item: ChatRenderItem) {
  return item.kind === "single" ? item.item.id : item.id
}

function footerItemIdsForVisibleItems(
  items: ChatItem[],
  isAgentWorking: boolean
) {
  const footerItemIds = new Set<string>()
  let latestFinishedAssistantId: string | undefined

  items.forEach((item) => {
    if (
      item.role === "user" ||
      item.role === "system" ||
      item.role === "error"
    ) {
      if (latestFinishedAssistantId) {
        footerItemIds.add(latestFinishedAssistantId)
        latestFinishedAssistantId = undefined
      }
      return
    }

    if (item.role === "assistant") {
      if (item.status === "finished") {
        latestFinishedAssistantId = item.id
      }
      return
    }

    if (item.role === "tool") {
      latestFinishedAssistantId = undefined
      return
    }
  })

  const isCurrentRunCandidate =
    isAgentWorking && latestFinishedAssistantId === items.at(-1)?.id

  if (latestFinishedAssistantId && !isCurrentRunCandidate) {
    footerItemIds.add(latestFinishedAssistantId)
  }

  return footerItemIds
}

type ChatItemViewProps = {
  item: ChatRenderItem
  showAssistantFooter: boolean
  onBranchFromMessage: (itemId: string) => void
  onPreserveScrollAnchor: (element: HTMLElement) => void
  projectPath?: string
  sessionId?: string
  t: ReturnType<typeof getMessages>
}

const ChatItemView = memo(function ChatItemView({
  item,
  showAssistantFooter,
  onBranchFromMessage,
  onPreserveScrollAnchor,
  projectPath,
  sessionId,
  t,
}: ChatItemViewProps) {
  if (item.kind === "toolGroup") {
    return (
      <ToolCallGroupView
        items={item.items}
        onPreserveScrollAnchor={onPreserveScrollAnchor}
        projectPath={projectPath}
        sessionId={sessionId}
        t={t}
      />
    )
  }

  const chatItem = item.item
  if (chatItem.role === "thinking") {
    if (chatItem.status === "finished") {
      return null
    }

    return (
      <div className="border-l border-border/70 py-1 pr-2 pl-3 text-xs leading-5 text-muted-foreground/70 italic">
        {chatItem.text || t.chat.thinking}
      </div>
    )
  }

  if (chatItem.role === "tool") {
    return (
      <ToolCallView
        item={chatItem}
        onPreserveScrollAnchor={onPreserveScrollAnchor}
        projectPath={projectPath}
        sessionId={sessionId}
        t={t}
      />
    )
  }

  if (chatItem.role === "system" || chatItem.role === "error") {
    const isStreamingSystemMessage =
      chatItem.role === "system" && chatItem.status === "streaming"
    return (
      <div
        className={[
          "flex items-center gap-1.5 text-xs leading-5",
          chatItem.role === "error"
            ? "text-destructive"
            : "text-muted-foreground",
        ].join(" ")}
      >
        <span>{chatItem.text}</span>
        {isStreamingSystemMessage ? (
          <LoaderCircle
            size={13}
            className="animate-spin text-muted-foreground/70"
          />
        ) : null}
      </div>
    )
  }

  return (
    <article
      className={[
        "group/message ousia-chat-message-text text-sm leading-5 select-text",
        chatItem.role === "user"
          ? "ousia-chat-user-message ousia-squircle-corners ml-auto w-fit rounded-[18px] px-3 py-2"
          : "text-foreground",
      ].join(" ")}
    >
      {chatItem.role === "assistant" ? (
        <Streamdown
          mode={chatItem.status === "streaming" ? "streaming" : "static"}
          animated={STREAMDOWN_ANIMATION}
          isAnimating={chatItem.status === "streaming"}
          caret={chatItem.status === "streaming" ? "block" : undefined}
          controls={false}
          linkSafety={STREAMDOWN_LINK_SAFETY}
          className={cn(
            "ousia-chat-markdown space-y-0 text-sm leading-5 break-words",
            chatItem.status === "streaming" &&
              "ousia-chat-markdown-streaming"
          )}
        >
          {chatItem.text}
        </Streamdown>
      ) : (
        <>
          {chatItem.attachments?.length ? (
            <MessageAttachmentList attachments={chatItem.attachments} />
          ) : null}
          {chatItem.text ? (
            <p className="m-0 break-words whitespace-pre-wrap">
              {chatItem.text}
            </p>
          ) : null}
          {chatItem.status === "failed" ? (
            <span className="mt-1 flex items-center gap-1 text-[11px] leading-4 text-destructive">
              {t.chat.sendFailed}
            </span>
          ) : null}
        </>
      )}
      {showAssistantFooter ? (
        <AssistantMessageFooter
          item={chatItem}
          onBranchFromMessage={onBranchFromMessage}
          t={t}
        />
      ) : null}
    </article>
  )
}, areChatItemViewPropsEqual)

function areChatItemViewPropsEqual(
  previous: ChatItemViewProps,
  next: ChatItemViewProps
) {
  if (
    previous.item.kind !== next.item.kind ||
    previous.showAssistantFooter !== next.showAssistantFooter ||
    previous.onPreserveScrollAnchor !== next.onPreserveScrollAnchor ||
    previous.projectPath !== next.projectPath ||
    previous.sessionId !== next.sessionId ||
    previous.t !== next.t
  ) {
    return false
  }

  const rendersAssistantFooter =
    next.showAssistantFooter &&
    next.item.kind === "single" &&
    next.item.item.role === "assistant"
  if (
    rendersAssistantFooter &&
    previous.onBranchFromMessage !== next.onBranchFromMessage
  ) {
    return false
  }

  return areChatRenderItemsEqual(previous.item, next.item)
}

function areChatRenderItemsEqual(left: ChatRenderItem, right: ChatRenderItem) {
  if (left.kind !== right.kind) {
    return false
  }
  if (left.kind === "single") {
    return right.kind === "single" && left.item === right.item
  }
  if (right.kind !== "toolGroup" || left.id !== right.id) {
    return false
  }
  return (
    left.items.length === right.items.length &&
    left.items.every((item, index) => item === right.items[index])
  )
}

function AssistantMessageFooter({
  item,
  onBranchFromMessage,
  t,
}: {
  item: ChatItem
  onBranchFromMessage: (itemId: string) => void
  t: ReturnType<typeof getMessages>
}) {
  const toast = useToast()
  if (item.role !== "assistant") {
    return null
  }
  const timeLabel = item.timestamp
    ? ASSISTANT_TIME_FORMATTER.format(new Date(item.timestamp))
    : ""

  return (
    <div className="mt-2 flex h-5 items-center gap-1 text-muted-foreground/70 opacity-0 transition-opacity group-focus-within/message:opacity-100 group-hover/message:opacity-100">
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className="flex size-4.5 items-center justify-center rounded-md hover:bg-muted/60 hover:text-foreground"
              aria-label={t.chat.copyMessage}
              onClick={() => {
                void writeTextToClipboard(item.text).then(
                  () => toast(t.chat.copiedToClipboard),
                  () => toast(t.chat.copyMessageFailed, { variant: "error" })
                )
              }}
            >
              <Copy size={14} strokeWidth={1.5} />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top">{t.chat.copyMessage}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className="flex size-4.5 items-center justify-center rounded-md hover:bg-muted/60 hover:text-foreground"
              aria-label={t.chat.branchFromMessage}
              onClick={() => onBranchFromMessage(item.id)}
            >
              <GitBranch size={14} strokeWidth={1.5} />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top">
            {t.chat.branchFromMessage}
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
      {timeLabel ? (
        <span
          className="ml-1 text-xs leading-none tabular-nums"
          style={{ fontFamily: "var(--font-sans-default)" }}
        >
          {timeLabel}
        </span>
      ) : null}
    </div>
  )
}

function MessageAttachmentList({
  attachments,
}: {
  attachments: OusiaChatAttachmentSummary[]
}) {
  return (
    <div className="mb-2 flex flex-wrap gap-2">
      {attachments.map((attachment) => {
        const IconComponent = attachment.kind === "text" ? FileText : Paperclip
        return (
          <span
            key={attachment.id}
            className="inline-flex h-9 max-w-56 items-center gap-2 rounded-md border-[0.5px] border-foreground/8 bg-muted/15 px-2 text-xs text-muted-foreground dark:border-white/10 dark:bg-white/4"
            title={`${attachment.name} · ${formatBytes(attachment.size)}`}
          >
            {attachment.kind === "image" && attachment.dataBase64 ? (
              <img
                alt=""
                src={`data:${attachment.mediaType};base64,${attachment.dataBase64}`}
                className="size-6 shrink-0 rounded object-cover"
              />
            ) : (
              <span className="flex size-6 shrink-0 items-center justify-center rounded bg-background/70">
                {attachment.kind === "image" ? (
                  <FileImage size={16} strokeWidth={1.5} />
                ) : (
                  <IconComponent size={16} strokeWidth={1.5} />
                )}
              </span>
            )}
            <span className="min-w-0">
              <span className="block truncate leading-4 text-foreground">
                {attachment.name}
              </span>
              <span className="block truncate text-[11px] leading-3 text-muted-foreground">
                {formatBytes(attachment.size)}
              </span>
            </span>
          </span>
        )
      })}
    </div>
  )
}

function AgentTurnWaitIndicator({ t }: { t: ReturnType<typeof getMessages> }) {
  return (
    <div
      className="ousia-chat-message-text flex min-h-5 items-center"
      aria-label={t.chat.waitingForNextStep}
      role="status"
    >
      <LoadingState label={t.chat.working} />
    </div>
  )
}
