// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * A file the program hands the reader (docs/protocol.md §5.3, docs/plan.md D194): its name, cleaned,
 * its size and a Download button. The page decodes the file at the reader's press and gives it to the
 * browser to save (`core/save.ts`); nothing of it is opened or drawn. Where the program may be a
 * stranger's (D115), a sentence says that the file comes from it.
 */
import { addDefaultSheet } from "../../core/styles.ts";
import { saveFile } from "../../core/save.ts";
import { bytesOf } from "../../data/base64.ts";
import { fileName } from "../../data/file-name.ts";
import type { KindData } from "../../protocol/index.ts";
import { h, set, setText } from "../dom.ts";
import type { ItemViewFactory } from "./types.ts";
import css from "./view-file.css?raw";

type FileData = KindData<"application/vnd.playground.file+json">;

/** How many bytes a text in base64 stands for. */
const sizeOf = (base64: string) =>
  (base64.length / 4) * 3 - (base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0);

const view: ItemViewFactory = (host, first, ctx) => {
  addDefaultSheet(css);
  let file = first.data as FileData;
  const name = h("bdi", {});
  const size = h("span", { class: "pg-file-size" });
  const save = h("button", {
    type: "button",
    class: "pg-action",
    part: "action",
    onclick: (event: MouseEvent) => {
      // A press the page's rule refuses, or a browser that holds no more: the reader still has the button.
      void saveFile(event, () => ({ name: file.name, data: bytesOf(file.base64) })).catch(() => {});
    },
  });
  const origin = h("p", { class: "pg-note-line" });
  const box = h("div", { class: "pg-item pg-item-file", part: "item-file" }, name, size, save);
  host.replaceChildren(box);
  return {
    update(item) {
      file = item.data as FileData;
      const t = ctx.translator();
      const named = fileName(file.name);
      setText(name, named);
      setText(size, t.bytes(sizeOf(file.base64)));
      setText(save, t("download"));
      // One of several such buttons: its name says which file.
      set(save, "aria-label", `${t("download")} ${named}`);
      if (ctx.foreign) {
        setText(origin, t("fileFromOutside"));
        if (!origin.parentNode) box.append(origin);
      } else origin.remove();
    },
    destroy: () => box.remove(),
  };
};

export default view;
