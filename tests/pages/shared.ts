/**
 * The page of `tests/shared.spec.ts` (docs/plan.md D192): playgrounds whose code is a text of a
 * Yjs document, with another person's document at the other end of a wire. `shared.html`'s only
 * script. It is bundled from the sources with the CodeMirror and the Yjs a site would have, one
 * copy of each.
 */
import { EditorState } from "@codemirror/state";
import { type EditorView, keymap, showPanel } from "@codemirror/view";
import { yCollab } from "y-codemirror.next";
import * as Y from "yjs";
import {
  configure,
  createPlayground,
  type PlaygroundModel,
  type PlaygroundOptions,
} from "../../packages/core/index.ts";
import { bindShared } from "../../packages/core/shared.ts";
import { mountPlayground } from "../../packages/view/playground.ts";

configure({ base: "/" });

/** A Yjs document each for this reader and for somebody else; what one changes reaches the other in a later task. */
function pair(code: string): { ours: Y.Doc; theirs: Y.Doc } {
  const ours = new Y.Doc();
  const theirs = new Y.Doc();
  ours.getText("code").insert(0, code);
  Y.applyUpdate(theirs, Y.encodeStateAsUpdate(ours));
  for (const [from, to] of [
    [ours, theirs],
    [theirs, ours],
  ] as const)
    from.on("update", (update: Uint8Array, origin: unknown) => {
      if (origin !== "wire") setTimeout(() => Y.applyUpdate(to, update, "wire"));
    });
  return { ours, theirs };
}

/**
 * What a site's own extension does to the code without saying whose edit it is (CodeMirror's
 * `userEvent`): on a key, on a button and a field in a panel, and by itself, on a timer, there in
 * one update with a change that does say so.
 */
const extension = [
  EditorState.languageData.of(() => [{ commentTokens: { line: "//" } }]),
  keymap.of([
    {
      key: "Mod-Alt-j",
      run: (view) => {
        append(view, " key");
        return true;
      },
    },
    {
      key: "Mod-Alt-k",
      run: (view) => {
        setTimeout(() => {
          const { state } = view;
          const typed = state.update({
            changes: { from: state.doc.length, insert: " typed" },
            userEvent: "input.type",
          });
          const later = typed.state.update({
            changes: { from: typed.state.doc.length, insert: " later" },
          });
          view.dispatch([typed, later]);
        });
        return true;
      },
    },
  ]),
  showPanel.of((view) => {
    const dom = document.createElement("div");
    const button = document.createElement("button");
    button.className = "site-button";
    button.textContent = "Append";
    button.addEventListener("click", () => append(view, " press"));
    const field = document.createElement("input");
    field.className = "site-field";
    field.setAttribute("aria-label", "Append");
    field.addEventListener("change", () => append(view, ` ${field.value}`));
    dom.append(button, field);
    return { dom };
  }),
];

const append = (view: EditorView, insert: string) =>
  view.dispatch({ changes: { from: view.state.doc.length, insert } });

const made = new Map<string, { pg: PlaygroundModel; theirs: Y.Doc; ran: string[] }>();

/** Draws a playground in `#<id>`; `theirs` is the document that `write()` writes in. */
async function draw(
  id: string,
  theirs: Y.Doc,
  options: Omit<PlaygroundOptions, "language">,
): Promise<PlaygroundModel> {
  const pg = createPlayground({ language: "echo", ...options });
  const element = document.createElement("div");
  element.id = id;
  document.querySelector("main")?.append(element);
  const ran: string[] = [];
  pg.addEventListener("playground-items", (event) => {
    if (event.detail.final) ran.push(`${event.detail.output}: ${event.detail.code}`);
  });
  made.set(id, { pg, theirs, ran });
  mountPlayground(element, pg, {});
  await pg.ready;
  return pg;
}

function get(id: string) {
  const found = made.get(id);
  if (!found) throw new Error(`no playground ${id}`);
  return found;
}

const shared = {
  /** A playground `#<id>`: its editor bound to a shared text by `yCollab`, or with a site's own extension. */
  async make(id: string, code: string, how: "yCollab" | "extension") {
    const { ours, theirs } = pair(code);
    await draw(id, theirs, {
      code,
      live: "all",
      editorExtensions: how === "yCollab" ? [yCollab(ours.getText("code"), null)] : extension,
    });
  },
  /** Two people's playgrounds, `#<ours>` and `#<theirs>`, each bound to its own copy of one document. */
  async bind(ours: string, theirs: string, code: string) {
    const docs = pair(code);
    for (const [id, doc] of [
      [ours, docs.ours],
      [theirs, docs.theirs],
    ] as const) {
      const pg = await draw(id, doc, { code });
      bindShared(pg, { code: doc.getText("code"), outputs: doc.getMap("outputs") });
    }
  },
  /** Somebody else writes `text` at the end. */
  write(id: string, text: string) {
    const code = get(id).theirs.getText("code");
    code.insert(code.length, text);
  },
  /** Whose the code is, and the code. */
  now: (id: string) => `${get(id).pg.provenance}: ${get(id).pg.code}`,
  /** The outputs that ran, each with the code it ran on. */
  ran: (id: string) => [...get(id).ran],
  /** What the site's own `run()` comes to: no reader pressed anything. */
  run: (id: string) =>
    get(id)
      .pg.run("run")
      .then(
        () => "ran",
        (error: { code?: string }) => error.code ?? String(error),
      ),
};

Object.assign(window, { shared });
export type Shared = typeof shared;
