import { createMemo, createResource, createSignal } from "solid-js"
import { useDialog } from "../ui/dialog"
import { DialogAlert } from "../ui/dialog-alert"
import { DialogSelect, type DialogSelectOption, type DialogSelectRef } from "../ui/dialog-select"
import { useToast } from "../ui/toast"

export type Container = { id: string; name: string; image: string; state: string; status: string; ports: string }

type RunResult = { code: number; stdout: string; stderr: string }

async function runDocker(args: string[]): Promise<RunResult> {
  try {
    const proc = Bun.spawn(["docker", ...args], { stdout: "pipe", stderr: "pipe", stdin: "ignore" })
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ])
    return { code, stdout, stderr }
  } catch (error) {
    return { code: 127, stdout: "", stderr: error instanceof Error ? error.message : String(error) }
  }
}

// One JSON object per line from `docker ps -a --format {{json .}}`; unknown fields are dropped.
export function parseContainers(output: string): Container[] {
  return output
    .split(/\r?\n/)
    .flatMap((line) => {
      const text = line.trim()
      if (!text) return []
      try {
        const item = JSON.parse(text)
        if (!item || typeof item !== "object") return []
        const id = String(item.ID ?? "").trim()
        if (!id) return []
        return [
          {
            id,
            name: String(item.Names ?? id).replace(/^\//, ""),
            image: String(item.Image ?? ""),
            state: String(item.State ?? ""),
            status: String(item.Status ?? ""),
            ports: String(item.Ports ?? ""),
          },
        ]
      } catch {
        return []
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

async function listContainers() {
  const result = await runDocker(["ps", "-a", "--format", "{{json .}}"])
  if (result.code !== 0) return { containers: [] as Container[], error: result.stderr.trim() || `docker exited with ${result.code}` }
  return { containers: parseContainers(result.stdout), error: undefined }
}

/** Terminal port of the OpenChamber Docker extension: container list with start/stop/restart/logs/remove. */
export function DialogDocker() {
  const dialog = useDialog()
  const toast = useToast()
  const [memory, setMemory] = createSignal<Container[]>([])
  const [selected, setSelected] = createSignal<Container>()
  const [confirmRemove, setConfirmRemove] = createSignal<string>()
  let select: DialogSelectRef<Container> | undefined

  const [loaded, { refetch, mutate }] = createResource(async () => {
    const result = await listContainers()
    setMemory(result.containers)
    return result
  })

  const containers = createMemo(() => loaded.latest?.containers ?? memory())
  const error = createMemo(() => loaded()?.error)

  const options = createMemo<DialogSelectOption<Container>[]>(() =>
    containers().map((container) => ({
      title: confirmRemove() === container.id ? `Press ctrl+d again to remove ${container.name}` : container.name,
      value: container,
      footer: [container.state || container.status, container.ports].filter(Boolean).join(" · "),
      description: container.image,
    })),
  )

  async function act(action: string[], label: string) {
    const result = await runDocker(action)
    if (result.code !== 0) {
      toast.show({ variant: "error", message: `${label} failed: ${result.stderr.trim().split(/\r?\n/)[0] || `exit ${result.code}`}` })
      return
    }
    await refetch()
  }

  async function logs(container: Container | undefined) {
    if (!container) return
    const result = await runDocker(["logs", "--tail", "30", container.id])
    const text = `${result.stdout}${result.stderr}`.trim().split(/\r?\n/).slice(-30).join("\n")
    dialog.replace(() => (
      <DialogAlert
        title={`Logs: ${container.name}`}
        message={text || "(no output)"}
        onConfirm={() => dialog.replace(() => <DialogDocker />)}
      />
    ))
  }

  const current = () => select?.selected?.value ?? selected()

  return (
    <DialogSelect
      ref={(value) => (select = value)}
      title="Docker"
      searchInTitle
      titlePlaceholder="Search containers"
      options={options()}
      onMove={(option) => {
        setSelected(option.value)
        setConfirmRemove(undefined)
      }}
      bindings={[
        {
          bind: "ctrl+s",
          title: "Start / stop",
          group: "Docker",
          enabled: () => current() !== undefined,
          run: () => {
            const container = current()
            if (!container) return
            void act(container.state === "running" ? ["stop", container.id] : ["start", container.id], `${container.name}: start/stop`)
          },
        },
        {
          bind: "ctrl+r",
          title: "Restart",
          group: "Docker",
          enabled: () => current() !== undefined,
          run: () => {
            const container = current()
            if (container) void act(["restart", container.id], `${container.name}: restart`)
          },
        },
        {
          bind: "ctrl+l",
          title: "Logs",
          group: "Docker",
          enabled: () => current() !== undefined,
          run: () => void logs(current()),
        },
        {
          bind: "ctrl+d",
          title: "Remove",
          group: "Docker",
          enabled: () => current() !== undefined,
          run: () => {
            const container = current()
            if (!container) return
            if (confirmRemove() !== container.id) {
              setConfirmRemove(container.id)
              return
            }
            setConfirmRemove(undefined)
            void act(["rm", "-f", container.id], `${container.name}: remove`).then(() => mutate())
          },
        },
      ]}
      emptyView={
        <text>{loaded.loading ? "Reading Docker containers…" : error() ? `Docker unavailable: ${error()}` : "No containers"}</text>
      }
      footerHints={[{ title: "start/stop", label: "ctrl+s" }, { title: "restart", label: "ctrl+r" }, { title: "logs", label: "ctrl+l" }, { title: "remove", label: "ctrl+d" }]}
    />
  )
}
