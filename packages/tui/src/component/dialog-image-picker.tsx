import path from "node:path"
import { readdirSync, statSync } from "node:fs"
import { createMemo, createSignal } from "solid-js"
import { DialogSelect, type DialogSelectOption, type DialogSelectRef } from "../ui/dialog-select"
import { useDialog } from "../ui/dialog"
import { useToast } from "../ui/toast"
import { errorMessage } from "../util/error"
import { readLocalAttachment, type LocalAttachment } from "./prompt/local-attachment"

// Keep in step with the mime types readLocalAttachment supports.
const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".svg"])

export type PickedImage = { path: string; name: string; attachment: LocalAttachment }

type Entry = { kind: "dir" | "image"; path: string; name: string }

function isImageFile(file: string) {
  return IMAGE_EXTENSIONS.has(path.extname(file).toLowerCase())
}

function statSafe(target: string) {
  try {
    return statSync(target)
  } catch {
    return undefined
  }
}

// Folders first, then image files, both sorted by name. An unreadable folder lists as empty.
export function listImageEntries(dir: string): Entry[] {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const dirs: Entry[] = []
  const images: Entry[] = []
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) dirs.push({ kind: "dir", path: full, name: entry.name })
    else if (entry.isFile() && isImageFile(entry.name)) images.push({ kind: "image", path: full, name: entry.name })
  }
  const byName = (a: Entry, b: Entry) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
  return [...dirs.sort(byName), ...images.sort(byName)]
}

// Expands `~`, strips wrapping quotes from a copied path, and resolves against the folder on screen.
export function expandPickerPath(input: string, cwd: string, home: string) {
  const value = input.trim().replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1")
  const expanded =
    value === "~" || value === "~/" || value === "~\\"
      ? home
      : value.startsWith("~/") || value.startsWith("~\\")
        ? path.join(home, value.slice(2))
        : value
  return path.resolve(cwd, expanded)
}

function isPathLike(query: string) {
  return path.isAbsolute(query) || query.startsWith("~") || query.includes("/") || query.includes("\\")
}

/**
 * Browse the local disk for an image to attach to the prompt. Typing filters the open folder;
 * typing a path opens a folder, attaches an image, or completes names inside its parent folder.
 */
export function DialogImagePicker(props: { start: string; home: string; onPick: (image: PickedImage) => void }) {
  const dialog = useDialog()
  const toast = useToast()
  const [dir, setDir] = createSignal(path.resolve(props.start))
  let select: DialogSelectRef<Entry> | undefined

  function toOption(entry: Entry, title = entry.name + (entry.kind === "dir" ? path.sep : "")): DialogSelectOption<Entry> {
    return {
      title,
      value: entry,
      footer: entry.kind === "dir" ? "folder" : "image",
    }
  }

  const options = createMemo<DialogSelectOption<Entry>[]>(() => {
    const current = dir()
    const parent = path.dirname(current)
    const list: DialogSelectOption<Entry>[] = []
    if (parent !== current) list.push(toOption({ kind: "dir", path: parent, name: ".." }, "../"))
    for (const entry of listImageEntries(current)) list.push(toOption(entry))
    return list
  })

  function open(target: string) {
    setDir(target)
    select?.setFilter("")
  }

  async function pick(file: string) {
    try {
      const attachment = await readLocalAttachment(file)
      if (!attachment) {
        toast.show({ title: "Cannot attach image", message: `${path.basename(file)} is unsupported or over 20 MB`, variant: "error" })
        return
      }
      dialog.clear()
      props.onPick({ path: file, name: path.basename(file), attachment })
    } catch (error) {
      toast.show({ title: "Cannot attach image", message: errorMessage(error), variant: "error" })
    }
  }

  function search(query: string): DialogSelectOption<Entry>[] {
    const q = query.trim()
    if (!q) return options()
    if (isPathLike(q)) {
      const resolved = expandPickerPath(q, dir(), props.home)
      const info = statSafe(resolved)
      if (info?.isDirectory()) {
        return [toOption({ kind: "dir", path: resolved, name: path.basename(resolved) }, `Open ${resolved}`)]
      }
      if (info?.isFile() && isImageFile(resolved)) {
        return [toOption({ kind: "image", path: resolved, name: path.basename(resolved) }, `Attach ${resolved}`)]
      }
      const parent = path.dirname(resolved)
      const prefix = path.basename(resolved).toLowerCase()
      if (statSafe(parent)?.isDirectory()) {
        return listImageEntries(parent)
          .filter((entry) => entry.name.toLowerCase().startsWith(prefix))
          .map((entry) => toOption(entry))
      }
      return []
    }
    const needle = q.toLowerCase()
    return options().filter((option) => option.value.name.toLowerCase().includes(needle))
  }

  function choose(entry: Entry) {
    if (entry.kind === "dir") open(entry.path)
    else void pick(entry.path)
  }

  return (
    <DialogSelect
      ref={(value) => (select = value)}
      title="Attach image"
      searchInTitle
      titlePlaceholder="Filter images or type a path"
      description={dir()}
      options={options()}
      search={search}
      onSelect={(option) => choose(option.value)}
    />
  )
}
