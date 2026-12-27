// Mini loads the config module, and must not bundle Core, so the flag hooks live here rather than in "./index".
import { FlagResolve } from "@opencode/core/flag/resolve"
import type { ConfigFlag } from "@opencode/schema/config/flag"
import { useTuiApp } from "../context/runtime"
import { useConfig } from "."

/**
 * Whether feature flag `key` is on in this TUI. It applies core's rules to `OPENCODE_FLAGS` and the TUI config's own
 * `experimental` settings rather than the server's config, so the TUI and the server can differ.
 */
export function flagEnabled(key: ConfigFlag.Key, experimental: Record<string, boolean> | undefined, channel: string) {
  return flagState(key, experimental, channel).enabled
}

/** As {@link flagEnabled}, with what decided it: `env` when `OPENCODE_FLAGS` did, which no setting overrides. */
export function flagState(key: ConfigFlag.Key, experimental: Record<string, boolean> | undefined, channel: string) {
  return FlagResolve.resolve({
    entries: [{ type: "document", info: { experimental } }],
    channel,
    overrides: process.env.OPENCODE_FLAGS,
  })[key]
}

/**
 * OpenBuddy shows inline media (attached images in the composer, pictures in the transcript, the viewer) by default on
 * every channel. An explicit setting still wins: `OPENCODE_FLAGS=-rich_media` or `experimental.rich_media: false`
 * turns it off, and `true` turns it on.
 */
export function resolveRichMedia(state: { readonly enabled: boolean; readonly source: "env" | "config" | "default" }) {
  return state.source === "default" ? true : state.enabled
}

/** Reactive accessor for the `rich_media` feature flag. */
export function useRichMedia() {
  const config = useConfig()
  const app = useTuiApp()
  return () => resolveRichMedia(flagState("rich_media", config.data.experimental, app.channel))
}

/**
 * Whether the transcript shows the files tools return: with rich media unless `session.image_preview` is false, and
 * otherwise only when it is true.
 */
export function useTranscriptMedia() {
  const config = useConfig()
  const richMedia = useRichMedia()
  return () =>
    richMedia() ? config.data.session?.image_preview !== false : config.data.session?.image_preview === true
}
