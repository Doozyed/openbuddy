import { expect, test } from "bun:test"
import { InputRenderable } from "@opentui/core"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { createAppFixture } from "./fixture/app"
import { tmpdir } from "./fixture/fixture"
import { agent, model, session } from "./fixture/local"
import { directory, json } from "./fixture/tui-client"
import { expandPickerPath, listImageEntries } from "../src/component/dialog-image-picker"
import { loadInstalledExtensions } from "../src/component/dialog-extensions"

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

test("expandPickerPath expands ~ and strips quotes around a copied path", () => {
  expect(expandPickerPath("~/Pictures/a.png", "C:\\work", "C:\\Users\\me")).toBe(path.resolve("C:\\Users\\me", "Pictures", "a.png"))
  expect(expandPickerPath('"shot.png"', "/tmp/dir", "/home/me")).toBe(path.resolve("/tmp/dir", "shot.png"))
  expect(expandPickerPath("sub/shot.png", "/tmp/dir", "/home/me")).toBe(path.resolve("/tmp/dir", "sub", "shot.png"))
})

test("listImageEntries shows folders first, then images only, sorted by name", async () => {
  await using tmp = await tmpdir()
  await Bun.write(path.join(tmp.path, "b.png"), PNG)
  await Bun.write(path.join(tmp.path, "a.jpg"), PNG)
  await Bun.write(path.join(tmp.path, "notes.txt"), "no")
  await Bun.write(path.join(tmp.path, "folder", "inner.png"), PNG)
  const entries = listImageEntries(tmp.path)
  expect(entries.map((entry) => `${entry.kind}:${entry.name}`)).toEqual(["folder:folder", "image:a.jpg", "image:b.png"])
  expect(listImageEntries(path.join(tmp.path, "missing"))).toEqual([])
})

test("/attach picks an image by path and sends it with the prompt", async () => {
  await using tmp = await tmpdir()
  const file = path.join(tmp.path, "shot.png")
  await Bun.write(file, PNG)

  const sessionID = `ses_attach_${crypto.randomUUID()}`
  const prompted = Promise.withResolvers<any>()
  const setup = await createAppFixture({
    args: { sessionID },
    fetch: async (url, request) => {
      const location = { directory }
      if (url.pathname === "/api/agent") return json({ location, data: [agent("build")] })
      if (url.pathname === "/api/model") return json({ location, data: [model("Attach Model")] })
      if (url.pathname === `/api/session/${sessionID}`) return json({ data: session(sessionID) })
      if (url.pathname.endsWith("/message") || url.pathname.endsWith("/inbox")) return json({ data: [], cursor: {} })
      if (url.pathname.endsWith("/prompt")) {
        prompted.resolve(await request.json())
        return json({ data: {} })
      }
    },
  })
  try {
    await setup.ready
    await setup.waitForFrame((frame) => frame.includes("Attach Model"))

    await setup.mockInput.typeText("/attach")
    await setup.waitForFrame((frame) => frame.includes("Attach pictures or a folder"))
    setup.mockInput.pressEnter()
    await setup.waitForFrame(
      (frame) => frame.includes("Attach pictures or a folder?") && setup.renderer.currentFocusedRenderable instanceof InputRenderable,
    )
    // Second row: Folder. (First row is Pictures.)
    setup.mockInput.pressArrow("down")
    await setup.renderOnce()
    setup.mockInput.pressEnter()

    await setup.waitForFrame(
      (frame) => frame.includes("Attach to chat") && setup.renderer.currentFocusedRenderable instanceof InputRenderable,
    )
    await setup.mockInput.typeText(file)
    await setup.renderOnce()
    // Long paths truncate in the row; the start of the resolved path is enough to know the match landed.
    await setup.waitForFrame((frame) => frame.includes("Attach image: " + file.slice(0, 10)))
    setup.mockInput.pressEnter()

    await setup.waitFor(() => (setup.renderer.currentFocusedEditor?.plainText ?? "").includes("[Image 1]"))
    setup.mockInput.pressEnter()

    const body = await prompted.promise
    expect(body.files).toHaveLength(1)
    expect(body.files[0].name).toBe("shot.png")
    expect(body.files[0].uri.startsWith("data:image/png;base64,")).toBe(true)
    expect(body.text).toContain("[Image 1]")
  } finally {
    await setup[Symbol.asyncDispose]()
  }
})

