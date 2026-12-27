import { expect, test } from "bun:test"
import { resolveRichMedia } from "../src/config/flag"

test("rich media defaults on for OpenBuddy; explicit env/config values still win", () => {
  expect(resolveRichMedia({ enabled: false, source: "default" })).toBe(true)
  expect(resolveRichMedia({ enabled: true, source: "default" })).toBe(true)
  expect(resolveRichMedia({ enabled: false, source: "config" })).toBe(false)
  expect(resolveRichMedia({ enabled: true, source: "config" })).toBe(true)
  expect(resolveRichMedia({ enabled: false, source: "env" })).toBe(false)
  expect(resolveRichMedia({ enabled: true, source: "env" })).toBe(true)
})
