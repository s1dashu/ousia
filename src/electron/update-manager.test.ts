import { beforeEach, describe, expect, it, vi } from "vitest"

const { autoUpdater, captureError, writeRuntimeLog } = vi.hoisted(() => ({
  autoUpdater: {
    on: vi.fn(),
    removeAllListeners: vi.fn(),
  },
  captureError: vi.fn(),
  writeRuntimeLog: vi.fn(),
}))

vi.mock("electron", () => ({ autoUpdater }))
vi.mock("./runtime-logger.js", () => ({ writeRuntimeLog }))

import { compareVersions, createUpdateManager } from "./update-manager.js"

beforeEach(() => {
  vi.clearAllMocks()
})

describe("compareVersions", () => {
  it("orders semantic release versions", () => {
    expect(compareVersions("0.1.22", "0.1.21")).toBe(1)
    expect(compareVersions("v1.0.0", "1.0.0")).toBe(0)
    expect(compareVersions("1.2.0", "1.10.0")).toBe(-1)
  })
})

describe("createUpdateManager", () => {
  function createManager(
    fetchRelease: typeof fetch,
    options: { connectivityRetryDelayMs?: number } = {}
  ) {
    return createUpdateManager({
      currentVersion: "0.1.23",
      captureError,
      fetchRelease,
      getWindow: () => undefined,
      isPackaged: true,
      serviceBaseUrl: "https://updates.example.test",
      ...options,
    })
  }

  it("publishes an available update from the injected release transport", async () => {
    const fetchRelease = vi.fn<typeof fetch>(async () =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            version: "0.1.24",
            releaseName: "Ousia 0.1.24",
          }),
          { status: 200 }
        )
      )
    )
    const manager = createManager(fetchRelease)

    await expect(manager.check("manual")).resolves.toEqual({
      phase: "available",
      currentVersion: "0.1.23",
      version: "0.1.24",
      releaseName: "Ousia 0.1.24",
    })
    expect(fetchRelease).toHaveBeenCalledWith(
      "https://updates.example.test/api/releases/latest?platform=darwin&arch=arm64",
      expect.objectContaining({
        headers: { "user-agent": "Ousia/0.1.23" },
      })
    )
  })

  it("reports that the current version is up to date", async () => {
    const fetchRelease = vi.fn<typeof fetch>(async () =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            version: "0.1.23",
            releaseName: "Ousia 0.1.23",
          }),
          { status: 200 }
        )
      )
    )
    const manager = createManager(fetchRelease)

    await expect(manager.check("manual")).resolves.toEqual({
      phase: "idle",
      currentVersion: "0.1.23",
    })
  })

  it("makes failed startup checks visible and traceable", async () => {
    const fetchRelease = vi.fn<typeof fetch>(async () => {
      throw new Error("fetch failed")
    })
    const manager = createManager(fetchRelease)

    await expect(manager.check("startup")).resolves.toEqual({
      phase: "error",
      currentVersion: "0.1.23",
      message: "fetch failed",
    })
    expect(writeRuntimeLog).toHaveBeenCalledWith(
      "update.state",
      "error",
      expect.objectContaining({ message: "fetch failed" })
    )
    expect(captureError).toHaveBeenCalledWith(expect.any(Error), {
      errorCode: "update.check_failed",
      operation: "check",
      retryable: true,
      subsystem: "update",
    })
  })

  it("retries a background check after temporary connectivity loss", async () => {
    vi.useFakeTimers()
    const fetchRelease = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new Error("net::ERR_INTERNET_DISCONNECTED"))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            version: "0.1.23",
            releaseName: "Ousia 0.1.23",
          }),
          { status: 200 }
        )
      )
    const manager = createManager(fetchRelease, {
      connectivityRetryDelayMs: 1_000,
    })

    await expect(manager.check("interval")).resolves.toEqual({
      phase: "idle",
      currentVersion: "0.1.23",
    })
    expect(captureError).not.toHaveBeenCalled()
    expect(writeRuntimeLog).toHaveBeenCalledWith(
      "update.check.deferred",
      "warn",
      {
        delayMs: 1_000,
        message: "net::ERR_INTERNET_DISCONNECTED",
        source: "interval",
      }
    )

    await vi.advanceTimersByTimeAsync(1_000)

    expect(fetchRelease).toHaveBeenCalledTimes(2)
    expect(manager.getStatus()).toEqual({
      phase: "idle",
      currentVersion: "0.1.23",
    })
    manager.dispose()
    vi.useRealTimers()
  })

  it("keeps temporary connectivity failures visible for manual checks", async () => {
    const fetchRelease = vi.fn<typeof fetch>(async () => {
      throw new Error("net::ERR_INTERNET_DISCONNECTED")
    })
    const manager = createManager(fetchRelease)

    await expect(manager.check("manual")).resolves.toEqual({
      phase: "error",
      currentVersion: "0.1.23",
      message: "net::ERR_INTERNET_DISCONNECTED",
    })
    expect(captureError).toHaveBeenCalledOnce()
  })

  it("publishes progress and joins repeated retries after a failed check", async () => {
    let resolveRelease: ((response: Response) => void) | undefined
    const fetchRelease = vi.fn<typeof fetch>(
      () =>
        new Promise<Response>((resolve) => {
          resolveRelease = resolve
        })
    )
    const manager = createManager(fetchRelease)

    const failedCheck = manager.check("startup")
    resolveRelease?.(new Response(null, { status: 503 }))
    await failedCheck

    const firstRetry = manager.download()
    const secondRetry = manager.download()

    expect(manager.getStatus()).toEqual({
      phase: "checking",
      currentVersion: "0.1.23",
    })
    expect(firstRetry).toBe(secondRetry)
    expect(fetchRelease).toHaveBeenCalledTimes(2)
    expect(writeRuntimeLog).toHaveBeenCalledWith(
      "update.download.joined",
      "info",
      { phase: "checking" }
    )

    resolveRelease?.(
      new Response(
        JSON.stringify({
          version: "0.1.23",
          releaseName: "Ousia 0.1.23",
        }),
        { status: 200 }
      )
    )
    await expect(firstRetry).resolves.toEqual({
      ok: false,
      error: "No update is currently available.",
    })
  })
})