test("/attach asks pictures or folder; Pictures attaches several images in a row", async () => {
  await using tmp = await tmpdir()
  const one = path.join(tmp.path, "one.png")
  const two = path.join(tmp.path, "two.png")
  await Bun.write(one, PNG)
  await Bun.write(two, PNG)

  const sessionID = `ses_attach_many_${crypto.randomUUID()}`
  const prompted = Promise.withResolvers<any>()
  const setup = await createAppFixture({
    args: { sessionID },
    // A direct key for prompt.attach so the second round does not depend on a slash at the start of the prompt.
    config: { animations: false, keybinds: { "prompt.attach": "f9" } },
    fetch: async (url, request) => {
      const location = { directory }
      if (url.pathname === "/api/agent") return json({ location, data: [agent("build")] })
      if (url.pathname === "/api/model") return json({ location, data: [model("Pics Model")] })
      if (url.pathname === `/api/session/${sessionID}`) return json({ data: session(sessionID) })
      if (url.pathname.endsWith("/message") || url.pathname.endsWith("/inbox")) return json({ data: [], cursor: {} })
      if (url.pathname.endsWith("/prompt")) {
        prompted.resolve(await request.json())
        return json({ data: {} })
      }
    },
  })
  try {
    await setup.ready
    await setup.waitForFrame((frame) => frame.includes("Pics Model"))
    async function attachImage(file: string, via: "slash" | "key") {
      if (via === "slash") {
        await setup.mockInput.typeText("/attach")
        await setup.waitForFrame((frame) => frame.includes("Attach pictures or a folder"))
        setup.mockInput.pressEnter()
      } else {
        // Slash commands only start an empty prompt, so the second round presses the bound key (f9).
        // The dialog's focus restore runs on a timer after closing; let it settle before the key.
        await Bun.sleep(200)
        setup.mockInput.pressKey("F9")
      }
      await setup.waitForFrame(
        (frame) => frame.includes("Attach pictures or a folder?") && setup.renderer.currentFocusedRenderable instanceof InputRenderable,
      )
      // First row: Pictures.
      setup.mockInput.pressEnter()
      await setup.waitForFrame(
        (frame) => frame.includes("Attach to chat") && setup.renderer.currentFocusedRenderable instanceof InputRenderable,
      )
      await setup.mockInput.typeText(file)
      await setup.renderOnce()
      await setup.waitForFrame((frame) => frame.includes("Attach image: " + file.slice(0, 10)))
      setup.mockInput.pressEnter()
    }
    await attachImage(one, "slash")
    await attachImage(two, "key")
    const text = () => setup.renderer.currentFocusedEditor?.plainText ?? ""
    await setup.waitFor(() => text().includes("[Image 1]") && text().includes("[Image 2]"))
    setup.mockInput.pressEnter()

    const body = await prompted.promise
    expect(body.files.map((file: any) => file.name)).toEqual(["one.png", "two.png"])
    expect(body.text).toContain("[Image 1]")
    expect(body.text).toContain("[Image 2]")
  } finally {
    await setup[Symbol.asyncDispose]()
  }
})

test("/extensions opens the OpenChamber extensions dialog", async () => {
  const sessionID = `ses_ext_${crypto.randomUUID()}`
  const setup = await createAppFixture({
    args: { sessionID },
    fetch: async (url) => {
      const location = { directory }
      if (url.pathname === "/api/agent") return json({ location, data: [agent("build")] })
      if (url.pathname === "/api/model") return json({ location, data: [model("Ext Model")] })
      if (url.pathname === `/api/session/${sessionID}`) return json({ data: session(sessionID) })
      if (url.pathname.endsWith("/message") || url.pathname.endsWith("/inbox")) return json({ data: [], cursor: {} })
      if (url.pathname.endsWith("/plugin")) return json({ location, data: [] })
    },
  })
  try {
    await setup.ready
    await setup.waitForFrame((frame) => frame.includes("Ext Model"))
    await setup.mockInput.typeText("/extensions")
    await setup.waitForFrame((frame) => frame.includes("OpenChamber extensions"))
    setup.mockInput.pressEnter()
    await setup.waitForFrame(
      (frame) =>
        frame.includes("Search extensions") ||
        frame.includes("No OpenChamber extensions installed") ||
        setup.renderer.currentFocusedRenderable instanceof InputRenderable,
    )
    await setup.waitForFrame((frame) => frame.includes("OpenChamber extensions"))
  } finally {
    await setup[Symbol.asyncDispose]()
  }
})

