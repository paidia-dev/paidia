import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { formatReport, moduleNames, moduleReport } from "./module-report.ts";

const manifest = {
  id: "acme",
  outputs: [
    {
      id: "run",
      kinds: ["text/plain", "application/vnd.playground.table+json", "application/vnd.acme.x+json"],
    },
  ],
  workers: [{ serves: ["outputs", "lsp"] }],
} as never;

describe("module report", () => {
  it("names the modules a package's kinds and workers need, with what they need", () => {
    const names = moduleNames(manifest);
    expect(names).toContain("view-rare");
    expect(names).toContain("view-frame");
    expect(names).toContain("editor-lsp");
    expect(names).toContain("lsp");
    expect(names).not.toContain("view-graph");
    expect(moduleNames()).not.toContain("lsp");
    expect(names).not.toContain("arranged");
    const groups = [{ id: "all", title: "All", shows: ["run"] }];
    expect(moduleNames({ ...(manifest as object), groups } as never)).toContain("arranged");
    // The views a kind loads; the pane draws text itself.
    const views = (kind: string) =>
      moduleNames({ outputs: [{ kinds: [kind] }], workers: [] } as never).filter((n) =>
        n.startsWith("view-"),
      );
    for (const [kind, modules] of [
      ["text/plain", []],
      ["text/x-ansi", []],
      ["application/vnd.playground.goals+json", ["view-tags", "view-goals"]],
      ["image/svg+xml", ["view-svg"]],
      ["image/webp", ["view-image"]],
      ["application/vnd.playground.file+json", ["view-file"]],
      ["application/mathml+xml", ["view-formula"]],
      ["application/vnd.playground.state+json", ["view-state"]],
      ["application/vnd.playground.trace+json", ["view-trace"]],
      ["text/html", ["view-frame"]],
      ["application/vnd.acme.x+json", ["view-frame"]],
    ] as const)
      expect(views(kind), kind).toEqual(modules);
    const kinds = ["application/vnd.playground.trace+json"];
    const outputs = [{ kinds, parts: [{ id: "diagram", kinds, view: "cells" }] }];
    expect(moduleNames({ outputs, workers: [] } as never)).toContain("view-cells");
  });

  it("sizes them from a built directory, in a form a test reads", async () => {
    const dir = await mkdtemp(join(tmpdir(), "report-"));
    for (const part of ["element", "chunks"]) await mkdir(join(dir, part));
    await writeFile(join(dir, "element", "define.js"), "export const a = 1;".repeat(200));
    await writeFile(join(dir, "chunks", "rare-abcdefgh.js"), "export const b = 2;".repeat(100));
    await writeFile(join(dir, "element", "chunks.json"), JSON.stringify({ chunks: {} }));
    const report = moduleReport(dir, manifest);
    const table = report.modules.find((m) => m.name === "view-rare");
    expect(table).toMatchObject({ phase: "item" });
    expect(table?.bytes).toBeGreaterThan(0);
    expect(report.parseBytes).toBe(report.modules.find((m) => m.name === "define")?.bytes);
    expect(JSON.parse(JSON.stringify(report))).toEqual(report);
    expect(formatReport(report)).toContain("view-rare");
  });
});
