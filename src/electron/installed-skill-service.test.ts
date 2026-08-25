import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { describe, expect, it, vi } from "vitest"

vi.mock("./pi-package-dir.js", () => ({}))

import { createInstalledSkillService } from "./installed-skill-service"

describe("installed skill service", () => {
  it("returns enabled and disabled global and Pi skills with stable identities", async () => {
    const log = vi.fn()
    const resources = [
      {
        path: "/skills/pi",
        enabled: false,
        metadata: {
          source: "auto",
          scope: "user" as const,
          origin: "top-level" as const,
        },
      },
      {
        path: "/skills/global",
        enabled: true,
        metadata: {
          source: "auto",
          scope: "user" as const,
          origin: "top-level" as const,
        },
      },
    ]
    const service = createInstalledSkillService({
      log,
      resolveSkillResources: async () => resources,
      loadSkillResource: (resource) => [
        {
          description: `${resource.path} description`,
          enabled: resource.enabled,
          id: `${resource.path}/SKILL.md`,
          name: resource.path.endsWith("global") ? "alpha" : "beta",
          source: resource.path.endsWith("global") ? "global" : "pi",
        },
      ],
    })

    await expect(service.listSkills()).resolves.toEqual({
      skills: [
        {
          description: "/skills/global description",
          enabled: true,
          id: "/skills/global/SKILL.md",
          name: "alpha",
          source: "global",
        },
        {
          description: "/skills/pi description",
          enabled: false,
          id: "/skills/pi/SKILL.md",
          name: "beta",
          source: "pi",
        },
      ],
    })
    expect(log).toHaveBeenCalledWith("info", {
      event: "list-completed",
      skillCount: 2,
      sourceCounts: { global: 1, pi: 1 },
    })
  })

  it("keeps valid skills visible when Pi rejects one skill's frontmatter", async () => {
    const directory = await mkdtemp(join(tmpdir(), "ousia-installed-skills-"))
    const brokenPath = join(directory, "broken", "SKILL.md")
    const validPath = join(directory, "valid", "SKILL.md")
    const log = vi.fn()

    try {
      await Promise.all([
        mkdir(join(directory, "broken"), { recursive: true }),
        mkdir(join(directory, "valid"), { recursive: true }),
      ])
      await Promise.all([
        writeFile(
          brokenPath,
          "---\nname: broken\ndescription: UI-first: invalid\n---\n",
          "utf8"
        ),
        writeFile(
          validPath,
          "---\nname: valid\ndescription: A valid skill\n---\n",
          "utf8"
        ),
      ])
      const service = createInstalledSkillService({
        log,
        resolveSkillResources: async () => [
          {
            path: brokenPath,
            enabled: true,
            metadata: {
              source: "auto",
              scope: "user" as const,
              origin: "top-level" as const,
            },
          },
          {
            path: validPath,
            enabled: true,
            metadata: {
              source: "auto",
              scope: "user" as const,
              origin: "top-level" as const,
            },
          },
        ],
      })

      await expect(service.listSkills()).resolves.toEqual({
        skills: [
          {
            description: "A valid skill",
            enabled: true,
            id: validPath,
            name: "valid",
            source: "pi",
          },
        ],
      })
      expect(log).toHaveBeenCalledWith(
        "error",
        expect.objectContaining({
          event: "resource-load-failed",
          resourcePath: brokenPath,
        })
      )
    } finally {
      await rm(directory, { force: true, recursive: true })
    }
  })

  it("logs discovery failures and rejects the request", async () => {
    const log = vi.fn()
    const service = createInstalledSkillService({
      log,
      resolveSkillResources: async () => {
        throw new Error("settings are unreadable")
      },
    })

    await expect(service.listSkills()).rejects.toThrow(
      "settings are unreadable"
    )
    expect(log).toHaveBeenCalledWith("error", {
      error: "settings are unreadable",
      event: "list-failed",
    })
  })
})
