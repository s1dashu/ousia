import { describe, expect, it, vi } from "vitest"

import { createDefaultOusiaAppState } from "./chat-types.js"
import {
  optionalChatSearchSessionId,
  requireChatSearchQuery,
  searchChatHistories,
} from "./chat-search.js"

function createProjectChatState() {
  const state = createDefaultOusiaAppState()
  const project = {
    id: "project-1",
    name: "Project",
    path: "/tmp/project",
  }
  state.projects = [project]
  state.sessions[0].projectId = project.id
  return state
}

describe("chat search", () => {
  it("matches titles without reading that conversation history", async () => {
    const state = createProjectChatState()
    state.sessions[0].title = "Release checklist"
    const getHistory = vi.fn(async () => [])

    const result = await searchChatHistories({
      getHistory,
      query: "release",
      state,
    })

    expect(result.items).toMatchObject([
      { match: "title", sessionId: state.sessions[0].id },
    ])
    expect(getHistory).not.toHaveBeenCalled()
  })

  it("matches user and assistant content and returns a compact snippet", async () => {
    const state = createProjectChatState()
    const result = await searchChatHistories({
      getHistory: async () => [
        {
          id: "message-1",
          role: "assistant",
          text: "The deployment uses a blue green release strategy.",
        },
      ],
      query: "BLUE GREEN",
      state,
    })

    expect(result.items).toMatchObject([
      {
        match: "content",
        sessionId: state.sessions[0].id,
        snippet: "The deployment uses a blue green release strategy.",
      },
    ])
  })

  it("returns individual message matches when scoped to one conversation", async () => {
    const state = createProjectChatState()
    const sessionId = state.sessions[0].id
    const result = await searchChatHistories({
      getHistory: async () => [
        { id: "user-1", role: "user", text: "Find the release notes" },
        { id: "assistant-1", role: "assistant", text: "Release notes found" },
      ],
      query: "release",
      sessionId,
      state,
    })

    expect(result.items).toMatchObject([
      { itemId: "assistant-1", role: "assistant", sessionId },
      { itemId: "user-1", role: "user", sessionId },
    ])
  })

  it("rejects malformed and oversized IPC queries", () => {
    expect(() => requireChatSearchQuery({})).toThrow(/contain a query/)
    expect(() => requireChatSearchQuery({ query: "x".repeat(201) })).toThrow(
      /must not exceed/
    )
    expect(() => optionalChatSearchSessionId({ sessionId: 42 })).toThrow(
      /non-empty string/
    )
  })

  it("excludes legacy non-project conversations", async () => {
    const state = createDefaultOusiaAppState()
    state.sessions[0].title = "Legacy conversation"

    const result = await searchChatHistories({
      getHistory: vi.fn(async () => []),
      query: "legacy",
      state,
    })

    expect(result.items).toEqual([])
  })
})
