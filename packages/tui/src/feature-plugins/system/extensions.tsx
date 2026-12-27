import { Plugin } from "@opencode/plugin/tui"
import { DialogExtensions } from "../../component/dialog-extensions"

const id = "opencode.extensions"

function Commands(props: { context: Plugin.Context }) {
  props.context.keymap.layer(() => ({
    mode: "global",
    commands: [
      {
        id: "extensions.list",
        title: "OpenChamber extensions",
        group: "System",
        slash: { name: "extensions" },
        palette: true,
        run() {
          props.context.ui.dialog.show(() => <DialogExtensions context={props.context} />)
        },
      },
    ],
  }))
  return null
}

export default Plugin.define({
  id,
  setup(context) {
    context.ui.slot({ append: "app", render: () => <Commands context={context} /> })
  },
})
