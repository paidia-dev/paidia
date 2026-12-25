// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The files beside the code on `editor="plain"` and `"none"` (docs/plan.md D96, D164): a region
 * above the code (D140, `regions.ts`), CodeMirror draws them inside the editor instead. One row
 * holds a button per file, named by its path; a press shows that file's text below the row, read
 * only, and closes the one shown before (a second press closes it). Each button is a disclosure
 * (`aria-expanded`, `aria-controls`); the text is a group named by its button. A page without files
 * downloads none of it. The row's height is the base sheet's, which holds it from the first paint
 * (`data-held`), so nothing moves when it arrives; its look is in `files-region.css`.
 */
import { addDefaultSheet } from "../core/styles.ts";
import type { SiblingFile } from "../data/notes.ts";
import { codeText } from "../core/code-text.ts";
import { buttonNames, type Entry, h, keyedList, set, setText } from "./dom.ts";
import css from "./files-region.css?raw";
import type { RegionView } from "./regions.ts";

/** A file beside the code, as the snapshot gives it. */
type File = Readonly<SiblingFile>;

let nextId = 0;

export const view: RegionView<readonly File[]> = (host, ctx) => {
  addDefaultSheet(css);
  const uid = `pg-files${++nextId}`;
  const panelId = `${uid}-text`;
  const names = h("div", { class: "pg-files-names" });
  const text = h("pre", {
    class: "pg-file-text",
    part: "file-text",
    id: panelId,
    role: "group",
    hidden: true,
  });
  const group = h("div", { class: "pg-files", part: "files", role: "group" }, names, text);
  host.append(group);
  /** The file shown, by its path, and the files as last given. */
  let open: string | undefined;
  let files: readonly File[] = [];
  let count = 0;
  const buttons = new Map<string, HTMLButtonElement>();

  const show = () => {
    const file = files.find((f) => f.name === open);
    if (!file) open = undefined;
    for (const [name, button] of buttons) set(button, "aria-expanded", String(name === open));
    set(text, "hidden", file === undefined);
    set(text, "aria-labelledby", file && buttons.get(file.name)?.id);
    if (text.textContent !== (file?.text ?? ""))
      text.replaceChildren(...codeText(file?.text ?? ""));
  };
  const list = keyedList<File>(
    names,
    null,
    (file) => file.name,
    (first): Entry<File> => {
      const button = h("button", {
        type: "button",
        ...buttonNames("file"),
        id: `${uid}-${++count}`,
        "aria-controls": panelId,
        "aria-expanded": "false",
        onclick: () => {
          open = open === first.name ? undefined : first.name;
          show();
        },
      });
      setText(button, first.name);
      buttons.set(first.name, button);
      return {
        node: button,
        update() {},
        destroy: () => void buttons.delete(first.name),
      };
    },
  );

  return {
    update(given) {
      set(group, "aria-label", ctx.translator("filesLabel"));
      files = given ?? [];
      list.set(files);
      show();
    },
    destroy() {
      list.destroy();
      group.remove();
    },
  };
};
