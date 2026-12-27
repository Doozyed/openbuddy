import { createMemo, createResource } from "solid-js"
import type { SessionInfo } from "@opencode/client"
import { withTimestampedFallback } from "@opencode/util/session-title-fallback"
import { useClient } from "../context/client"
import { useDialog } from "../ui/dialog"
import { DialogSelect, type DialogSelectOption } from "../ui/dialog-select"
import { useRoute } from "../context/route"
import { sessionTodos, type Todo } from "../util/todo"

export type SessionTodoRow = { session: SessionInfo; todos: Todo[] }

export function todoMark(status: Todo["status"]) {
  if (status === "completed") return "[x]"
  if (status === "in_progress") return "[>]"
  if (status === "cancelled") return "[-]"
  return "[ ]"
}

export function openTodoCount(rows: readonly SessionTodoRow[]) {
  return rows.reduce((sum, row) => sum + row.todos.filter((todo) => todo.status === "pending" || todo.status === "in_progress").length, 0)
}

// Sessions with open work first, then the most recently updated; sessions with no todo list drop out.
export function orderTodoRows(rows: readonly SessionTodoRow[]) {
  const open = (row: SessionTodoRow) => row.todos.filter((todo) => todo.status === "pending" || todo.status === "in_progress").length
  return rows
    .filter((row) => row.todos.length > 0)
    .toSorted((a, b) => open(b) - open(a) || b.session.time.updated - a.session.time.updated)
}

async function loadTodoRows(client: ReturnType<typeof useClient>): Promise<SessionTodoRow[]> {
  const listed = await client.api.session.list({ limit: 20, order: "desc", parentID: null, archived: false })
  const rows = await Promise.all(
    listed.data.map(async (session) => {
      // Newest page first from the server, reversed so `sessionTodos` sees messages in order.
      const messages = await client.api.message
        .list({ sessionID: session.id, limit: 100, order: "desc" })
        .then((result) => [...result.data].reverse())
        .catch(() => [])
      return { session, todos: sessionTodos(messages) }
    }),
  )
  return orderTodoRows(rows)
}

/** Terminal port of the OpenChamber Session Todos extension: every recent session's todo list in one dialog. */
export function DialogSessionTodos() {
  const client = useClient()
  const dialog = useDialog()
  const route = useRoute()
  const [rows] = createResource(() => loadTodoRows(client))

  const options = createMemo<DialogSelectOption<SessionTodoRow>[]>(() =>
    (rows() ?? []).flatMap((row) =>
      row.todos.map((todo) => ({
        title: `${todoMark(todo.status)} ${todo.content}`,
        value: row,
        category: withTimestampedFallback(row.session),
        footer: todo.status === "in_progress" ? "in progress" : todo.status,
      })),
    ),
  )

  return (
    <DialogSelect
      title="Session todos"
      description={rows() ? `${openTodoCount(rows() ?? [])} open across ${(rows() ?? []).length} sessions` : undefined}
      searchInTitle
      titlePlaceholder="Search todos"
      options={options()}
      onSelect={(option) => {
        route.navigate({ type: "session", sessionID: option.value.session.id })
        dialog.clear()
      }}
      emptyView={<text>{rows.loading ? "Reading session todo lists…" : "No todo lists in recent sessions"}</text>}
    />
  )
}
