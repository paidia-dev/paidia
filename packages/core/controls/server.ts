/**
 * The controls that ask the language server (docs/plan.md D94, D130): Format, Rename and Code
 * actions. They load when a toolbar, a `<paidia-control>` or a `commandfor` button first names
 * one; a page that names none pays for the names only.
 *
 * A control here is not there when `disable` names it, the manifest says the package has no
 * server, or the server is up and cannot do it. Until the engine runs it is there and cannot be
 * pressed, so that no control comes late and the toolbar keeps its line. From then on a press starts
 * a server that waits for the reader, and waits for it (D178); not one that waits for their consent
 * to the site's remote (D125). A read-only editor refuses it.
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
      const { engine, remote } = s.state;
      const comes = engine === "ready" && remote?.status !== "consent";
      return { label: t(message), disabled: !(comes || server === "ready") || s.readOnly };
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
