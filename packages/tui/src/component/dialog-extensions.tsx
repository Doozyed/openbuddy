import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import type { Plugin } from "@opencode/plugin/tui"
import { createMemo, createResource, createSignal, type JSX } from "solid-js"
import { DialogAlert } from "../ui/dialog-alert"
import { useDialog } from "../ui/dialog"
import { DialogSelect, type DialogSelectOption } from "../ui/dialog-select"
import { DialogDocker } from "./dialog-docker"
import { DialogResourceMonitor } from "./dialog-resource-monitor"
import { DialogSessionTodos } from "./dialog-session-todos"

// OpenChamber extensions that have a terminal-native panel in OpenBuddy, keyed by extension id.
const panels: Record<string, () => JSX.Element> = {
  "session-todos": () => <DialogSessionTodos />,
  "resource-monitor": () => <DialogResourceMonitor />,
  docker: () => <DialogDocker />,
}

// Adds a bundled OpenCode plugin directory to the global opencode.json `plugins` list.
export function addPluginToConfig(home: string, pluginDirectory: string) {
  const file = path.join(home, ".config", "opencode", "opencode.json")
  let config: Record<string, unknown>
  try {
    config = JSON.parse(readFileSync(file, "utf8"))
  } catch {
    return { ok: false as const, error: "opencode.json is missing or not plain JSON" }
  }
  if (!config || typeof config !== "object") return { ok: false as const, error: "opencode.json is not an object" }
  const entry = pluginDirectory.replaceAll("\\", "/")
  const list: unknown[] = Array.isArray(config.plugins) ? config.plugins : []
  if (list.some((item) => typeof item === "string" && item.replaceAll("\\", "/").toLowerCase() === entry.toLowerCase())) {
    return { ok: true as const }
  }
  config.plugins = [...list, entry]
  writeFileSync(file, JSON.stringify(config, null, 2) + "\n")
  return { ok: true as const }
}

export type InstalledExtension = {
  id: string
  name: string
  version?: string
  description?: string
  directory: string
  contributes: string[]
  commands: string[]
  pluginDirectory?: string
  service?: { running: boolean }
}

function readJson(file: string): any {
  try {
    return JSON.parse(readFileSync(file, "utf8"))
  } catch {
    return undefined
  }
}

function isAlive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function runningServices(configDirectory: string) {
  const running = new Map<string, number>()
  let files: string[] = []
  try {
    files = readdirSync(path.join(configDirectory, "guest-services"))
  } catch {
    return running
  }
  for (const file of files) {
    if (!file.endsWith(".json")) continue
    const info = readJson(path.join(configDirectory, "guest-services", file))
    if (typeof info?.guestId === "string" && typeof info?.pid === "number" && isAlive(info.pid)) {
      running.set(info.guestId, info.pid)
    }
  }
  return running
}

// Reads the registry OpenChamber maintains (~/.config/openchamber/extensions.json); a missing one lists nothing.
export function loadInstalledExtensions(home: string): InstalledExtension[] {
  const configDirectory = path.join(home, ".config", "openchamber")
  const paths: unknown = readJson(path.join(configDirectory, "extensions.json"))?.paths
  if (!Array.isArray(paths)) return []
  const services = runningServices(configDirectory)
  const extensions: InstalledExtension[] = []
  for (const directory of paths) {
    if (typeof directory !== "string") continue
    const pkg = readJson(path.join(directory, "package.json"))
    const manifest = pkg?.openchamber
    if (!pkg || !manifest) continue
    const contributes = manifest.contributes ?? {}
    const id: string = contributes.panel?.id ?? manifest.id ?? pkg.name ?? path.basename(directory)
    const commands = Array.isArray(contributes.commands)
      ? contributes.commands
          .map((command: any) => command?.name)
          .filter((name: any): name is string => typeof name === "string")
      : []
    const bundled = contributes.opencodePlugin
    const pluginDirectory =
      typeof bundled === "string"
        ? path.resolve(directory, bundled)
        : bundled && typeof bundled === "object" && typeof bundled.path === "string"
          ? path.resolve(directory, bundled.path)
          : undefined
    extensions.push({
      id,
      name: contributes.panel?.name ?? manifest.name ?? pkg.name ?? id,
      version: typeof pkg.version === "string" ? pkg.version : undefined,
      description: typeof pkg.description === "string" ? pkg.description : undefined,
      directory,
      contributes: Object.keys(contributes),
      commands,
      pluginDirectory,
      service: contributes.service ? { running: services.has(id) } : undefined,
    })
  }
  return extensions.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }))
}

