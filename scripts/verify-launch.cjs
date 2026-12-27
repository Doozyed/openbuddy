// Verifies OpenBuddy never paints garbage over the caller's console and renders cleanly in a real PTY.
// Run under the OpenChamber Electron runtime as Node (node-pty is Electron-ABI):
//   $env:ELECTRON_RUN_AS_NODE="1"; & "$env:LOCALAPPDATA\Programs\@openchamberelectron\OpenChamber Extension.exe" scripts\verify-launch.cjs
const { spawn, execFileSync } = require("node:child_process")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")

const HOME = os.homedir()
const EXE =
  process.env.OPENBUDDY_EXE || path.resolve(__dirname, "..", "packages", "cli", "dist", "cli-windows-x64", "bin", "opencode.exe")
const PTY_DIR = process.env.OC_NODE_PTY || path.join(HOME, "source", "repos", "opencode-terminal", "service", "node_modules", "node-pty")
const XTERM_DIR = process.env.OC_XTERM_HEADLESS || path.join(HOME, "source", "repos", "opencode-terminal", "node_modules", "@xterm", "headless")
const SHIM = path.join(process.env.APPDATA, "npm", "OpenBuddy.cmd")
const VERSION = (() => {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, "..", "packages", "cli", "package.json"), "utf8"))
    return pkg.version
  } catch {
    return "2.6.7"
  }
})()

const pty = require(PTY_DIR)
const { Terminal } = require(path.join(XTERM_DIR, "lib-headless", "xterm-headless.js"))

