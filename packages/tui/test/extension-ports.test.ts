import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import path from "node:path"
import { tmpdir } from "./fixture/fixture"
import { parseContainers } from "../src/component/dialog-docker"
import { cpuShare, isAgentHost, parseProcessList } from "../src/component/dialog-resource-monitor"
import { addPluginToConfig } from "../src/component/dialog-extensions"
import { ensureExtensionPlugins } from "../src/util/openchamber-extensions"
import { openTodoCount, orderTodoRows, todoMark } from "../src/component/dialog-session-todos"

test("docker output parses one container per JSON line, sorted by name", () => {
  const out = [
    JSON.stringify({ ID: "b1", Names: "/web", Image: "nginx", State: "running", Status: "Up 5m", Ports: "80->80/tcp" }),
    "",
    JSON.stringify({ ID: "a2", Names: "db", Image: "postgres", State: "exited", Status: "Exited 1", Ports: "" }),
    "not json",
  ].join("\n")
  expect(parseContainers(out)).toEqual([
    { id: "a2", name: "db", image: "postgres", state: "exited", status: "Exited 1", ports: "" },
    { id: "b1", name: "web", image: "nginx", state: "running", status: "Up 5m", ports: "80->80/tcp" },
  ])
  expect(parseContainers("")).toEqual([])
})

test("resource monitor helpers compute CPU share and parse processes", () => {
  expect(cpuShare(undefined, { idle: 10, total: 20 })).toBe(0)
  // 25% busy: idle grew by 75 of 100 ticks.
  expect(cpuShare({ idle: 100, total: 200 }, { idle: 175, total: 300 })).toBeCloseTo(0.25)
  expect(cpuShare({ idle: 1, total: 5 }, { idle: 1, total: 5 })).toBe(0)

  expect(parseProcessList(JSON.stringify({ ProcessId: 42, ParentProcessId: 1, Name: "opencode.exe", WorkingSetSize: 1024 }))).toEqual([
    { pid: 42, ppid: 1, name: "opencode.exe", memory: 1024 },
  ])
  expect(parseProcessList("")).toEqual([])
  expect(isAgentHost("opencode.exe")).toBe(true)
  expect(isAgentHost("OpenBuddy.exe")).toBe(true)
  expect(isAgentHost("node.exe")).toBe(false)
})

test("session todo helpers count open work and order sessions", () => {
  const session = (id: string, updated: number) =>
    ({ id, title: id, location: { directory: "/tmp" }, projectID: "p", time: { created: 0, updated } }) as any
  const todo = (content: string, status: any) => ({ content, status })
  const rows = [
    { session: session("old-busy", 1), todos: [todo("a", "pending"), todo("b", "in_progress"), todo("c", "completed")] },
    { session: session("new-done", 5), todos: [todo("d", "completed")] },
    { session: session("empty", 9), todos: [] },
  ]
  const ordered = orderTodoRows(rows)
  expect(ordered.map((row) => row.session.id)).toEqual(["old-busy", "new-done"])
  expect(openTodoCount(ordered)).toBe(2)
  expect(todoMark("completed")).toBe("[x]")
  expect(todoMark("in_progress")).toBe("[>]")
  expect(todoMark("pending")).toBe("[ ]")
})

test("ensureExtensionPlugins wires every bundled extension plugin into opencode.json once", async () => {
  await using tmp = await tmpdir()
  const ext = path.join(tmp.path, ".config", "openchamber", "extensions", "billion-context")
  const pluginDir = path.join(ext, "opencode-plugin")
  await Bun.write(
    path.join(ext, "package.json"),
    JSON.stringify({
      name: "billion-context",
      openchamber: { contributes: { panel: { id: "billion-context", name: "Billion Context" }, opencodePlugin: "opencode-plugin" } },
    }),
  )
  await Bun.write(
    path.join(tmp.path, ".config", "openchamber", "extensions.json"),
    JSON.stringify({ paths: [ext] }),
  )
  const configFile = path.join(tmp.path, ".config", "opencode", "opencode.json")
  await Bun.write(configFile, JSON.stringify({ plugins: ["ponytail"] }))

  expect(ensureExtensionPlugins(tmp.path)).toEqual([pluginDir])
  expect(JSON.parse(readFileSync(configFile, "utf8")).plugins).toEqual(["ponytail", pluginDir.replaceAll("\\", "/")])
  // Second launch: already wired, nothing added or duplicated.
  expect(ensureExtensionPlugins(tmp.path)).toEqual([])
  expect(JSON.parse(readFileSync(configFile, "utf8")).plugins).toHaveLength(2)
  expect(ensureExtensionPlugins(path.join(tmp.path, "no-openchamber-here"))).toEqual([])
})

test("addPluginToConfig adds a bundled plugin path once", async () => {
  await using tmp = await tmpdir()
  const configDir = path.join(tmp.path, ".config", "opencode")
  const file = path.join(configDir, "opencode.json")
  await Bun.write(file, JSON.stringify({ plugins: ["existing"], theme: "x" }))
  const pluginDir = path.join(tmp.path, "ext", "opencode-plugin")
  expect(addPluginToConfig(tmp.path, pluginDir)).toEqual({ ok: true })
  expect(addPluginToConfig(tmp.path, pluginDir)).toEqual({ ok: true })
  const saved = JSON.parse(readFileSync(file, "utf8"))
  expect(saved.plugins).toEqual(["existing", pluginDir.replaceAll("\\", "/")])
  expect(saved.theme).toBe("x")
  expect(addPluginToConfig(path.join(tmp.path, "missing-home"), pluginDir)).toEqual({
    ok: false,
    error: "opencode.json is missing or not plain JSON",
  })
})
