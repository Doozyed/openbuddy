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
export type PickedFolder = { path: string; name: string }

type Row = { kind: "nav" | "folder" | "image"; path: string; name: string }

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
export function listImageEntries(dir: string): Row[] {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const dirs: Row[] = []
  const images: Row[] = []
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) dirs.push({ kind: "folder", path: full, name: entry.name })
    else if (entry.isFile() && isImageFile(entry.name)) images.push({ kind: "image", path: full, name: entry.name })
  }
  const byName = (a: Row, b: Row) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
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

export type AttachChoice = "pictures" | "folder"

/** First step of /attach: ask whether one or more pictures (or PDFs) or a folder should be attached. */
export function DialogAttachChoice(props: { onChoose: (choice: AttachChoice) => void }) {
  return (
    <DialogSelect<AttachChoice>
      title="Attach pictures or a folder?"
      options={[
        { title: "Pictures (one or more)", value: "pictures", footer: "png jpg gif webp avif svg pdf" },
        { title: "Folder", value: "folder", footer: "whole folder, with its file listing" },
      ]}
      // The handler swaps this dialog for the next one (or clears it before the Explorer dialog); clearing here
      // and replacing in the same tick leaves the dialog modal keymap pushed twice and freezes typing afterwards.
      onSelect={(option) => props.onChoose(option.value)}
    />
  )
}

/**
 * Attach something from disk to the chat. Enter on a folder attaches that folder (the AI gets its file
 * listing and can read inside it); Enter on an image attaches the image. Right arrow opens a folder to
 * look inside, `..` goes up, and typing a path resolves it directly. Ctrl+A attaches the folder on screen.
 */
export function DialogImagePicker(props: {
  start: string
  home: string
  onPick: (image: PickedImage) => void
  onPickFolder: (folder: PickedFolder) => void
}) {
  const dialog = useDialog()
  const toast = useToast()
  const [dir, setDir] = createSignal(path.resolve(props.start))
  const [failed, setFailed] = createSignal<string>()
  let select: DialogSelectRef<Row> | undefined

  function toOption(row: Row, title?: string): DialogSelectOption<Row> {
    const prefix = row.kind === "folder" ? "[folder] " : ""
    const footer = row.kind === "folder" ? "enter attaches · right opens" : row.kind === "nav" ? "opens folder" : "image"
    return {
      title: title ?? prefix + row.name,
      value: row,
      footer,
    }
  }

  const options = createMemo<DialogSelectOption<Row>[]>(() => {
    const current = dir()
    const parent = path.dirname(current)
    const list: DialogSelectOption<Row>[] = [
      {
        title: `Attach this folder: ${current}`,
        value: { kind: "folder", path: current, name: path.basename(current) || current },
        footer: "enter attaches",
      },
    ]
    if (parent !== current) list.push(toOption({ kind: "nav", path: parent, name: ".." }, "../"))
    for (const entry of listImageEntries(current)) list.push(toOption(entry))
    return list
  })

  function open(target: string) {
    setDir(target)
    setFailed(undefined)
    select?.setFilter("")
  }

  function attachFolder(folder: string) {
    const target = path.resolve(folder)
    const info = statSafe(target)
    if (!info?.isDirectory()) {
      setFailed(`Cannot attach ${target}: not a folder`)
      return
    }
    dialog.clear()
    props.onPickFolder({ path: target, name: path.basename(target) || target })
  }

  async function pickImage(file: string) {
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

  function search(query: string): DialogSelectOption<Row>[] {
    const q = query.trim()
    if (!q) return options()
    if (isPathLike(q)) {
      const resolved = expandPickerPath(q, dir(), props.home)
      const info = statSafe(resolved)
      if (info?.isDirectory()) {
        const name = path.basename(resolved) || resolved
        // Enter attaches the folder; the second row looks inside it.
        return [
          toOption({ kind: "folder", path: resolved, name }, `Attach folder: ${resolved}`),
          toOption({ kind: "nav", path: resolved, name: ".." }, `Open folder: ${resolved}`),
        ]
      }
      if (info?.isFile() && isImageFile(resolved)) {
        return [toOption({ kind: "image", path: resolved, name: path.basename(resolved) }, `Attach image: ${resolved}`)]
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

  function choose(row: Row) {
    if (row.kind === "nav") open(row.path)
    else if (row.kind === "folder") attachFolder(row.path)
    else void pickImage(row.path)
  }

  const highlighted = () => select?.selected?.value

  return (
    <DialogSelect
      ref={(value) => (select = value)}
      title="Attach to chat"
      searchInTitle
      titlePlaceholder="Filter, or type a folder path (C:\... or ~)"
      description={failed() ?? `Folder: ${dir()} · Enter attaches · Right opens a folder · Ctrl+A attaches this folder`}
      options={options()}
      search={search}
      onSelect={(option) => choose(option.value)}
      bindings={[
        {
          bind: "right",
          title: "Open folder",
          group: "Attach",
          enabled: () => highlighted()?.kind !== "image",
          run: () => {
            const row = highlighted()
            if (row && row.kind !== "image") open(row.path)
          },
        },
        {
          bind: "ctrl+a",
          title: "Attach this folder",
          group: "Attach",
          run: () => attachFolder(dir()),
        },
      ]}
      emptyView={<text>No images or matching folders here</text>}
    />
  )
}
