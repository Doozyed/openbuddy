import { createMemo, createSignal } from "solid-js"
import { useDialog } from "../ui/dialog"
import { DialogPrompt } from "../ui/dialog-prompt"
import { DialogSelect, type DialogSelectOption, type DialogSelectRef } from "../ui/dialog-select"
import { folderFor, useSessionFolders, type SessionFolder } from "../session-folders"

type Value = { type: "folder"; id: string } | { type: "new" } | { type: "none" }

/**
 * Pick a folder for one session, create a new one, or take the session out of its folder.
 * Rename and delete act on the highlighted folder. `onDone` returns to the caller's screen.
 */
export function DialogSessionFolder(props: { sessionID: string; sessionTitle?: string; onDone: () => void }) {
  const dialog = useDialog()
  const store = useSessionFolders()
  const [moved, setMoved] = createSignal<Value>()
  let select: DialogSelectRef<Value> | undefined

  const currentFolder = createMemo(() => folderFor(store.folders(), props.sessionID))

  const options = createMemo<DialogSelectOption<Value>[]>(() => {
    const current = currentFolder()
    const list: DialogSelectOption<Value>[] = store.folders().map((folder) => ({
      title: folder.name,
      value: { type: "folder", id: folder.id },
      footer: `${folder.sessions.length} ${folder.sessions.length === 1 ? "session" : "sessions"}${folder.id === current?.id ? " · current" : ""}`,
    }))
    list.push({ title: "New folder…", value: { type: "new" }, footer: "create and move here" })
    if (current) list.push({ title: "Remove from folder", value: { type: "none" }, footer: current.name })
    return list
  })

  const selectedFolder = () => {
    const value = select?.selected?.value ?? moved()
    return value?.type === "folder" ? store.folders().find((folder) => folder.id === value.id) : undefined
  }

  function back() {
    dialog.replace(() => <DialogSessionFolder {...props} />)
  }

  function newFolder() {
    dialog.replace(() => (
      <DialogPrompt
        title="New folder"
        placeholder="Folder name"
        onConfirm={(value) => {
          const name = value.trim()
          if (!name) return
          store.create(name, props.sessionID)
          props.onDone()
        }}
        onCancel={back}
      />
    ))
  }

  function renameFolder(folder: SessionFolder) {
    dialog.replace(() => (
      <DialogPrompt
        title="Rename folder"
        placeholder="Folder name"
        value={folder.name}
        onConfirm={(value) => {
          const name = value.trim()
          if (name) store.rename(folder.id, name)
          back()
        }}
        onCancel={back}
      />
    ))
  }

  return (
    <DialogSelect
      ref={(value) => (select = value)}
      title="Move to folder"
      description={props.sessionTitle}
      placeholder="Search folders"
      options={options()}
      onMove={(option) => setMoved(option.value)}
      bindings={[
        {
          bind: "ctrl+e",
          title: "New folder",
          group: "Folders",
          run: () => newFolder(),
        },
        {
          bind: "ctrl+r",
          title: "Rename folder",
          group: "Folders",
          enabled: () => selectedFolder() !== undefined,
          run: () => {
            const folder = selectedFolder()
            if (folder) renameFolder(folder)
          },
        },
        {
          bind: "ctrl+d",
          title: "Delete folder",
          group: "Folders",
          enabled: () => selectedFolder() !== undefined,
          run: () => {
            const folder = selectedFolder()
            if (!folder) return
            store.remove(folder.id)
            back()
          },
        },
      ]}
      onSelect={(option) => {
        const value = option.value
        if (value.type === "folder") {
          store.move(props.sessionID, value.id)
          props.onDone()
        } else if (value.type === "none") {
          store.move(props.sessionID, undefined)
          props.onDone()
        } else {
          newFolder()
        }
      }}
    />
  )
}
