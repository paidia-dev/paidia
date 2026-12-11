import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { formatReport, moduleNames, moduleReport } from "./module-report.ts";

const manifest = {
  id: "acme",
  outputs: [
    {
      kinds: ["text/plain", "application/vnd.playground.table+json", "application/vnd.acme.x+json"],
    },
  ],
  workers: [{ serves: ["outputs", "lsp"] }],
} as never;

describe("module report", () => {
  it("names the modules a package's kinds and workers need, with what they need", () => {
    const names = moduleNames(manifest);
    expect(names).toContain("view-table");
    expect(names).toContain("view-frame");
    expect(names).toContain("editor-lsp");
    expect(names).toContain("lsp");
    expect(names).not.toContain("view-graph");
    expect(moduleNames()).not.toContain("lsp");
  });

  it("sizes them from a built directory, in a form a test reads", async () => {
    const dir = await mkdtemp(join(tmpdir(), "report-"));
    await writeFile(join(dir, "define.js"), "export const a = 1;".repeat(200));
    await writeFile(join(dir, "view-table-abcdefgh.js"), "export const b = 2;".repeat(100));
    await writeFile(join(dir, "chunks.json"), JSON.stringify({ chunks: {} }));
    const report = moduleReport(dir, manifest);
    const table = report.modules.find((m) => m.name === "view-table");
    expect(table).toMatchObject({ phase: "item" });
    expect(table?.bytes).toBeGreaterThan(0);
    expect(report.parseBytes).toBe(report.modules.find((m) => m.name === "define")?.bytes);
    expect(JSON.parse(JSON.stringify(report))).toEqual(report);
    expect(formatReport(report)).toContain("view-table");
  });
});