test("/attach attaches a folder as a file: directory attachment", async () => {
  await using tmp = await tmpdir()
  const folder = path.join(tmp.path, "project-notes")
  await Bun.write(path.join(folder, "plan.md"), "# plan")
  await Bun.write(path.join(folder, "todo.txt"), "x")

  const sessionID = `ses_attach_dir_${crypto.randomUUID()}`
  const prompted = Promise.withResolvers<any>()
  const setup = await createAppFixture({
    args: { sessionID },
    fetch: async (url, request) => {
      const location = { directory }
      if (url.pathname === "/api/agent") return json({ location, data: [agent("build")] })
      if (url.pathname === "/api/model") return json({ location, data: [model("Folder Model")] })
      if (url.pathname === `/api/session/${sessionID}`) return json({ data: session(sessionID) })
      if (url.pathname.endsWith("/message") || url.pathname.endsWith("/inbox")) return json({ data: [], cursor: {} })
      if (url.pathname.endsWith("/prompt")) {
        prompted.resolve(await request.json())
        return json({ data: {} })
      }
    },
  })
  try {
    await setup.ready
    await setup.waitForFrame((frame) => frame.includes("Folder Model"))

    await setup.mockInput.typeText("/attach")
    await setup.waitForFrame((frame) => frame.includes("Attach pictures or a folder"))
    setup.mockInput.pressEnter()
    await setup.waitForFrame(
      (frame) => frame.includes("Attach pictures or a folder?") && setup.renderer.currentFocusedRenderable instanceof InputRenderable,
    )
    // Second row: Folder. (First row is Pictures.)
    setup.mockInput.pressArrow("down")
    await setup.renderOnce()
    setup.mockInput.pressEnter()
    await setup.waitForFrame(
      (frame) => frame.includes("Attach to chat") && setup.renderer.currentFocusedRenderable instanceof InputRenderable,
    )
    await setup.mockInput.typeText(folder)
    await setup.renderOnce()
    // The row truncates a long path; the start is enough to see the folder match landed.
    await setup.waitForFrame((frame) => frame.includes("Attach folder: " + folder.slice(0, 8)))
    setup.mockInput.pressEnter()

    await setup.waitFor(() => (setup.renderer.currentFocusedEditor?.plainText ?? "").includes("[Folder 1]"))
    setup.mockInput.pressEnter()

    const body = await prompted.promise
    expect(body.files).toHaveLength(1)
    expect(body.files[0].name).toBe("project-notes")
    expect(body.files[0].uri).toBe(pathToFileURL(folder).href)
    expect(body.files[0].path).toBeUndefined()
    expect(body.text).toContain("[Folder 1]")
  } finally {
    await setup[Symbol.asyncDispose]()
  }
})

test("loadInstalledExtensions reads the OpenChamber registry and live guest services", async () => {
  await using tmp = await tmpdir()
  const config = path.join(tmp.path, ".config", "openchamber")
  const ext = path.join(config, "extensions", "demo")
  await Bun.write(
    path.join(ext, "package.json"),
    JSON.stringify({
      name: "openchamber-demo",
      version: "1.2.3",
      description: "Demo extension",
      openchamber: {
        contributes: {
          panel: { id: "demo", name: "Demo" },
          service: { entry: "service/main.js" },
          opencodePlugin: "opencode-plugin",
          commands: [{ name: "demo", description: "Run demo" }],
        },
      },
    }),
  )
  await Bun.write(path.join(config, "extensions.json"), JSON.stringify({ paths: [ext, path.join(config, "extensions", "gone")] }))
  await Bun.write(
    path.join(config, "guest-services", "123-live.json"),
    JSON.stringify({ pid: process.pid, ownerPid: process.pid, guestId: "demo" }),
  )

  const loaded = loadInstalledExtensions(tmp.path)
  expect(loaded).toHaveLength(1)
  expect(loaded[0]).toMatchObject({
    id: "demo",
    name: "Demo",
    version: "1.2.3",
    description: "Demo extension",
    commands: ["demo"],
    service: { running: true },
  })
  expect(loaded[0].pluginDirectory).toBe(path.resolve(ext, "opencode-plugin"))
  expect(loadInstalledExtensions(path.join(tmp.path, "empty-home"))).toEqual([])
})
