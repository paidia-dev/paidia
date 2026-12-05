/**
 * Items a page holds, drawn as an output pane draws them (docs/plan.md D65,
 * D69): for a page that keeps outputs itself, such as a chat's tabs. Give a
 * `snapshot` (an `ItemsDetail` from `playground-items`, or a stored
 * `OutputSnapshot`; it is checked, and an invalid item is dropped) or plain
 * `items`; with neither, a bound `playground` and an `output`, it follows that
 * playground's output.
 *
 * Its buttons act only while the snapshot is live in the bound `playground`
 * (this model's own current snapshot of that output, from a run here, not
 * stale), and never with `readonly`; it turns them off itself otherwise. A
 * stored snapshot's `ref`s belong to another session, so it is never live.
 * Links to the editor work while a playground is bound. Drawing needs no
 * engine, no scope and no playground: the package whose grammar and renderers
 * draw it is the snapshot's `language`, else `language`.
 */
import { createEffect, createMemo, For, onSettled } from "solid-js";
import { isServer } from "@solidjs/web";
import type { MessageOverrides } from "../core/i18n.ts";
import type { Playground } from "../core/playground.ts";
import { type CatalogView, catalog as catalogOf } from "../kernel/index.ts";
import {
  applyItems,
  type Item,
  type ItemsDetail,
  type OutputSnapshot,
  validateItems,
  validateSnapshot,
} from "../protocol/index.ts";
import { ItemView } from "./items.tsx";
import { useCatalog } from "./language.ts";
import { linkerFor } from "./linker.ts";
import { createMessages, MessagesContext } from "./messages.ts";

export interface PlaygroundItemsProps {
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
  class?: string | undefined;
  /** The language of the items' own words (default: the enclosing playground's, else the page's). */
  lang?: string | undefined;
  /** Texts for these items only, over the page's catalogues (D81). */
  messages?: MessageOverrides | undefined;
  /** Called with the validated items' state, for the element's `empty` state. */
  onBound?: ((live: boolean) => void) | undefined;
}

/** The snapshot's items, checked: an invalid one is dropped. */
function checked(
  props: PlaygroundItemsProps,
  given: OutputSnapshot | ItemsDetail | undefined,
): { items: Item[]; snapshot?: OutputSnapshot } {
  if (given !== undefined) {
    const result = validateSnapshot(given);
    const snapshot = result.snapshot;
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

export function PlaygroundItems(props: PlaygroundItemsProps) {
  // With a playground and an output but no snapshot or items of its own, the playground's snapshot of that output.
  // A memo compared by value: the tracked playground notifies at every change, and the items must not redraw for it.
  const followed = createMemo(
    (): OutputSnapshot | undefined => {
      const pg = props.playground;
      const id = props.output;
      return props.snapshot === undefined && props.items === undefined && pg && id
        ? pg.output(id)
        : undefined;
    },
    { equals: (a, b) => JSON.stringify(a) === JSON.stringify(b) },
  );
  const snapshot = () => props.snapshot ?? followed();
  const content = createMemo(() => checked(props, snapshot()));
  // A memo: the tracked playground notifies at every change, and a new read of the same catalogue must not redraw the items.
  const catalog = createMemo((): CatalogView => props.playground?.catalog ?? catalogOf(props.base));
  const language = useCatalog(catalog, () => content().snapshot?.language ?? props.language);
  const live = createMemo(() => {
    const pg = props.playground;
    // A followed output is the playground's own current one: live while it has run and is not stale.
    if (props.snapshot === undefined && followed() !== undefined)
      return !!pg && !props.readonly && pg.isLive(props.output as string);
    const detail = snapshot();
    return !!pg && !props.readonly && !!detail && pg.isLive(detail);
  });
  createEffect(
    () => live(),
    (value) => props.onBound?.(value),
  );
  // One linker per playground: a new object at every read would re-run the items' link effects.
  const linker = createMemo(() => {
    const pg = props.playground;
    return pg ? linkerFor(pg, () => content().snapshot?.firstLine) : undefined;
  });
  const output = () => props.output ?? content().snapshot?.output;
  const { t, watch, attrs } = createMessages({
    inherit: true,
    lang: () => props.lang,
    overrides: () => props.messages,
    source: () => catalog(),
  });
  let root!: HTMLDivElement;
  onSettled(() => {
    if (!isServer) watch(root);
  });
  return (
    <MessagesContext value={t}>
    <div
      ref={root}
      class={["pg", "pg-items", { "pg-bare": props.chrome === "none" }, props.class]}
      part="root items"
      lang={attrs().lang}
      dir={attrs().dir}
    >
      <For each={content().items}>
        {(item) => {
          // One function per item: a new one at every read would redraw it.
          const act = (action: string, args?: unknown, event?: Event) =>
            void props.playground
              ?.act(output() as string, item.id as string, action, args, { by: event ?? "host" })
              .catch(() => {});
          return (
            <ItemView
              item={item}
              catalog={catalog()}
              language={language()}
              linker={linker()}
              {...(live() && output() && item.id ? { onAction: act } : {})}
            />
          );
        }}
      </For>
    </div>
    </MessagesContext>
  );
}
