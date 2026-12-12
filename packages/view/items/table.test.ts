import { describe, expect, it } from "vitest";
import { builtInView, ITEM_VIEWS, type ItemViewRow } from "./table.ts";

/** The table of item views (docs/plan.md D140): which row draws an item, if any. */
describe("the item views' table", () => {
  const item = (kind: string, data: unknown = {}) => ({ kind, data });

  it("has a row per kind the framework draws, none for text/html or a package's own kind", () => {
    const kinds = ITEM_VIEWS.map((row) => row.kind);
    expect(new Set(kinds).size).toBe(kinds.length);
    expect(builtInView(item("application/vnd.playground.table+json"))?.kind).toBe(
      "application/vnd.playground.table+json",
    );
    for (const kind of ["text/html", "application/vnd.acme.chart+json", "text/plain"])
      expect(builtInView(item(kind))).toBeUndefined();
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
});
