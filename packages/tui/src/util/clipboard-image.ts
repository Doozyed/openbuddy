import { rm } from "node:fs/promises"

const WINDOWS_CLIPBOARD_SCRIPT = [
  "Add-Type -AssemblyName System.Windows.Forms",
  "Add-Type -AssemblyName System.Drawing",
  "$img = [System.Windows.Forms.Clipboard]::GetImage()",
  "if ($null -eq $img) { exit 2 }",
  "$path = Join-Path $env:TEMP ('opencode-clipboard-' + [guid]::NewGuid().ToString('N') + '.png')",
  "$img.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)",
  "Write-Output $path",
].join("; ")

/**
 * Windows Terminal cannot carry an image through bracketed paste, and the host clipboard read can miss a bitmap.
 * Ask Windows for the clipboard image directly (STA is required for the clipboard API) and return it as a PNG URI.
 * Returns undefined when the clipboard holds no image.
 */
export async function readWindowsClipboardImage(): Promise<{ filename: string; uri: string } | undefined> {
  if (process.platform !== "win32") return undefined
  const proc = Bun.spawn(["powershell", "-NoProfile", "-NonInteractive", "-STA", "-Command", WINDOWS_CLIPBOARD_SCRIPT], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "ignore",
  })
  const output = await new Response(proc.stdout).text()
  const code = await proc.exited
  const file = output
    .trim()
    .split(/\r?\n/)
    .pop()
    ?.trim()
  if (code !== 0 || !file) return undefined
  const bytes = await Bun.file(file)
    .bytes()
    .catch(() => undefined)
  await rm(file, { force: true }).catch(() => {})
  if (!bytes?.length) return undefined
  return { filename: "clipboard.png", uri: `data:image/png;base64,${Buffer.from(bytes).toString("base64")}` }
}
