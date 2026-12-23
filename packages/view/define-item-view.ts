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
 * - Its own kinds only: `application/vnd.<package>.<name>+json`. A kind the framework draws
 *   (`application/vnd.playground.…`), any other name (`text/html`, a name without a package) are
 *   refused at the call, as is a second view of one kind, a missing schema or a view that is no
 *   function: a `TypeError` names the member.
 * - A schema is required. The framework checks every item's data against it and gives the view a
 *   frozen copy; an item that does not fit is drawn the built-in way, never by the view.
 * - Items from foreign code (a share link, another user's program) or from a foreign package
 *   never reach the view, and nor do items a page only holds in a snapshot.
 * - `host` is an element in the light DOM of the playground, slotted where the item goes, so the
 *   site's own stylesheet reaches it (a wrapper's `itemView(Component)` mounts a component there).
 *   Build nodes with `createElement` and `textContent` or the framework's own rendering; the
 *   framework offers no way to write markup (`toNodes` is the kernel's).
 * - `ctx` has the language id, the translator, the links to the document, the item's output and
 *   actions, and `feature(name)`: the frozen API of a feature the playground installed, as a
 *   built-in view has it (`ctx.feature("steps")?.inspect(ctx.output, item.id, tag)`); not the
 *   package index, a renderer, a port or a setting, and no way to lower a sandbox switch.
 */
import type { Item, Schema } from "../protocol/index.ts";
import { FRAMEWORK_KIND_PREFIX, VENDOR_KIND, MAX_VENDOR_KIND_LENGTH } from "../protocol/kinds.ts";
import { freeze, own } from "../protocol/freeze.ts";
import { formatIssues, type Issue, object, refine, string, unknown } from "../protocol/schema.ts";
import type { ItemView, SiteItemCtx } from "./items/types.ts";
import { type SiteViewSpec, views } from "./site-views.ts";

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
  /** Checks the item's data (`schema` of `@paidia/core/items`); required. */
  schema: Schema<T>;
  /** Draws the item into `host`. */
  view(host: HTMLElement, item: SiteItem<T>, ctx: SiteItemCtx): SiteItemViewHandle<T>;
}

const func = (what: string) =>
  refine(unknown(), (value) => (typeof value === "function" ? undefined : `expected ${what}`));

/** A spec: a kind of the site's own that has no view yet, a schema, a view; no other member. */
const specSchema = object(
  {
    kind: refine(string(), (kind) =>
      kind.startsWith(FRAMEWORK_KIND_PREFIX)
        ? `${JSON.stringify(kind)} is drawn by the framework: a site's view draws a kind of its own, like application/vnd.acme.chart+json`
        : !VENDOR_KIND.test(kind) || kind.length > MAX_VENDOR_KIND_LENGTH
          ? `${JSON.stringify(kind)} is not a kind of your own: it looks like application/vnd.acme.chart+json`
          : views.has(kind)
            ? `${JSON.stringify(kind)} has a view already`
            : undefined,
    ),
    schema: refine(unknown(), (value) =>
      typeof (value as Partial<Schema<unknown>> | null)?.check === "function"
        ? undefined
        : "expected a schema of `@paidia/core/items`: it checks the item's data before the view sees it",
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
  views.set(copy.kind, freeze(copy) as SiteViewSpec);
};

export type { ItemView, SiteItemCtx };
