import { describe, expect, it } from "vitest"

import {
  formatToolName,
  isBuiltInToolName,
  shouldAutoExpandTool,
} from "./chat-tool-format"

describe("chat tool formatting", () => {
  it("normalizes built-in tool names", () => {
    expect(formatToolName("tool-write")).toBe("write")
    expect(formatToolName("tool_read")).toBe("read")
    expect(formatToolName("tool:bash")).toBe("bash")
  })

  it("keeps readable custom tool names", () => {
    expect(formatToolName("webSearch")).toBe("web Search")
    expect(formatToolName("")).toBe("tool")
  })

  it("distinguishes Pi built-in tools from extension tools", () => {
    expect(isBuiltInToolName("bash")).toBe(true)
    expect(isBuiltInToolName("read")).toBe(true)
    expect(isBuiltInToolName("web_search")).toBe(false)
    expect(isBuiltInToolName("fetch_content")).toBe(false)
  })

  it("auto-expands write and edit tools only", () => {
    expect(shouldAutoExpandTool("tool-write")).toBe(true)
    expect(shouldAutoExpandTool("edit")).toBe(true)
    expect(shouldAutoExpandTool("bash")).toBe(false)
  })
})
