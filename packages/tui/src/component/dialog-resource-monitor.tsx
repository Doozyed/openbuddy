import os from "node:os"
import { createMemo, createSignal, onCleanup, onMount } from "solid-js"
import { TextAttributes } from "@opentui/core"
import { DialogSelect, type DialogSelectOption } from "../ui/dialog-select"
import { useTheme } from "../context/theme"

export type ProcessRow = { pid: number; ppid: number; name: string; memory: number }

type CpuSample = { idle: number; total: number }

const PROCESS_SCRIPT =
  "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,WorkingSetSize | ConvertTo-Json -Compress"

function cpuSample(): CpuSample {
  let idle = 0
  let total = 0
  for (const cpu of os.cpus()) {
    idle += cpu.times.idle
    total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.irq + cpu.times.idle
  }
  return { idle, total }
}

// Share of all cores as 0..1; 0 on the first sample or a zero-length window.
export function cpuShare(previous: CpuSample | undefined, current: CpuSample) {
  if (!previous) return 0
  const total = current.total - previous.total
  if (total <= 0) return 0
  return Math.max(0, Math.min(1, 1 - (current.idle - previous.idle) / total))
}

export function parseProcessList(output: string): ProcessRow[] {
  const text = output.trim()
  if (!text) return []
  try {
    const parsed = JSON.parse(text)
    const list = Array.isArray(parsed) ? parsed : [parsed]
    return list.flatMap((item) => {
      if (!item || typeof item !== "object") return []
      const pid = Number(item.ProcessId)
      const ppid = Number(item.ParentProcessId)
      const name = typeof item.Name === "string" ? item.Name : "?"
      const memory = Number(item.WorkingSetSize) || 0
      if (!Number.isFinite(pid)) return []
      return [{ pid, ppid: Number.isFinite(ppid) ? ppid : 0, name, memory }]
    })
  } catch {
    return []
  }
}

export function isAgentHost(name: string) {
  return /^(opencode|openbuddy)/i.test(name)
}

async function sampleProcesses(): Promise<ProcessRow[]> {
  if (process.platform !== "win32") {
    const ps = Bun.spawn(["ps", "-axo", "pid=,ppid=,rss=,comm="], { stdout: "pipe", stderr: "ignore", stdin: "ignore" })
    const text = await new Response(ps.stdout).text()
    await ps.exited
    return text.split(/\r?\n/).flatMap((line) => {
      const match = line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/)
      if (!match) return []
      return [{ pid: Number(match[1]), ppid: Number(match[2]), memory: Number(match[3]) * 1024, name: match[4] }]
    })
  }
  const proc = Bun.spawn(["powershell", "-NoProfile", "-NonInteractive", "-Command", PROCESS_SCRIPT], {
    stdout: "pipe",
    stderr: "ignore",
    stdin: "ignore",
  })
  const text = await new Response(proc.stdout).text()
  await proc.exited
  return parseProcessList(text)
}

function formatBytes(bytes: number) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`
  return `${Math.round(bytes / 1024 ** 2)} MB`
}

/**
 * Terminal port of the OpenChamber Resource Monitor: system CPU and memory plus the
 * heaviest processes, with the OpenCode/OpenBuddy processes summed up. Samples every 2 s.
 */
export function DialogResourceMonitor() {
  const theme = useTheme().surface("dialog")
  const [cpu, setCpu] = createSignal(0)
  const [processes, setProcesses] = createSignal<ProcessRow[]>([])
  const [failed, setFailed] = createSignal(false)
  let previous: CpuSample | undefined = cpuSample()
  let stopped = false

  async function sample() {
    const next = cpuSample()
    setCpu(cpuShare(previous, next))
    previous = next
    try {
      const list = await sampleProcesses()
      if (!stopped) {
        setProcesses(list)
        setFailed(false)
      }
    } catch {
      if (!stopped) setFailed(true)
    }
  }

  onMount(() => {
    void sample()
    const timer = setInterval(() => void sample(), 2000)
    onCleanup(() => {
      stopped = true
      clearInterval(timer)
    })
  })

  const memory = createMemo(() => {
    const total = os.totalmem()
    const used = total - os.freemem()
    return { total, used, share: total > 0 ? used / total : 0 }
  })

  const agents = createMemo(() => {
    const list = processes().filter((item) => isAgentHost(item.name))
    return { count: list.length, memory: list.reduce((sum, item) => sum + item.memory, 0) }
  })

  const options = createMemo<DialogSelectOption[]>(() => {
    const top = [...processes()].sort((a, b) => b.memory - a.memory).slice(0, 12)
    return top.map((item) => ({
      title: item.name,
      value: String(item.pid),
      footer: `${formatBytes(item.memory)} · pid ${item.pid}`,
    }))
  })

  return (
    <DialogSelect
      title="Resource monitor"
      titleView={
        <box flexDirection="column">
          <text fg={theme.text.base} attributes={TextAttributes.BOLD}>
            Resource monitor
          </text>
          <text fg={theme.text.muted}>
            CPU {(cpu() * 100).toFixed(0)}% · Memory {formatBytes(memory().used)} / {formatBytes(memory().total)} (
            {(memory().share * 100).toFixed(0)}%) · OpenCode/OpenBuddy: {agents().count} procs, {formatBytes(agents().memory)}
          </text>
          <text fg={failed() ? theme.text.feedback.error.base : theme.text.muted}>
            {failed() ? "Process list unavailable" : "Top processes by memory · refreshes every 2s · esc closes"}
          </text>
        </box>
      }
      options={options()}
      skipFilter={true}
      emptyView={<text fg={theme.text.muted}>Sampling processes…</text>}
    />
  )
}
