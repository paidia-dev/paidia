// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Hosts a view the site wrote (docs/plan.md D124). The view's host is an element in the light
 * DOM of the pane's element, slotted into the pane where the item goes, so the site's own
 * stylesheet, and the framework component its wrapper mounts there, reach what the view draws.
 * The view gets a narrow context (the words, the links, the item's actions) and a frozen item
 * the kernel checked; never the catalogue, a renderer or the kernel's settings. What the view
 * throws is said in the console and never breaks the pane: a view that cannot be made is drawn
 * the built-in way.
 */
import { siteSettings } from "../../kernel/index.ts";
import type { Item, Schema } from "../../protocol/index.ts";
import { h } from "../dom.ts";
import type { ItemEnv } from "../item.ts";
import { FRAME_VIEW } from "./table.ts";
import type { ItemCtx, ItemView, SiteItemCtx } from "./types.ts";

let counter = 0;

type SiteView = (host: HTMLElement, item: Item, ctx: SiteItemCtx) => ItemView;

interface Registered {
  readonly schema: Schema<unknown>;
  readonly view: SiteView;
}

/**
 * A package's own kind, `application/vnd.<package>.<name>+json` (the protocol's `customKind`,
 * copied: this chunk stays out of the protocol's validators). `playground` is the framework's.
 */
const CUSTOM = /^application\/vnd\.[a-z][a-z0-9-]*\.[a-z][a-z0-9.-]*\+json$/;
const isCustom = (kind: string): boolean =>
  kind.length <= 128 && CUSTOM.test(kind) && !kind.startsWith("application/vnd.playground.");

const registry = new Map<string, Registered>();
let checked = 0;

/**
 * The views `defineItemView` was given, checked once each: one that is refused (a kind that is
 * built in, `text/html` or not a package's own, no schema, a second view of one kind) is said in
 * the console and left out.
 */
function register(): void {
  const specs = siteSettings.views;
  for (; checked < specs.length; checked++) {
    const spec = specs[checked] as Partial<{ kind: unknown; schema: unknown; view: unknown }>;
    const kind = spec?.kind;
    const bad = (what: string): void => console.error(`defineItemView: ${what}`);
    if (typeof kind !== "string" || !isCustom(kind))
      bad(
        `${JSON.stringify(kind)} is not a kind of your own (text/html and the framework's kinds are drawn by the framework): it looks like application/vnd.acme.chart+json`,
      );
    else if (typeof (spec.schema as Partial<Schema<unknown>> | null)?.check !== "function")
      bad(`${kind}: a schema is required: it checks the item's data before the view sees it`);
    else if (typeof spec.view !== "function")
      bad(`${kind}: view is a function: view(host, item, ctx)`);
    else if (registry.has(kind)) bad(`${JSON.stringify(kind)} has a view already`);
    else
      registry.set(kind, { schema: spec.schema as Schema<unknown>, view: spec.view as SiteView });
  }
}

const deepFreeze = <T>(value: T): T => {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    for (const inner of Object.values(value)) deepFreeze(inner);
    Object.freeze(value);
  }
  return value;
};

const warned = new Set<string>();

/**
 * The site's view for `item` and the item it may see, or nothing: the item is of no registered
 * kind, `owned` is false (foreign code or a foreign package), or its data fails the schema (said
 * once in the console per kind). The item is a frozen copy (D109 row 8, D115).
 */
export function gate(item: Item, owned: boolean): { view: SiteView; item: Item } | undefined {
  register();
  const found = registry.get(item.kind);
  if (!found || !owned || item.op === "clear") return undefined;
  const issues: { path: string; message: string }[] = [];
  try {
    if (!found.schema.check(item.data, "data", issues)) {
      if (!warned.has(item.kind)) {
        warned.add(item.kind);
        console.error(
          `defineItemView: an item of ${item.kind} does not fit its schema (${issues
            .slice(0, 3)
            .map((i) => `${i.path}: ${i.message}`)
            .join("; ")}): it is drawn the built-in way`,
        );
      }
      return undefined;
    }
  } catch {
    // A schema that throws (a tree nested too deeply) refuses the item.
    return undefined;
  }
  return { view: found.view, item: deepFreeze(structuredClone(item)) };
}

/** The site's view of `first`, mounted; nothing when the item is not the site's to draw. */
export async function mountSiteView(
  env: ItemEnv,
  body: HTMLElement,
  first: Item,
  ctx: ItemCtx,
): Promise<ItemView | undefined> {
  const owner = env.siteOwner();
  const site = owner && gate(first, true);
  if (!site) return undefined;
  const { view, item } = site;
  const name = `pg-site-${++counter}`;
  const light = h("div", { slot: name, "data-pg-item": item.kind });
  const narrow: SiteItemCtx = {
    get language() {
      return ctx.language;
    },
    get translator() {
      return ctx.translator;
    },
    get linker() {
      return ctx.linker;
    },
    get act() {
      return ctx.act;
    },
  };
  owner.append(light);
  body.replaceChildren(h("slot", { name }));
  let made: ItemView;
  try {
    made = view(light, item, narrow);
  } catch (error) {
    console.error(`the item view of ${item.kind} threw while it was made:`, error);
    light.remove();
    body.replaceChildren();
    return (await FRAME_VIEW.load())(body, item, ctx);
  }
  let gone = false;
  return {
    update(next) {
      if (gone) return;
      // The item is checked again, and one that no longer fits is not shown to the view.
      const seen = gate(next, !!env.siteOwner())?.item;
      if (!seen) return;
      try {
        made.update(seen);
      } catch (error) {
        console.error(`the item view of ${item.kind} threw in update():`, error);
      }
    },
    destroy() {
      if (gone) return;
      gone = true;
      try {
        made.destroy();
      } catch (error) {
        console.error(`the item view of ${item.kind} threw in destroy():`, error);
      }
      light.remove();
    },
  };
}
