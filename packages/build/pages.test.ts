import { mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { renderStatic } from "../static/index.ts";
import { run } from "./cli.ts";
import { echoDirectory, echoEngines, echoPackage } from "./fixtures.ts";
import { Packages } from "./packages.ts";
import { buildPages } from "./pages.ts";

/** A site of these pages, by path. */
async function siteOf(pages: Record<string, string>): Promise<string> {
  const site = await mkdtemp(join(tmpdir(), "site-"));
  for (const [path, html] of Object.entries(pages)) {
    await mkdir(join(site, path, ".."), { recursive: true });
    await writeFile(join(site, path), html);
  }
  return site;
}

/** Every file of a site with its text. */
async function filesOf(site: string): Promise<Record<string, string>> {
  const paths = (await readdir(site, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
  return Object.fromEntries(
    await Promise.all(
      paths.map(async (path) => [path.slice(site.length + 1), await readFile(path, "utf8")]),
    ),
  );
}

const block = (
  code: string,
  attributes: Record<string, string | boolean> = {},
  language = "echo",
) => renderStatic({ language, code, attributes }, { notes: { comment: "//" } });

describe("the pages of a built site (D195)", () => {
  it("get their notes answered and their outputs computed by one start of each package", async () => {
    // The worker names itself by a number it draws when it starts, in a hover and in what it prints.
    const named = await echoPackage(undefined, (text) =>
      text
        .replace("var documents = {};", "var documents = {}; var me = 'I am ' + Math.random();")
        .replace(/result: \{ contents: .*? \}/, "result: { contents: me }")
        .replace("if (m.params.stdin !== undefined)", "text += me; $&"),
    );
    const marked = { notes: true, precompute: true };
    const site = await siteOf({
      "a.html": block("abcd\n// ^?", marked),
      "b/c.html": block("efgh\n// ^?", marked) + block("z", { precompute: true }),
      "plain.html": "<p>none</p>",
    });
    const playgrounds = await echoDirectory({ packages: [named] });
    expect(await buildPages(site, { playgrounds, diagnosticsMs: 100 })).toEqual({
      pages: 2,
      notes: 2,
      outputs: 3,
    });
    const said =
      Object.values(await filesOf(site))
        .join("")
        .match(/I am 0\.\d+/g) ?? [];
    expect(said.length).toBeGreaterThan(5);
    expect(new Set(said).size).toBe(1);
  }, 30_000);

  it("fail together: every page's problems are said, and no file is changed", async () => {
    const pages = {
      "a.html":
        block("fine", { id: "ok", precompute: true }) + block("!abcd\n// ^?", { notes: true }),
      "b.html": block("image a dot", { precompute: true }),
      "c.html": `<paidia-playground id="up" language="echo" notes precompute>x<template data-file="../y">y</template></paidia-playground>`,
    };
    const site = await siteOf(pages);
    const lines: string[] = [];
    const io = { out: (t: string) => lines.push(t), err: (t: string) => lines.push(t) };
    expect(await run(["pages", site, await echoDirectory()], io)).toBe(1);
    const said = lines.join("\n");
    expect(said).toMatch(/a\.html: playground #2: line 1 of the code: unexpected error: a bang/);
    expect(said).toMatch(/c\.html: playground "up": a file beside the code is named "\.\.\/y"/);
    expect(await filesOf(site)).toEqual(pages);
  }, 30_000);

  it("run a package the remote holds through it, and the others in this process", async () => {
    const other = await echoPackage(
      (source) => Object.assign(source, { id: "other" }),
      (text) => `${text}\n// other`,
    );
    const echo = await echoPackage();
    const playgrounds = await echoDirectory({ packages: [echo, other] });
    // The worker's file is only in the engine: nothing but the remote can run echo.
    const away = (await readFile(join(echo, "server.js"), "utf8")).length;
    for (const blob of await readdir(join(playgrounds, "blobs"))) {
      const path = join(playgrounds, "blobs", blob);
      if ((await readFile(path, "utf8")).length === away) await writeFile(path, "");
    }
    const site = await siteOf({
      "index.html": block("a", { precompute: true }) + block("b", { precompute: true }, "other"),
    });
    const lines: string[] = [];
    const io = { out: (t: string) => lines.push(t), err: (t: string) => lines.push(t) };
    const engines = await echoEngines(echo);
    expect(await run(["pages", site, playgrounds, "--engines", engines], io)).toBe(0);
    expect(lines).toEqual([
      "1 page written: notes answered in 0 playgrounds, outputs in 2 playgrounds",
    ]);
  }, 30_000);

  it("give each package one job at a time, and up to `jobs` packages work side by side", async () => {
    for (const [jobs, most] of [
      [1, 1],
      [2, 2],
      [9, 3],
    ] as const) {
      const packages = new Packages({ playgrounds: "", timeoutMs: 1, jobs });
      const working: string[] = [];
      let seen = 0;
      const order: string[] = [];
      const job = (id: string, n: number) =>
        packages.turn(id, async () => {
          expect(working).not.toContain(id);
          working.push(id);
          order.push(`${id}${n}`);
          seen = Math.max(seen, working.length);
          await new Promise((done) => setTimeout(done, 2));
          working.splice(working.indexOf(id), 1);
          if (n === 1) throw new Error("a job that fails lets the next one go");
        });
      const all = ["a", "b", "c"].flatMap((id) => [0, 1, 2].map((n) => job(id, n)));
      const ended = await Promise.allSettled(all);
      expect(ended.filter((e) => e.status === "rejected")).toHaveLength(3);
      expect(seen).toBe(most);
      for (const id of ["a", "b", "c"])
        expect(order.filter((o) => o.startsWith(id))).toEqual([`${id}0`, `${id}1`, `${id}2`]);
    }
  });
});
