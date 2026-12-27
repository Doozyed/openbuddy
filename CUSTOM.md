# opencode-custom

Fork of opencode v2.6.7 (dev branch 2026-12-27) with image upload and extension support added to the terminal UI.

Run it with `OpenBuddy` (shim at `%APPDATA%\npm\OpenBuddy.cmd`, works from cmd and PowerShell). With no arguments (or TUI arguments/directories) the shim opens a fresh Windows Terminal window titled "OpenBuddy"; non-interactive subcommands and flags (`--version`, `run`, `debug`, `plugin`, ...) run in the current console and pass the exit code through. The CLI's default TUI command also refuses to start without a TTY on stdin and stdout (one plain line, no escape codes). `scripts/verify-launch.cjs` checks all of this under the Electron runtime (PTY render, alt screen, no literal escapes, piped-stdio guard, launcher, console VT registry). Or the built binary directly:

```
C:\Users\bbear_admin\source\repos\opencode-custom\packages\cli\dist\cli-windows-x64\bin\opencode.exe
```

It shares config, sessions, plugins and the background service with `opencode`.

## What was added

| Feature | How to use |
| --- | --- |
| Attach from file explorer | `/attach` or `ctrl+x v` (`prompt.attach`) first asks "Attach pictures or a folder?": **Pictures (one or more)** opens the Windows Explorer multi-select file dialog (png jpg gif webp avif svg pdf), every picked file becomes its own chip; **Folder** opens the Explorer "Select Folder" dialog for one folder (attached as `[Folder N]` directory listing). `/attach-file` and `/attach-folder` jump straight to one dialog. Cancel leaves the prompt alone. Non-Windows, tests or `OPENBUDDY_TUI_PICKER=1` use the in-terminal picker instead. |
| Inline images in chat | `rich_media` defaults on in OpenBuddy (`config/flag.ts` `resolveRichMedia`): attached pictures show as thumbnails in the composer, user messages show their pictures in the transcript, images returned by tools (read, etc.) show under the tool call, and clicking a tile (or `<leader>i`) opens the media viewer. Terminal support: Kitty/Sixel when available, otherwise colored half-block thumbnails (works in Windows Terminal). `/images` (palette: "Show or hide images in chat") flips `experimental.rich_media` in `cli.json` to hide/show them; `OPENCODE_FLAGS=-rich_media` also works; `session.image_preview` / `prompt.image_preview` still gate transcript / composer separately. |
| Model thinking | Reasoning blocks are shown by default (`config.session.thinking ?? "show"` in `routes/session/index.tsx`), streamed live when the model/provider emits reasoning. Toggle with `/thinking`, the command palette ("Expand thinking" / "Collapse thinking") or `ctrl+x h` (`session.toggle.thinking`, now bound; was unbound). Persist off with `"session": { "thinking": "hide" }` in `cli.json`. |
| Clipboard image paste on Windows | `Ctrl+V` in the prompt. If the host clipboard read misses the bitmap, the TUI asks Windows directly (`GetImage` → PNG) and attaches it. |
| OpenChamber extensions hub | `/extensions` or `ctrl+x k` (`extensions.list`). Lists every extension OpenChamber has installed (`~/.config/openchamber/extensions.json`) with version, service status (live guest-service pids), contributed commands and whether its bundled OpenCode plugin is loaded in the current server. Enter shows details. |
| Plugin manager shortcut | `ctrl+x j` (`plugins.list`) now opens the OpenCode plugin manager (TUI + server plugins, toggle, update, errors). |
| OpenBuddy branding | The home wordmark is redrawn as `openbuddy` in the same half-block font (`src/logo.ts`), terminal title is `OpenBuddy` / `OB \| <session>`, crash screen, exit epilogue (`OpenBuddy -s <id>`) and desktop notifications say OpenBuddy. Provider names (OpenCode Console, OpenCode Go) and config paths keep the upstream names. |
| Session folders | `/sessions` (`ctrl+x l`) → highlight a session → `alt+m` ("folder"). Pick a folder, or `ctrl+e` for a new one. Folders show as groups at the top of the session list; `ctrl+r` renames the highlighted folder, `ctrl+d` deletes it (sessions return to their date groups), "Remove from folder" unfiles the session. Stored in the TUI's own storage (`~/.local/state/opencode/<channel>/tui/session-folders.json`, keyed by session id) — nothing is written to the server. Foldered sessions stay listed even when the list's directory filter or page would hide them. |

### OpenChamber extension ports

`/extensions` (`ctrl+x k`) lists the extensions OpenChamber has installed. Enter opens the terminal-native port when one exists:

| OpenChamber extension | OpenBuddy port |
| --- | --- |
| Resource Monitor | Native dialog: live system CPU share, memory used/total, OpenCode/OpenBuddy process count + memory, top 12 processes by memory; samples every 2 s (`component/dialog-resource-monitor.tsx`). |
| Session Todos | Native dialog: todo lists across the 20 most recent sessions (latest completed `todowrite` per session), grouped by session, open work first; Enter jumps to the session (`component/dialog-session-todos.tsx`). |
| Docker | Native dialog over the `docker` CLI: container list with state/ports, `ctrl+s` start/stop, `ctrl+r` restart, `ctrl+l` last 30 log lines, `ctrl+d` twice to remove (`component/dialog-docker.tsx`). Shows the daemon error if Docker isn't running. |
| Billion Context (any extension with a bundled `opencodePlugin`) | `ctrl+i` in the extensions dialog adds the extension's `opencode-plugin` folder to `~/.config/opencode/opencode.json` `plugins`; restart OpenBuddy to load the server plugin. |
| Design Studio, Excalidraw | Not ported: HTML canvas/live-preview panels with no terminal equivalent. Their details still show in the dialog. |

