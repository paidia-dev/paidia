// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What `<paidia-output>` shows of `items` or a `snapshot` the page gives it (docs/plan.md D65, D126,
 * D191), drawn as an output pane draws them, for a page that keeps outputs itself, such as a chat's.
 * A `snapshot` is an `ItemsDetail` from `playground-items`, or a stored `OutputSnapshot`; it is
 * checked, and an invalid item is dropped. A chunk of its own.
 *
 * Its buttons act only while the snapshot is live in the bound `playground` (this model's own
 * current snapshot of that output, from a run here, not stale); it turns them off itself
 * otherwise. A stored snapshot's `ref`s belong to another session, so it
 * is never live. Links to the editor work while a playground is bound. Drawing needs no engine,
 * no scope and no playground: the package whose grammar and renderers draw it is the snapshot's
 * `language`, else `language`.
 */
import type { PlaygroundModel } from "../core/facade.ts";
import type { MessageOverrides } from "../core/i18n.ts";
import { hearPresses, type PackageIndex, packageIndex } from "../kernel/index.ts";
import { type ItemsDetail, type OutputSnapshot, validateSnapshot } from "../data/snapshot.ts";
import { applyItems, type Item, type PartView, validateItems } from "../protocol/index.ts";
import { h, keyedList, set, stopWhileScrolling } from "./dom.ts";
import { createItemEntry, type ItemEnv } from "./item.ts";
import { drawItems } from "./item-actions.ts";
import { type Linker, linkerFor } from "./linker.ts";
import { createViewMessages } from "./messages.ts";

export interface ItemsViewProps {
  snapshot?: OutputSnapshot | ItemsDetail | undefined;
  /** Plain items, when there is no snapshot. */
  items?: readonly unknown[] | undefined;
  /** The playground whose editor the items link to and whose runs their buttons act on. */
  playground?: PlaygroundModel | undefined;
  /** The output the buttons act on (default: the snapshot's). */
  output?: string | undefined;
  /** The package whose renderers draw the items, when the snapshot names none. */
  language?: string | undefined;
  base?: string | undefined;
  chrome?: "full" | "none" | undefined;
  /** How they are drawn, if in another way than usual (`view` of the element, D269). */
  view?: PartView | undefined;
  /**
   * The element whose light DOM the site's own item views draw in (D124), when the page said that these
   * items are the site's (D225): the caller passes it for no foreign one. Without it no such view draws.
   */
  owner?: HTMLElement | undefined;
  /** Texts for these items only, over the page's catalogues (D81). */
  messages?: MessageOverrides | undefined;
}

export interface ItemsView {
  /** Draws again from these props. */
  update(props: ItemsViewProps): void;
  /** Whether the buttons work now. */
  readonly live: boolean;
  destroy(): void;
}

/** The items given, checked: an invalid one is dropped. */
function checked(props: ItemsViewProps): { items: Item[]; snapshot?: OutputSnapshot } {
  if (props.snapshot !== undefined) {
    const snapshot = validateSnapshot(props.snapshot).snapshot;
    return snapshot ? { items: applyItems([], snapshot.items), snapshot } : { items: [] };
  }
  const plain = Array.isArray(props.items) ? props.items : [];
  return { items: applyItems([], validateItems(plain).items) };
}

export function mountItems(
  container: HTMLElement,
  initial: ItemsViewProps,
  onChange: () => void,
): ItemsView {
  // A file to save or a sound among them waits for the reader's press, and no playground may have started the kernel.
  hearPresses();
  let props = initial;
  let live = false;
  let content: { items: Item[]; snapshot?: OutputSnapshot } = { items: [] };
  let checkedFrom: { snapshot: unknown; items: unknown } | undefined;
  let linker: Linker | undefined;
  let linkerFor_: { pg: PlaygroundModel; linker: Linker } | undefined;
  const messages = createViewMessages();
  const pane = h("div", { part: "output", role: "group" });
  const root = h("div", { class: "pg pg-pane", part: "root" }, pane);
  const packages = (): PackageIndex => props.playground?.packages ?? packageIndex(props.base);
  const output = () => props.output ?? content.snapshot?.output;
  const env: ItemEnv = {
    packages,
    language: () => content.snapshot?.language ?? props.language,
    // What the page holds (a store's, a share's) may come from anywhere: no view of the site's draws
    // it (D115, D124) unless the page said that it is its own, and that opens nothing else (D225).
    foreign: () => true,
    siteOwner: () => props.owner,
    playground: () => undefined,
    translator: () => messages.translator(),
    linker: () => linker,
    output,
    title: () => undefined,
    items: () => content.items,
    get view() {
      return props.view;
    },
    live: (item) => live && !!output() && !!item.id,
    act: (item, action, args, event) =>
      void props.playground
        ?.act({
          output: output() as string,
          item: item.id as string,
          action,
          args,
          by: event ?? "site",
        })
        .catch(() => {}),
  };
  const items = keyedList<Item>(
    pane,
    null,
    (item, index) => item.id ?? `#${index}`,
    (item) => createItemEntry(env, item),
  );

  const scrolling = stopWhileScrolling(pane);

  function update(next: ItemsViewProps): void {
    // Which view draws an item is settled when it is drawn: each is drawn anew.
    if (next.owner !== props.owner || next.view !== props.view) items.set([]);
    props = next;
    const pg = props.playground;
    const { snapshot, items: plain } = props;
    // Checked again only when the page gave others: this is called at each change of the model.
    if (!checkedFrom || checkedFrom.snapshot !== snapshot || checkedFrom.items !== plain) {
      checkedFrom = { snapshot, items: plain };
      content = checked(props);
    }
    if (pg) {
      if (linkerFor_?.pg !== pg)
        linkerFor_ = {
          pg,
          linker: linkerFor(pg, () => content.snapshot?.firstLine),
        };
      linker = linkerFor_.linker;
    } else linker = undefined;
    messages.configure({ overrides: props.messages, source: packages() });
    const now = !!pg && !!snapshot && pg.isCurrent(snapshot);
    const changed = now !== live;
    live = now;
    set(pane, "class", props.chrome === "none" ? "pg-output pg-bare" : "pg-output");
    const spoken = messages.attrs();
    set(root, "lang", spoken.lang);
    set(root, "dir", spoken.dir);
    drawItems(pane, pg, () => items.set(content.items));
    scrolling.look();
    if (changed) onChange();
  }

  container.replaceChildren(root);
  messages.watch(root);
  const offMessages = messages.subscribe(() => update(props));
  update(initial);
  return {
    update,
    get live() {
      return live;
    },
    destroy() {
      scrolling.stop();
      offMessages();
      messages.destroy();
      items.destroy();
      container.replaceChildren();
    },
  };
}
