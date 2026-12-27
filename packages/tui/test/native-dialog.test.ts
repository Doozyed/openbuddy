import { expect, test } from "bun:test"
import { parseFilePickerResult, parsePickerResult, pickNativeFiles, pickNativePath, useNativePicker } from "../src/util/native-dialog"

test("native picker result parsing handles success, cancel and failure", () => {
  expect(parsePickerResult(3, "", "", "folder")).toBeUndefined()
  expect(parsePickerResult(0, "warning line\r\nC:\\Users\\me\\Notes\r\n", "", "folder")).toBe("C:\\Users\\me\\Notes")
  expect(parsePickerResult(0, "", "", "folder")).toBeUndefined()
  expect(() => parsePickerResult(1, "", "noise\r\nAdd-Type : boom\r\n", "folder")).toThrow("folder dialog failed: Add-Type : boom")
  expect(() => parsePickerResult(2, "", "", "folder")).toThrow("folder dialog failed (exit 2)")
})

test("multi-select file picker parsing returns every chosen path", () => {
  expect(parseFilePickerResult(3, "", "")).toEqual([])
  expect(parseFilePickerResult(0, "C:\\pics\\a.png\r\nC:\\pics\\b.jpg\r\n", "")).toEqual(["C:\\pics\\a.png", "C:\\pics\\b.jpg"])
  expect(parseFilePickerResult(0, "", "")).toEqual([])
  expect(() => parseFilePickerResult(1, "", "boom")).toThrow("file dialog failed: boom")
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
    expect(await pickNativeFiles()).toEqual(["selftest-ok"])
  } finally {
    delete process.env.OPENBUDDY_PICK_SELFTEST
  }
}, 30000)
