import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"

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

/**
 * Keeps every OpenChamber extension that bundles an OpenCode plugin (Billion Context, ...) wired into the global
 * opencode.json, so the plugin is always loaded in OpenBuddy's server without pressing ctrl+i first. Idempotent; returns
 * the plugin directories it added on this call.
 */
export function ensureExtensionPlugins(home: string): string[] {
  const added: string[] = []
  for (const extension of loadInstalledExtensions(home)) {
    if (!extension.pluginDirectory) continue
    const before = readJson(path.join(home, ".config", "opencode", "opencode.json"))
    const present =
      Array.isArray(before?.plugins) &&
      before.plugins.some(
        (item: unknown) =>
          typeof item === "string" &&
          item.replaceAll("\\", "/").toLowerCase() === extension.pluginDirectory!.replaceAll("\\", "/").toLowerCase(),
      )
    if (present) continue
    if (addPluginToConfig(home, extension.pluginDirectory).ok) added.push(extension.pluginDirectory)
  }
  return added
}