Registry plugins (`opencode.json` `plugins`, `cli.json` `plugins`, `.opencode/plugins/` discovery) load the same way as upstream, in both the TUI and its own server.


## Keybindings added

| Command id | Default | Action |
| --- | --- | --- |
| `prompt.attach` | `<leader>v` | Attach an image from disk |
| `extensions.list` | `<leader>k` | OpenChamber extensions dialog |
| `plugins.list` | `<leader>j` | OpenCode plugin manager dialog (was unbound) |
| `session.folder` | `alt+m` (in the sessions list) | Move the highlighted session to a folder |

`<leader>` is `ctrl+x`. Override in `cli.json` `keybinds` as usual.

## Files touched

| Path | Change |
| --- | --- |
| `packages/tui/src/component/dialog-image-picker.tsx` | New image picker dialog (`listImageEntries`, `expandPickerPath` helpers) |
| `packages/tui/src/util/native-dialog.ts` | Explorer folder picker (COM IFileOpenDialog + FOS_PICKFOLDERS) and file picker (OpenFileDialog), parse/cancel handling, `useNativePicker` gate |
| `packages/tui/test/native-dialog.test.ts` | Result parsing, gating and a PowerShell compile self-test of both dialog scripts |
| `packages/tui/src/util/clipboard-image.ts` | New Windows clipboard bitmap reader |
| `packages/tui/src/component/dialog-extensions.tsx` | New OpenChamber extensions dialog + `loadInstalledExtensions` |
| `packages/tui/src/feature-plugins/system/extensions.tsx` | New builtin plugin registering `extensions.list` |
| `packages/tui/src/plugin/builtins.ts` | Registers the extensions plugin |
| `packages/tui/src/component/prompt/index.tsx` | `prompt.attach` command + slash `/attach`, Windows clipboard fallback in `prompt.paste`, image preview row |
| `packages/tui/src/config/keybind.ts` | Defaults for `prompt.attach`, `extensions.list`, `plugins.list` |
| `packages/tui/src/config/flag.ts` + `test/rich-media.test.ts` | `resolveRichMedia`: rich media on by default, env/config overrides win |
| `packages/tui/test/prompt-attach.test.tsx` | Tests for picker helpers, `/attach` end-to-end, `/extensions`, extension loader |
| `packages/tui/src/session-folders.ts` | New: folder store + pure `moveSession` / `folderFor` helpers |
| `packages/tui/src/component/dialog-session-folder.tsx` | New: "Move to folder" picker (new / rename / delete / remove) |
| `packages/tui/src/component/dialog-session-list.tsx` | Folder groups at top, folder sessions synced by id, `alt+m` "folder" action |
| `packages/tui/src/config/keybind.ts` | `session.folder` default `alt+m` |
| `packages/tui/test/session-folders.test.tsx` | Tests for helper logic and the new-folder flow end-to-end (incl. storage file) |
| `packages/cli/src/commands/handlers/default.ts` | TUI default command refuses to start without a TTY (no escape frames into pipes/non-VT hosts) |
| `scripts/verify-launch.cjs` | Launch verification suite: PTY render via xterm-headless + node-pty, piped-stdio guard, shim routing, console VT registry |

## Build

Needs Bun 1.4.4 (`~/.bun/bin/bun.exe`, downloaded to match `packageManager`).

```powershell
$env:PATH = "$env:USERPROFILE\.bun\bin;$env:PATH"
$env:OPENCODE_CHANNEL = "latest"
$env:OPENCODE_VERSION = "2.6.7"
cd C:\Users\bbear_admin\source\repos\opencode-custom
bun install
bun run --cwd packages/cli script/build.ts --single --skip-install --skip-web-ui
```

Output: `packages/cli/dist/cli-windows-x64/bin/opencode.exe` (~275 MB).

## Test

```powershell
cd packages\tui
bun test test/prompt-attach.test.tsx
bun run typecheck
```

## Known limits

- The picker reads the local disk directly, so it only attaches when the TUI talks to a local server (`terminalEnvironment.localServer`); on a remote server use `@` file mentions instead.
- The Windows clipboard fallback spawns one PowerShell process (~1 s) and only runs when the normal clipboard read returns nothing. Clipboard image goes in as PNG.
- `packages/tui/test/fixture/fixture.ts` symlinks fail with EPERM on this machine (no Developer Mode), so file-plugin tests (`plugin-keymap.test.tsx`) fail here for environmental reasons.
- Upstream dev branch moves daily; rebasing this fork means re-applying the table above.

## OpenChamber extensions and Billion Context

- `/extensions` (or `<leader>k`) lists every extension OpenChamber installed (`~/.config/openchamber/extensions.json`): web-only ones open in OpenChamber, `session-todos` / `resource-monitor` / `docker` open native TUI panels, and any extension that bundles an OpenCode plugin (`contributes.opencodePlugin`) shows whether its plugin is loaded (`ctrl+i` installs it manually).
- Extensions with a bundled OpenCode plugin (Billion Context) are wired into `~/.config/opencode/opencode.json` automatically: the CLI handler calls `ensureExtensionPlugins` before the background server starts (so the first launch already loads it), the TUI calls it again at startup, and it is idempotent. Helpers live in `packages/tui/src/util/openchamber-extensions.ts` (re-exported from `dialog-extensions.tsx`).
- Windows note: that config file is shared with upstream `opencode`, so the same plugin is also listed for it.
