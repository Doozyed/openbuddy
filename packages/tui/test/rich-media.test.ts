import { expect, test } from "bun:test"
import { resolveRichMedia } from "../src/config/flag"
import { createAppFixture } from "./fixture/app"
import { agent, model, session } from "./fixture/local"
import { directory, json } from "./fixture/tui-client"

test("rich media defaults on for OpenBuddy; explicit env/config values still win", () => {
  expect(resolveRichMedia({ enabled: false, source: "default" })).toBe(true)
  expect(resolveRichMedia({ enabled: true, source: "default" })).toBe(true)
  expect(resolveRichMedia({ enabled: false, source: "config" })).toBe(false)
  expect(resolveRichMedia({ enabled: true, source: "config" })).toBe(true)
  expect(resolveRichMedia({ enabled: false, source: "env" })).toBe(false)
  expect(resolveRichMedia({ enabled: true, source: "env" })).toBe(true)
})

test("/images toggles inline images off and back on in config", async () => {
  const sessionID = "ses_images_toggle"
  const setup = await createAppFixture({
    args: { sessionID },
    fetch: async (url) => {
      const location = { directory }
      if (url.pathname === "/api/agent") return json({ location, data: [agent("build")] })
      if (url.pathname === "/api/model") return json({ location, data: [model("Toggle Model")] })
      if (url.pathname === `/api/session/${sessionID}`) return json({ data: session(sessionID) })
      if (url.pathname.endsWith("/message") || url.pathname.endsWith("/inbox")) return json({ data: [], cursor: {} })
    },
  })
  try {
    await setup.ready
    await setup.waitForFrame((frame) => frame.includes("Toggle Model"))

    await setup.mockInput.typeText("/images")
    await setup.waitForFrame((frame) => frame.includes("Show or hide images in chat"))
    setup.mockInput.pressEnter()
    await setup.waitFor(() => setup.config().experimental?.rich_media === false)

    await setup.mockInput.typeText("/images")
    await setup.waitForFrame((frame) => frame.includes("Show or hide images in chat"))
    setup.mockInput.pressEnter()
    await setup.waitFor(() => setup.config().experimental?.rich_media === true)
  } finally {
    await setup[Symbol.asyncDispose]()
  }
})
