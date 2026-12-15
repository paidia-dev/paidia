// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `defineItemView` (docs/plan.md D124): the site draws one of its own item kinds itself, in the
 * page, on the contract the framework's own views use (D126): `view(host, item, ctx)` draws
 * `item` into `host` and returns `{ update(item), destroy() }`.
 *
 *   defineItemView({
 *     kind: "application/vnd.acme.chart+json",
 *     schema: schema.object({ points: schema.array(schema.number()) }),
 *     view(host, item, ctx) {
 *       const chart = drawChart(host, item.data.points);
 *       return { update: (next) => chart.set(next.data.points), destroy: () => chart.remove() };
 *     },
 *   });
 *
 * What the site's view gets, and what it never gets:
 *
 * - Its own kinds only: `application/vnd.<package>.<name>+json`. A kind the framework draws,
 *   `text/html` and a name without a package are refused at the call, as is a second view of one
 *   kind, a missing schema or a view that is no function: a `TypeError` names the member.
 * - A schema is required. The framework checks every item's data against it and gives the view a
 *   frozen copy; an item that does not fit is drawn the built-in way, never by the view.
 * - Items from foreign code (a share link, another user's program) or from a foreign package
 *   never reach the view, and nor do items a page only holds in a snapshot.
 * - `host` is an element in the light DOM of the playground, slotted where the item goes, so the
 *   site's own stylesheet reaches it (a wrapper's `itemView(Component)` mounts a component there).
 *   Build nodes with `createElement` and `textContent` or the framework's own rendering; the
 *   framework offers no way to write markup (`toNodes` is the kernel's).
 * - `ctx` has the language id, the translator, the links to the document and the item's actions;
 *   not the catalogue, a renderer, a port or a setting, and no way to lower a sandbox switch.
 */
import { siteSettings } from "../kernel/index.ts";
import { customKind, type Item, KINDS, type Schema } from "../protocol/index.ts";
import { freeze, own } from "../protocol/freeze.ts";
import { formatIssues, type Issue, object, refine, string, unknown } from "../protocol/schema.ts";
import type { ItemView, SiteItemCtx } from "./items/types.ts";

/** An item the view is given: frozen, its `data` as the schema says. */
export type SiteItem<T> = Readonly<Omit<Item, "data">> & { readonly data: Readonly<T> };

/** What a view gives back: it keeps the host current and cleans it up. */
export interface SiteItemViewHandle<T> extends Omit<ItemView, "update"> {
  /** The item changed, or something in `ctx` did: set only what differs. The item is frozen. */
  update(item: SiteItem<T>): void;
}

export interface ItemViewSpec<T> {
  /** `application/vnd.<package>.<name>+json`. */
  kind: string;
  /** Checks the item's data (`schema` of `paidia/items`); required. */
  schema: Schema<T>;
  /** Draws the item into `host`. */
  view(host: HTMLElement, item: SiteItem<T>, ctx: SiteItemCtx): SiteItemViewHandle<T>;
}

/** The kinds that have a view: the framework's own (`text/html` too) and each one defined here. */
const defined = new Set<string>(Object.keys(KINDS));

const func = (what: string) =>
  refine(unknown(), (value) => (typeof value === "function" ? undefined : `expected ${what}`));

/** A spec: a kind of the site's own that has no view yet, a schema, a view; no other member. */
const specSchema = object(
  {
    kind: refine(string(), (kind) =>
      Object.hasOwn(KINDS, kind) || kind.startsWith("application/vnd.playground.")
        ? `${JSON.stringify(kind)} is drawn by the framework: a site's view draws a kind of its own, like application/vnd.acme.chart+json`
        : !customKind.check(kind, "", [])
          ? `${JSON.stringify(kind)} is not a kind of your own: it looks like application/vnd.acme.chart+json`
          : defined.has(kind)
            ? `${JSON.stringify(kind)} has a view already`
            : undefined,
    ),
    schema: refine(unknown(), (value) =>
      typeof (value as Partial<Schema<unknown>> | null)?.check === "function"
        ? undefined
        : "expected a schema of `paidia/items`: it checks the item's data before the view sees it",
    ),
    view: func("a function, view(host, item, ctx)"),
  },
  { strict: true },
);

/**
 * Registers a view for a kind of the site's own. The spec is a plain object; its members are read
 * once, checked and kept in a frozen copy. A wrong member throws a `TypeError` that names it: a
 * kind that is built in, `text/html` or not a package's own, a second view of one kind, no
 * schema, a view that is no function.
 */
export const defineItemView = <T>(spec: ItemViewSpec<T>): void => {
  const prototype: unknown =
    typeof spec === "object" && spec !== null ? Object.getPrototypeOf(spec) : undefined;
  if (prototype !== Object.prototype && prototype !== null)
    throw new TypeError("defineItemView(): expected a plain object, { kind, schema, view }");
  const copy = own(spec);
  const issues: Issue[] = [];
  if (!specSchema.check(copy, "", issues))
    throw new TypeError(`defineItemView(): ${formatIssues(issues)}`);
  defined.add(copy.kind);
  siteSettings.views.push(freeze(copy));
};

export type { ItemView, SiteItemCtx };
