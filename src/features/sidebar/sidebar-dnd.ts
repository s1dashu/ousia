import { closestCenter, type CollisionDetection } from "@dnd-kit/core"

export type SidebarSortableData = {
  kind: "project" | "session"
  label: string
  groupId?: string
}

export function getSortableData(value: unknown): SidebarSortableData | null {
  if (!value || typeof value !== "object") {
    return null
  }
  const data = value as Partial<SidebarSortableData>
  if (data.kind !== "project" && data.kind !== "session") {
    return null
  }
  if (typeof data.label !== "string") {
    return null
  }
  return {
    kind: data.kind,
    label: data.label,
    ...(typeof data.groupId === "string" ? { groupId: data.groupId } : {}),
  }
}

export function escapeAttributeSelectorValue(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')
}

/**
 * Project reordering only considers other projects. Sessions may additionally
 * drop onto projects and project session rows. Without this filter, an expanded project's own session
 * rows move along with the dragged project and always win `closestCenter`,
 * making expanded projects impossible to reorder.
 */
export const sidebarCollisionDetection: CollisionDetection = (args) => {
  const activeKind = getSortableData(args.active?.data.current)?.kind
  if (activeKind !== "project") {
    return closestCenter(args)
  }
  const droppableContainers = args.droppableContainers.filter(
    (container) => getSortableData(container.data.current)?.kind === activeKind
  )
  return closestCenter({ ...args, droppableContainers })
}