let failures = 0
function check(name, ok, detail) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`)
  if (!ok) failures++
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function screenText(term) {
  const buffer = term.buffer.active
  const lines = []
  for (let i = 0; i < buffer.length; i++) lines.push(buffer.getLine(i)?.translateToString(true) ?? "")
  return lines.join("\n")
}

function looksLikeLiteralEscapes(text) {
  return /\x1b/.test(text) || text.includes("[?") || text.includes("[[") || /\[\d+;\d+(;\d+)?[mMHh]/.test(text)
}

async function checkPty() {
  return new Promise((resolve) => {
    const cols = 120
    const rows = 32
    const term = new Terminal({ cols, rows, allowProposedApi: true })
    let raw = ""
    let exited = false
    const child = pty.spawn(EXE, [], { name: "xterm-256color", cols, rows, cwd: HOME, env: process.env })
    child.onData((data) => {
      raw += data
      term.write(data)
    })
    child.onExit(() => {
      exited = true
    })

    const started = Date.now()
    const timer = setInterval(() => {
      const text = screenText(term)
      if (!text.includes("Ask anything") && Date.now() - started < 20000) return
      clearInterval(timer)
      setTimeout(() => {
        const screen = screenText(term)
        check("real PTY: TUI draws the home screen", screen.includes("Ask anything"), `${Date.now() - started}ms`)
        check("real PTY: entered alt screen", raw.includes("\x1b[?1049h"))
        check(
          "real PTY: OpenBuddy wordmark drawn (block glyphs)",
          screen.includes("█▀▀█") && screen.includes("▀▀▀▀") && screen.includes("▀▀▀█"),
        )
        check("real PTY: no literal escape text on the emulated screen", !looksLikeLiteralEscapes(screen), looksLikeLiteralEscapes(screen) ? JSON.stringify(screen.slice(0, 200)) : "")
        check("real PTY: no crash/error text on the emulated screen", !/crashed|panic|uncaught|traceback/i.test(screen))

        // Ctrl+C leaves the TUI and restores the primary screen.
        try {
          child.write("\x03")
        } catch {}
        const exitDeadline = Date.now() + 8000
        const waitExit = setInterval(() => {
          if (!exited && Date.now() < exitDeadline) return
          clearInterval(waitExit)
          check("real PTY: Ctrl+C exits the TUI", exited)
          check("real PTY: leaves alt screen on exit", raw.lastIndexOf("\x1b[?1049l") > raw.indexOf("\x1b[?1049h"))
          if (!exited) child.kill()
          resolve()
        }, 100)
      }, 600)
    }, 100)
  })
}

async function checkPipedStdio() {
  // A TUI invoked with pipes (no console) must refuse with one clean line, never dump escape frames.
  const child = spawn(EXE, [], { stdio: ["pipe", "pipe", "pipe"], cwd: HOME, env: process.env })
  let out = ""
  let err = ""
  const exited = new Promise((resolve) => child.on("exit", (code) => resolve(code)))
  child.stdout.on("data", (chunk) => (out += chunk))
  child.stderr.on("data", (chunk) => (err += chunk))
  const code = await Promise.race([exited, sleep(8000).then(() => "timeout")])
  if (child.exitCode === null) child.kill()
  await sleep(200)
  check("piped stdio: TUI refuses instead of rendering", code === 1, `exit=${code}`)
  check("piped stdio: nothing written to stdout", out.length === 0, `stdout=${out.length}`)
  check(
    "piped stdio: one plain guidance line on stderr, no escape codes",
    err.includes("interactive terminal") && !looksLikeLiteralEscapes(err) && !/\x1b/.test(err),
    JSON.stringify(err.trim()),
  )
}

function cmdOutput(args) {
  return execFileSync("cmd.exe", ["/d", "/c", ...args], { encoding: "utf8", timeout: 20000 })
}

function customProcesses() {
  try {
    const json = execFileSync(
      "powershell",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "Get-CimInstance Win32_Process -Filter \"Name='opencode.exe'\" | Where-Object { $_.CommandLine -like '*opencode-custom*' } | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress",
      ],
      { encoding: "utf8", timeout: 20000 },
    ).trim()
    if (!json) return []
    const parsed = JSON.parse(json)
    return Array.isArray(parsed) ? parsed : [parsed]
  } catch {
    return []
  }
}

function stopCustom() {
  for (const proc of customProcesses()) {
    try {
      execFileSync("taskkill", ["/PID", String(proc.ProcessId), "/T", "/F"], { stdio: "ignore" })
    } catch {}
  }
}

async function checkLauncher() {
  const shimBody = fs.existsSync(SHIM) ? fs.readFileSync(SHIM, "utf8") : ""
  check("launcher exists", shimBody.length > 0, SHIM)
  check("launcher opens a Windows Terminal window for the TUI", shimBody.includes("wt.exe -w -1 --title OpenBuddy"))
  check("launcher disables batch echo", /@ECHO off/i.test(shimBody))

  const version = cmdOutput(["OpenBuddy", "--version"])
  check("OpenBuddy --version: one clean line in the caller console", version.trim() === `opencode v${VERSION}`, JSON.stringify(version))

  const paths = cmdOutput(["OpenBuddy", "debug", "paths"])
  check("OpenBuddy debug paths: direct subcommand still works in place", paths.includes("home") && paths.includes("config"))

  const before = new Set(customProcesses().map((proc) => proc.ProcessId))
  const started = Date.now()
  const bare = cmdOutput(["OpenBuddy"])
  const elapsed = Date.now() - started
  check("bare OpenBuddy returns at once with nothing written to the caller console", bare.length === 0 && elapsed < 8000, `${elapsed}ms, ${JSON.stringify(bare)}`)

  let launched = []
  for (let i = 0; i < 40 && launched.length === 0; i++) {
    await sleep(250)
    launched = customProcesses().filter((proc) => !before.has(proc.ProcessId))
  }
  check("bare OpenBuddy opened the TUI in its own window", launched.some((proc) => proc.CommandLine && !proc.CommandLine.includes("serve")))
  stopCustom()
}

function checkConsoleRegistry() {
  const query = (name) => {
    try {
      const out = execFileSync("reg", ["query", "HKCU\\Console", "/v", name], { encoding: "utf8" })
      const match = out.match(/REG_DWORD\s+0x([0-9a-f]+)/i)
      return match ? parseInt(match[1], 16) : undefined
    } catch {
      return undefined
    }
  }
  check("console VT processing enabled for classic conhost (VirtualTerminalLevel=1)", query("VirtualTerminalLevel") === 1)
  check("console uses the V2 conhost (ForceV2=1)", query("ForceV2") === 1)
}

;(async () => {
  check("exe exists", fs.existsSync(EXE), EXE)
  await checkPty()
  await checkPipedStdio()
  await checkLauncher()
  checkConsoleRegistry()
  stopCustom()
  console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`)
  process.exit(failures === 0 ? 0 : 1)
})()
