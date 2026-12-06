/**
 * The site's item views (docs/plan.md D124), registered from its own script by kind; none can
 * lower a sandbox switch, reach a port or a frame, or be named by content. A module of its own,
 * so that a page that registers none does not load it with `configure`.
 *
 * An item view draws one of the site's own kinds. The kernel is the gate between the item and the
 * view: the item's data is checked against the schema the site gave, the item is copied and frozen,
 * and an item from foreign code (a share link, another user's program) or a foreign package never
 * reaches the view (D109 row 8, D115). A refused item is drawn the built-in way.
 */
import type { Item, Schema } from "../protocol/index.ts";
import { setSiteItemGate } from "./config.ts";

/** A registered view, opaque to the kernel: the view package calls it. */
export interface SiteItemView {
  readonly kind: string;
  readonly schema: Schema<unknown>;
  readonly view: unknown;
}

const views = new Map<string, SiteItemView>();

/**
 * A package's own kind, `application/vnd.<package>.<name>+json` (the protocol's `customKind`,
 * copied: this module stays out of the protocol's validators). `playground` is the framework's.
 */
const CUSTOM = /^application\/vnd\.[a-z][a-z0-9-]*\.[a-z][a-z0-9.-]*\+json$/;
const isCustom = (kind: string): boolean =>
  kind.length <= 128 && CUSTOM.test(kind) && !kind.startsWith("application/vnd.playground.");

/**
 * Registers `view` for `kind`, checking its items with `schema`. A `TypeError` for a kind that is
 * built in, `text/html`, or not a package's own (`application/vnd.<package>.<name>+json`), for no
 * schema, and for a second view of one kind.
 */
export function defineItemKind(kind: string, schema: Schema<unknown>, view: unknown): void {
  const bad = (what: string): never => {
    throw new TypeError(`defineItemView: ${what}`);
  };
  if (typeof kind !== "string") bad("kind is a string");
  if (!isCustom(kind))
    bad(
      `${JSON.stringify(kind)} is not a kind of your own (text/html and the framework's kinds are drawn by the framework): it looks like application/vnd.acme.chart+json`,
    );
  if (
    typeof schema !== "object" ||
    schema === null ||
    typeof (schema as Partial<Schema<unknown>>).check !== "function"
  )
    bad("a schema is required: it checks the item's data before the view sees it");
  if (typeof view !== "function") bad("view is a function: view(host, item, ctx)");
  if (views.has(kind)) bad(`${JSON.stringify(kind)} has a view already`);
  views.set(kind, Object.freeze({ kind, schema, view }));
  setSiteItemGate(siteItemView);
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
 * kind, `owned` is false (foreign code or a foreign package), or its data fails the schema (said once
 * in the console per kind). The item is a frozen copy.
 */
export function siteItemView(
  item: Item,
  owned: boolean,
): { view: unknown; item: Item } | undefined {
  const found = views.get(item.kind);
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
