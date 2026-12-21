import { describe, expect, it } from "vitest";
import { PAGE_KINDS } from "../../protocol/index.ts";
import { builtInView, ITEM_VIEWS, type ItemViewRow } from "./table.ts";

/** The table of item views (docs/plan.md D140): which row draws an item, if any. */
describe("the item views' table", () => {
  const item = (kind: string, data: unknown = {}) => ({ kind, data });

  it("has a row per kind the framework draws, none for text/html or a package's own kind", () => {
    // One row a kind, but for a row that takes some items of a kind the base draws (`when`).
    const kinds = ITEM_VIEWS.filter((row) => !row.when).map((row) => row.kind);
    expect(new Set(kinds).size).toBe(kinds.length);
    expect(builtInView(item("application/vnd.playground.table+json"))?.kind).toBe(
      "application/vnd.playground.table+json",
    );
    for (const kind of ["text/html", "application/vnd.acme.chart+json", "text/plain"])
      expect(builtInView(item(kind))).toBeUndefined();
  });

  it("draws every kind the page lists, and the page lists every kind it draws", () => {
    // The base draws text and ANSI; `text/html` is the built-in renderer's.
    const drawn = [...ITEM_VIEWS.map((row) => row.kind), "text/plain", "text/x-ansi", "text/html"];
    expect([...PAGE_KINDS].sort()).toEqual([...new Set(drawn)].sort());
  });

  it("takes a row only when its `when` holds", () => {
    const load = async () => () => ({ update() {}, destroy() {} });
    const rows: ItemViewRow[] = [
      { kind: "image/svg+xml", when: (i) => (i.data as { big?: boolean }).big === true, load },
      { kind: "image/svg+xml", load },
    ];
    expect(builtInView(item("image/svg+xml", { big: true }), rows)).toBe(rows[0]);
    expect(builtInView(item("image/svg+xml", {}), rows)).toBe(rows[1]);
  });

  it("draws goals, and text with tags, with views of their own; other text is the base's (D95)", () => {
    expect(builtInView(item("application/vnd.playground.goals+json"))?.kind).toBe(
      "application/vnd.playground.goals+json",
    );
    const tagged = { ...item("text/plain", "x y"), tags: [{ id: "t", from: 0, to: 1 }] };
    expect(builtInView(tagged)?.kind).toBe("text/plain");
    expect(builtInView({ ...tagged, tags: [] })).toBeUndefined();
  });
});
