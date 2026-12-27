import { expect, test } from "bun:test"
import { parsePickerResult, pickNativePath, useNativePicker } from "../src/util/native-dialog"

test("native picker result parsing handles success, cancel and failure", () => {
  expect(parsePickerResult(3, "", "", "folder")).toBeUndefined()
  expect(parsePickerResult(0, "warning line\r\nC:\\Users\\me\\Notes\r\n", "", "folder")).toBe("C:\\Users\\me\\Notes")
  expect(parsePickerResult(0, "", "", "file")).toBeUndefined()
  expect(() => parsePickerResult(1, "", "noise\r\nAdd-Type : boom\r\n", "file")).toThrow("file dialog failed: Add-Type : boom")
  expect(() => parsePickerResult(2, "", "", "folder")).toThrow("folder dialog failed (exit 2)")
})

test("native dialogs are used on Windows outside tests unless the TUI picker is forced", () => {
  expect(useNativePicker("win32", {})).toBe(true)
  expect(useNativePicker("win32", { NODE_ENV: "test" })).toBe(false)
  expect(useNativePicker("win32", { OPENBUDDY_TUI_PICKER: "1" })).toBe(false)
  expect(useNativePicker("darwin", {})).toBe(false)
  expect(useNativePicker("linux", {})).toBe(false)
})

test("folder and file picker scripts compile under Windows PowerShell", async () => {
  if (process.platform !== "win32") return
  process.env.OPENBUDDY_PICK_SELFTEST = "1"
  try {
    expect(await pickNativePath("folder")).toBe("selftest-ok")
    expect(await pickNativePath("file")).toBe("selftest-ok")
  } finally {
    delete process.env.OPENBUDDY_PICK_SELFTEST
  }
}, 30000)
