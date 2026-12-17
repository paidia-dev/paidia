/**
 * The controls that ask the language server (docs/plan.md D94, D130): Format, Rename and Code
 * actions. They load when a toolbar, a `<paidia-control>` or a `commandfor` button first names
 * one; a page that names none pays for the names only.
 *
 * A control here is not there when `disable` names it, the manifest says the package has no
 * server, or the server is up and cannot do it; until the server has answered it is there and cannot be pressed, so
 * that no control comes late and the toolbar keeps its line. A read-only editor refuses it.
 */
import type { EditorFeature } from "../../data/attributes.ts";
import type { MessageKey } from "../i18n.ts";
import type { Capabilities } from "../queries/capabilities.ts";
import type { Control } from "./control.ts";

function serverControl(
  name: EditorFeature,
  message: MessageKey,
  capability: keyof Capabilities,
  press: Control["press"],
): Control {
  return {
    name,
    messages: [message],
    state(s, t) {
      const server = s.state.server;
      if (s.disable?.includes(name)) return { label: "", hidden: true };
      if (server === "none" || server === "failed") return { label: "", hidden: true };
      if (server === "ready" && s.capabilities?.[capability] !== true)
        return { label: "", hidden: true };
      return { label: t(message), disabled: server !== "ready" || s.readOnly };
    },
    ...(press ? { press } : {}),
  };
}

export const format = serverControl("format", "format", "format", async (pg) => {
  await (await pg.feature("lsp")).format();
});

export const rename = serverControl("rename", "rename", "rename", async (pg) => {
  await (await pg.feature("lsp")).command("rename");
});

export const codeActions = serverControl(
  "code-actions",
  "codeActions",
  "codeActions",
  async (pg) => {
    await (await pg.feature("lsp")).command("code-actions");
  },
);
