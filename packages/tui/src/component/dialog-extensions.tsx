import os from "node:os"
import path from "node:path"
import type { Plugin } from "@opencode/plugin/tui"
import { createMemo, createResource, createSignal, type JSX } from "solid-js"
import { DialogAlert } from "../ui/dialog-alert"
import { useDialog } from "../ui/dialog"
import { DialogSelect, type DialogSelectOption } from "../ui/dialog-select"
import { addPluginToConfig, loadInstalledExtensions, type InstalledExtension } from "../util/openchamber-extensions"
import { DialogDocker } from "./dialog-docker"
import { DialogResourceMonitor } from "./dialog-resource-monitor"
import { DialogSessionTodos } from "./dialog-session-todos"

export { addPluginToConfig, loadInstalledExtensions, type InstalledExtension } from "../util/openchamber-extensions"

// OpenChamber extensions that have a terminal-native panel in OpenBuddy, keyed by extension id.
const panels: Record<string, () => JSX.Element> = {
  "session-todos": () => <DialogSessionTodos />,
  "resource-monitor": () => <DialogResourceMonitor />,
  docker: () => <DialogDocker />,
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
