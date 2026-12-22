// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `<paidia-items>`'s view: items a page holds, drawn as an output pane draws them
 * (docs/plan.md D65, D69, D126), for a page that keeps outputs itself, such as a chat's tabs.
 * Given a `snapshot` (an `ItemsDetail` from `playground-items`, or a stored `OutputSnapshot`; it
 * is checked, and an invalid item is dropped) or plain `items`; with neither, a bound
 * `playground` and an `output`, it follows that playground's output.
 *
 * Its buttons act only while the snapshot is live in the bound `playground` (this model's own
 * current snapshot of that output, from a run here, not stale), and never with `readonly`; it
 * turns them off itself otherwise. A stored snapshot's `ref`s belong to another session, so it
 * is never live. Links to the editor work while a playground is bound. Drawing needs no engine,
 * no scope and no playground: the package whose grammar and renderers draw it is the snapshot's
 * `language`, else `language`.
 */
import type { Playground } from "../core/facade.ts";
import type { MessageOverrides } from "../core/i18n.ts";
import { type CatalogView, catalog as catalogOf } from "../kernel/index.ts";
import { type ItemsDetail, type OutputSnapshot, validateSnapshot } from "../data/snapshot.ts";
import { applyItems, type Item, validateItems } from "../protocol/index.ts";
import { h, keyedList, set } from "./dom.ts";
import { createItemEntry, type ItemEnv } from "./item.ts";
import { type Linker, linkerFor } from "./linker.ts";
import { createViewMessages } from "./messages.ts";

export interface ItemsViewProps {
  snapshot?: OutputSnapshot | ItemsDetail | undefined;
  /** Plain items, when there is no snapshot. */
  items?: readonly unknown[] | undefined;
  /** The playground whose editor the items link to and whose runs their buttons act on. */
  playground?: Playground | undefined;
  /** The output the buttons act on (default: the snapshot's). */
  output?: string | undefined;
  readonly?: boolean | undefined;
  /** The package whose renderers draw the items, when the snapshot names none. */
  language?: string | undefined;
  base?: string | undefined;
  chrome?: "full" | "none" | undefined;
  /** The element that holds the view: a view the site wrote gets its host in its light DOM (D124). */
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

/** The snapshot's items, checked: an invalid one is dropped. */
function checked(
  props: ItemsViewProps,
  given: OutputSnapshot | ItemsDetail | undefined,
): { items: Item[]; snapshot?: OutputSnapshot } {
  if (given !== undefined) {
    const snapshot = validateSnapshot(given).snapshot;
    return snapshot ? { items: applyItems([], snapshot.items), snapshot } : { items: [] };
  }
  const plain = Array.isArray(props.items) ? props.items : [];
  // `svg` is what `playground-items` once added to a graph item; the item is the rest.
  const cleaned = plain.map((v) => {
    if (v === null || typeof v !== "object") return v;
    const { svg: _svg, ...rest } = v as Record<string, unknown>;
    return rest;
  });
  return { items: applyItems([], validateItems(cleaned).items) };
}

export function mountItems(
  container: HTMLElement,
  initial: ItemsViewProps,
  onChange: () => void,
): ItemsView {
  let props = initial;
  let live = false;
  let content: { items: Item[]; snapshot?: OutputSnapshot } = { items: [] };
  let checkedFrom: { snapshot: unknown; items: unknown; key: string } | undefined;
  let linker: Linker | undefined;
  let linkerFor_: { pg: Playground; linker: Linker } | undefined;
  /** The items are the bound playground's own output, not a snapshot or items the page gave. */
  let ownOutput = false;
  const messages = createViewMessages();
  const root = h("div", { part: "root items" });
  const catalog = (): CatalogView => props.playground?.catalog ?? catalogOf(props.base);
  const output = () => props.output ?? content.snapshot?.output;
  // A snapshot the page holds may come from anywhere; only what the bound playground produced
  // and still follows is its own, and foreign code's stays foreign (D115).
  const foreign = () =>
    !(ownOutput && props.playground && !props.playground.foreign && !content.snapshot?.foreign);
  const env: ItemEnv = {
    catalog,
    language: () => content.snapshot?.language ?? props.language,
    foreign,
    translator: () => messages.translator(),
    linker: () => linker,
    output,
    title: () =>
      ownOutput ? props.playground?.outputs.find((o) => o.id === output())?.title : undefined,
    items: () => content.items,
    live: (item) => live && !!output() && !!item.id,
    act: (item, action, args, event) =>
      void props.playground
        ?.act(output() as string, item.id as string, action, args, { by: event ?? "host" })
        .catch(() => {}),
    // Only what the bound playground produced and still follows: a snapshot the page holds
    // (a store, a share) may come from anywhere, so no view of the site's draws it (D124).
    siteOwner: () => (foreign() ? undefined : props.owner),
    // Only for what the bound playground produced and still follows.
    playground: () => (ownOutput ? props.playground : undefined),
  };
  const items = keyedList<Item>(
    root,
    null,
    (item, index) => item.id ?? `#${index}`,
    (item) => createItemEntry(env, item),
  );

  function update(next: ItemsViewProps): void {
    props = next;
    const pg = props.playground;
    const id = props.output;
    // With a playground and an output but no snapshot or items of its own, the playground's
    // snapshot of that output.
    const followed =
      props.snapshot === undefined && props.items === undefined && pg && id
        ? pg.output(id)
        : undefined;
    const given = props.snapshot ?? followed;
    ownOutput = followed !== undefined;
    // Drawn again only when the input changed: a followed snapshot is new at each change of the model.
    const key = given === followed && followed ? JSON.stringify(followed) : "";
    if (
      !checkedFrom ||
      checkedFrom.snapshot !== (given === followed ? undefined : given) ||
      checkedFrom.items !== props.items ||
      checkedFrom.key !== key
    ) {
      checkedFrom = { snapshot: given === followed ? undefined : given, items: props.items, key };
      content = checked(props, given);
    }
    if (pg) {
      if (linkerFor_?.pg !== pg)
        linkerFor_ = {
          pg,
          linker: linkerFor(pg, () => content.snapshot?.firstLine),
        };
      linker = linkerFor_.linker;
    } else linker = undefined;
    messages.configure({ overrides: props.messages, source: catalog() });
    let now: boolean;
    // A followed output is the playground's own current one: live while it has run and is not stale.
    if (props.snapshot === undefined && followed !== undefined)
      now = !!pg && !props.readonly && pg.isLive(id as string);
    else now = !!pg && !props.readonly && !!given && pg.isLive(given);
    const changed = now !== live;
    live = now;
    set(root, "class", props.chrome === "none" ? "pg pg-items pg-bare" : "pg pg-items");
    const spoken = messages.attrs();
    set(root, "lang", spoken.lang);
    set(root, "dir", spoken.dir);
    items.set(content.items);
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
      offMessages();
      messages.destroy();
      items.destroy();
      container.replaceChildren();
    },
  };
}
