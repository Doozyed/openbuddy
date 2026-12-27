import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import path from "node:path"
import { createAppFixture } from "./fixture/app"
import { tmpdir } from "./fixture/fixture"
import { agent, model, session } from "./fixture/local"
import { directory, json } from "./fixture/tui-client"
import { folderFor, moveSession, type SessionFolder } from "../src/session-folders"

const folders: SessionFolder[] = [
  { id: "fld_a", name: "Work", sessions: ["ses_1"] },
  { id: "fld_b", name: "Home", sessions: [] },
]

test("moveSession assigns, moves and clears a session", () => {
  expect(folderFor(moveSession(folders, "ses_2", "fld_a"), "ses_2")?.id).toBe("fld_a")
  const moved = moveSession(folders, "ses_1", "fld_b")
  expect(folderFor(moved, "ses_1")?.id).toBe("fld_b")
  expect(moved[0].sessions).toEqual([])
  const cleared = moveSession(moved, "ses_1", undefined)
  expect(folderFor(cleared, "ses_1")).toBeUndefined()
  expect(moveSession(folders, "ses_2", "fld_missing")).toEqual(folders)
})

test("a session can be saved into a new folder from the sessions dialog", async () => {
  const sessionID = "ses_folder1"
  await using stateDir = await tmpdir()
  const setup = await createAppFixture({
    state: stateDir.path,
    args: { sessionID },
    fetch: async (url) => {
      const location = { directory }
      if (url.pathname === "/api/agent") return json({ location, data: [agent("build")] })
      if (url.pathname === "/api/model") return json({ location, data: [model("Folder Model")] })
      if (url.pathname === `/api/session/${sessionID}`) return json({ data: session(sessionID) })
      if (url.pathname === "/api/session") return json({ location, data: [session(sessionID)] })
      if (url.pathname.endsWith("/message") || url.pathname.endsWith("/inbox")) return json({ data: [], cursor: {} })
    },
  })
  try {
    await setup.ready
    await setup.waitForFrame((frame) => frame.includes("Folder Model"))

    await setup.mockInput.typeText("/sessions")
    await setup.waitForFrame((frame) => frame.includes("Switch session"))
    setup.mockInput.pressEnter()
    await setup.waitForFrame((frame) => frame.includes(sessionID) && frame.includes("Sessions"))

    setup.mockInput.pressKey("m", { meta: true })
    await setup.waitForFrame((frame) => frame.includes("Move to folder"))

    setup.mockInput.pressKey("e", { ctrl: true })
    await setup.waitForFrame((frame) => frame.includes("Folder name"))
    await setup.mockInput.typeText("Work")
    setup.mockInput.pressEnter()

    // Back on the sessions list with the session filed under the new folder category. The store write is async.
    let frame = ""
    for (const deadline = Date.now() + 5000; Date.now() < deadline; await Bun.sleep(50)) {
      await setup.renderOnce()
      frame = setup.captureCharFrame()
      if (frame.includes("Work") && frame.includes(sessionID) && frame.includes("Sessions")) break
    }
    const workIndex = frame.indexOf("Work")
    expect(workIndex).toBeGreaterThan(-1)
    expect(frame.indexOf(sessionID, workIndex)).toBeGreaterThan(workIndex)
    // Persisted under the TUI's own storage, keyed by session id.
    const stored = JSON.parse(readFileSync(path.join(stateDir.path, "test", "tui", "session-folders.json"), "utf8"))
    expect(stored.folders).toHaveLength(1)
    expect(stored.folders[0]).toMatchObject({ name: "Work", sessions: [sessionID] })
  } finally {
    await setup[Symbol.asyncDispose]()
  }
})
