import { describe, expect, it } from "vitest";
import type { Item } from "../../protocol/outputs.ts";
import { savedItems } from "./saved-items.ts";

/** What Download saves of an output (docs/plan.md D194). */
describe("savedItems", () => {
  const file = (name: string): Item => ({
    kind: "application/vnd.playground.file+json",
    data: { name, base64: btoa(name) },
  });
  const table: Item = {
    kind: "application/vnd.playground.table+json",
    data: { columns: ["n"], rows: [[1]] },
  };
  const text = (data: string | Uint8Array) =>
    typeof data === "string" ? data : Buffer.from(data).toString("latin1");

  it("is the one thing there is, a file under the program's own name, cleaned", () => {
    const printed: Item = { kind: "text/plain", data: "text" };
    const one = savedItems([[printed, file("out/a.pdf")]], "demo-run");
    expect([one.name, text(one.data)]).toEqual(["a.pdf", "out/a.pdf"]);
    expect(savedItems([[table]], "demo-run")).toEqual({ name: "demo-run.csv", data: "n\r\n1\r\n" });
    expect(savedItems([[{ kind: "image/svg+xml", data: "<svg/>" }]], "run")).toEqual({
      name: "run.svg",
      data: "<svg/>",
    });
  });

  it("is a ZIP of several, each under a name of its own", () => {
    const { name, data } = savedItems(
      [
        [table, table, file("a.csv")],
        [file("A.csv"), file("demo-run.csv"), file("a.csv")],
      ],
      "demo-run",
    );
    expect(name).toBe("demo-run.zip");
    // Each entry of the archive's directory: 42 bytes after its signature, the name.
    const entries = text(data).split("PK\u0001\u0002").slice(1);
    const names = entries.map((entry) => entry.slice(42).split("PK")[0]);
    expect(names).toEqual([
      "demo-run.csv",
      "demo-run-2.csv",
      "a.csv",
      "A-2.csv",
      "demo-run-3.csv",
      "a-3.csv",
    ]);
  });
});