function samePath(a: string, b: string) {
  const left = path.resolve(a)
  const right = path.resolve(b)
  return process.platform === "win32" ? left.toLowerCase() === right.toLowerCase() : left === right
}

function pluginStatus(
  extension: InstalledExtension,
  plugins: readonly { source: { type: string; path?: string }; state: { status: string } }[] | undefined,
) {
  if (!extension.pluginDirectory) return undefined
  const loaded = plugins?.find((plugin) => plugin.source.type === "local" && plugin.source.path && samePath(plugin.source.path, extension.pluginDirectory!))
  if (!loaded) return "not loaded"
  return loaded.state.status === "active" ? "loaded" : loaded.state.status
}

export function DialogExtensions(props: { context: Plugin.Context }) {
  const dialog = useDialog()
  const home = os.homedir()
  const extensions = createMemo(() => loadInstalledExtensions(home))
  const [focused, setFocused] = createSignal<InstalledExtension>()
  const [plugins] = createResource(() =>
    props.context.client.plugin
      .list({ location: props.context.location ?? props.context.data.location.default() })
      .then((result) => result.data)
      .catch(() => undefined),
  )

  const pluginInstalled = (extension: InstalledExtension | undefined) =>
    extension?.pluginDirectory !== undefined && pluginStatus(extension, plugins()) === "loaded"

  function installPlugin(extension: InstalledExtension | undefined) {
    if (!extension?.pluginDirectory) return
    const result = addPluginToConfig(home, extension.pluginDirectory)
    if (!result.ok) {
      props.context.ui.toast.show({ variant: "error", message: `Cannot add plugin: ${result.error}` })
      return
    }
    props.context.ui.toast.show({ variant: "success", message: `${extension.name}: plugin added to opencode.json, restart OpenBuddy to load it` })
  }

  function footer(extension: InstalledExtension) {
    return [
      extension.version,
      extension.service ? (extension.service.running ? "service running" : "service stopped") : undefined,
      extension.commands.length ? `commands: ${extension.commands.map((name) => `/${name}`).join(" ")}` : undefined,
      panels[extension.id] ? "enter opens panel" : undefined,
    ]
      .filter(Boolean)
      .join(" · ")
  }

  function describe(extension: InstalledExtension) {
    const status = pluginStatus(extension, plugins())
    return [
      extension.description,
      "",
      `id        ${extension.id}`,
      extension.version ? `version   ${extension.version}` : undefined,
      `folder    ${props.context.ui.format.path(extension.directory)}`,
      extension.service ? `service   ${extension.service.running ? "running" : "stopped"}` : undefined,
      extension.commands.length ? `commands  ${extension.commands.map((name) => `/${name}`).join(", ")}` : undefined,
      `provides  ${extension.contributes.join(", ")}`,
      extension.pluginDirectory
        ? `plugin    ${status ?? "unknown"}${status === "loaded" ? " in this server" : ""}`
        : undefined,
    ]
      .filter((line): line is string => line !== undefined)
      .join("\n")
  }

  const options = createMemo<DialogSelectOption<InstalledExtension>[]>(() =>
    extensions().map((extension) => ({
      title: extension.name,
      value: extension,
      description: extension.description,
      footer: footer(extension) || undefined,
      onSelect: () => {
        const panel = panels[extension.id]
        if (panel) return dialog.replace(panel)
        dialog.replace(() => (
          <DialogAlert
            title={extension.name}
            message={describe(extension)}
            onConfirm={() => dialog.clear()}
          />
        ))
      },
    })),
  )

  return (
    <DialogSelect
      title="OpenChamber extensions"
      searchInTitle
      titlePlaceholder="Search extensions"
      options={options()}
      onMove={(option) => setFocused(option.value)}
      bindings={[
        {
          bind: "ctrl+i",
          title: "Install bundled OpenCode plugin",
          group: "Extensions",
          enabled: () => focused()?.pluginDirectory !== undefined && !pluginInstalled(focused()),
          run: () => installPlugin(focused()),
        },
      ]}
      emptyView={<text fg={props.context.theme.text.muted}>No OpenChamber extensions installed</text>}
    />
  )
}
