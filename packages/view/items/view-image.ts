// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * An image of pixels (docs/protocol.md §5.3, docs/plan.md D168): an `<img>` from a `blob:` URL of
 * the item's own bytes, named by its `alt`. The page fetches nothing for it. Its box is the item's
 * `width` and `height`, else the size in the file's header, held before the browser has decoded it.
 *
 * An image that does not decode is its `alt` as text. So is one the page does not give the browser
 * (`data/images.ts`): a file whose size it cannot read, and one with too many pixels, with a
 * sentence that says so. One wider than its place has a button for its full size (D236).
 */
import { addDefaultSheet } from "../../core/styles.ts";
import { bytesOf } from "../../data/base64.ts";
import { type ImageSize, isImage, planImages } from "../../data/images.ts";
import { h, set, setText } from "../dom.ts";
import { fullSize } from "./full-size.ts";
import type { ItemViewFactory } from "./types.ts";
import css from "./view-image.css?raw";

const view: ItemViewFactory = (host, first, ctx) => {
  addDefaultSheet(css);
  const attrs = { class: "pg-item pg-item-image", part: "item-image" };
  const text = h("p", attrs);
  const note = h("p", { class: "pg-note-line", part: "item-image" });
  /** The file the image shows, and its URL: none while it shows none. */
  let shown = "";
  let url = "";
  let loaded = false;
  /** The box is the file's own, not the item's: a file the browser turns (by its metadata) has another. */
  let own = false;
  let latest = first;

  const img = h("img", {
    ...attrs,
    decoding: "async",
    // An event can come after its file was replaced, or the whole view: with no URL it says nothing,
    // a load of another file neither, and what a late error did goes when the new file has loaded.
    onload: () => {
      if (!url || img.currentSrc !== url) return;
      loaded = true;
      if (own) box({ width: img.naturalWidth, height: img.naturalHeight });
      place();
    },
    onerror: () => {
      if (url) describe();
    },
  });
  const size = fullSize(img, ctx);
  const placed = () => size.nodes[1].parentNode === host;
  const place = () => {
    if (!placed()) host.replaceChildren(...size.nodes);
  };
  /** The attributes give the proportions only until a file has loaded. */
  const box = ({ width, height }: ImageSize) => {
    set(img, "width", width);
    set(img, "height", height);
    img.style.aspectRatio = `${width} / ${height}`;
    size.wide(width);
    size.areas(latest, [0, 0, width, height]);
  };
  /** The image as text; nothing for an empty `alt`. */
  const describe = (...more: Node[]) =>
    host.replaceChildren(...(text.textContent ? [text] : []), ...more);
  const release = () => {
    URL.revokeObjectURL(url);
    url = shown = "";
    loaded = false;
  };

  return {
    update(item) {
      if (!isImage(item)) return;
      latest = item;
      const { base64, alt, width, height } = item.data;
      for (const says of [img, text]) set(says, "lang", item.lang);
      set(img, "alt", alt);
      setText(text, alt);
      size.say(ctx.translator(), item);
      const plan = planImages(ctx.items).get(item);
      if (!plan?.fits) {
        release();
        img.removeAttribute("src");
        if (plan?.size) {
          setText(note, ctx.translator()("imageTooLarge"));
          describe(note);
        } else describe();
        return;
      }
      own = width === undefined || height === undefined;
      if (width !== undefined && height !== undefined) box({ width, height });
      else if (base64 === shown && loaded)
        box({ width: img.naturalWidth, height: img.naturalHeight });
      else box(plan.size);
      if (base64 === shown) {
        if (!placed()) describe();
        return;
      }
      release();
      shown = base64;
      // The item was checked where it arrived, so `base64` is what `atob` takes.
      url = URL.createObjectURL(new Blob([bytesOf(base64)], { type: item.kind }));
      img.src = url;
      place();
    },
    destroy() {
      release();
      size.stop();
    },
  };
};

export default view;
