import { useStorage } from "./context/storage"

export type SessionFolder = { id: string; name: string; sessions: string[] }

export function createFolder(name: string): SessionFolder {
  return { id: `fld_${crypto.randomUUID().slice(0, 8)}`, name, sessions: [] }
}

// Moves a session into `folderID`, or out of every folder when folderID is undefined.
export function moveSession(folders: readonly SessionFolder[], sessionID: string, folderID: string | undefined) {
  return folders.map((folder) => {
    const assigned = folder.id === folderID
    const has = folder.sessions.includes(sessionID)
    if (assigned && !has) return { ...folder, sessions: [...folder.sessions, sessionID] }
    if (!assigned && has) return { ...folder, sessions: folder.sessions.filter((id) => id !== sessionID) }
    return folder
  })
}

export function folderFor(folders: readonly SessionFolder[], sessionID: string) {
  return folders.find((folder) => folder.sessions.includes(sessionID))
}

// Session folders live in the TUI's own storage (~/.local/state/opencode/<channel>/tui/session-folders.json),
// keyed by session id, so they survive restarts without touching the server's session data.
export function useSessionFolders() {
  const [state, update] = useStorage().store("session-folders", {
    initial: { folders: [] as SessionFolder[] },
    key: "id",
  })
  const persist = (next: (folders: SessionFolder[]) => SessionFolder[]) =>
    update((draft) => {
      draft.folders = next(draft.folders)
    }).catch(() => {})
  return {
    folders: () => state.folders,
    // Creating with a session moves it in the same write, so the folder never lands empty first.
    create(name: string, sessionID?: string) {
      const folder = createFolder(name)
      persist((folders) => {
        const added = [...folders, folder]
        return sessionID ? moveSession(added, sessionID, folder.id) : added
      })
      return folder
    },
    move(sessionID: string, folderID: string | undefined) {
      persist((folders) => moveSession(folders, sessionID, folderID))
    },
    rename(folderID: string, name: string) {
      persist((folders) => folders.map((folder) => (folder.id === folderID ? { ...folder, name } : folder)))
    },
    remove(folderID: string) {
      persist((folders) => folders.filter((folder) => folder.id !== folderID))
    },
  }
}
