import { mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { validateStates } from "../data/states.ts";
import { fencesFor } from "../markdown/fences.ts";
import { echoDirectory, echoPackage, stepsPackage } from "./fixtures.ts";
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

/** A page of these fences, as a Markdown plugin writes it. */
function pageOf(dir: string, fences: readonly (readonly [info: string, value: string])[]): string {
  const document = fencesFor({ dir, base: "/" }).document();
  return fences.map(([lang, value]) => document.convert({ lang, value })).join("\n");
}

const PROOF = "intro n.\nintro m.\nsimpl.\n";

describe("the proof states of a page (D199)", () => {
  it("are written for a fence that says states: one file, named in the page", async () => {
    const playgrounds = await echoDirectory({ packages: [await stepsPackage()] });
    const site = await siteOf({
      "a/index.html": pageOf(playgrounds, [
        ["steps playground states", PROOF],
        ["steps playground", PROOF],
      ]),
    });
    const done = await buildPages(site, { playgrounds });
    expect(done).toMatchObject({ pages: 1, states: 1 });
    const page = await readFile(join(site, "a/index.html"), "utf8");
    // Only the marked one has them, and the word is not left in the page.
    expect(page.match(/<template data-states>/g)).toHaveLength(1);
    expect(page).not.toContain("data-build");
    const [, json] = /<template data-states>(.*?)<\/template>/.exec(page) ?? [];
    const source = JSON.parse(json ?? "");
    expect(source).toMatchObject({
      states: 1,
      src: expect.stringMatching(/^\.\.\/paidia-states\/\w+\.json$/),
    });
    const files = await readdir(join(site, "paidia-states"));
    expect(files).toHaveLength(1);
    const file = validateStates(
      JSON.parse(await readFile(join(site, "paidia-states", files[0] ?? ""), "utf8")),
    );
    expect(file?.documentHash).toBe(source.documentHash);
    // The state before any step, then one at the end of each sentence.
    expect(file?.steps.map((s) => s.at)).toEqual([0, 8, 17, 24]);
    // The hypotheses grow with `intro`; `simpl.` leaves the goal as it is.
    const items = (i: number) => JSON.stringify(file?.steps[i]?.outputs?.[0]?.items);
    expect(items(0)).not.toContain('"names":["n"]');
    expect(items(1)).toContain('"names":["n"]');
    expect(items(2)).toContain('"names":["m"]');
    expect(file?.steps[3]?.outputs?.[0]?.items[0]).toEqual(file?.steps[2]?.outputs?.[0]?.items[0]);
  });

  it("begin behind a hidden setup, whose steps are not the reader's", async () => {
    const playgrounds = await echoDirectory({ packages: [await stepsPackage()] });
    const site = await siteOf({
      "p.html": pageOf(playgrounds, [
        ["steps setup", "intro s.\nintro t."],
        ["steps playground states", PROOF],
      ]),
    });
    expect(await buildPages(site, { playgrounds })).toMatchObject({ states: 1 });
    const [name = ""] = await readdir(join(site, "paidia-states"));
    const file = validateStates(
      JSON.parse(await readFile(join(site, "paidia-states", name), "utf8")),
    );
    expect(file?.steps.map((s) => s.at)).toEqual([0, 8, 17, 24]);
  });

  it("are written for every proof with the option, and not for a language that does not step", async () => {
    const playgrounds = await echoDirectory({
      packages: [await stepsPackage(), await echoPackage()],
    });
    const site = await siteOf({
      "p.html": pageOf(playgrounds, [
        ["steps playground", PROOF],
        ["steps playground", "intro k.\n"],
        ["echo playground", "abc"],
      ]),
    });
    const done = await buildPages(site, { playgrounds, states: true });
    expect(done.states).toBe(2);
    expect(
      (await readFile(join(site, "p.html"), "utf8")).match(/<template data-states>/g),
    ).toHaveLength(2);
  });

  it("are left out without the step, and a fence that asks for them of a language that does not step fails", async () => {
    const playgrounds = await echoDirectory({
      packages: [await stepsPackage(), await echoPackage()],
    });
    const site = await siteOf({
      "p.html": pageOf(playgrounds, [["steps playground states", PROOF]]),
    });
    expect(await buildPages(site, { playgrounds, only: ["outputs", "runs"] })).toMatchObject({
      states: 0,
    });
    expect(await readFile(join(site, "p.html"), "utf8")).not.toContain("data-states");
    const bad = await siteOf({
      "p.html": pageOf(playgrounds, [["echo playground states", "abc"]]),
    });
    await expect(buildPages(bad, { playgrounds })).rejects.toThrow(/do not check in steps/);
    // No file is written for a build that fails.
    expect(await readdir(bad)).toEqual(["p.html"]);
  });

  it("fail the build with the step a proof does not check at, unless it is meant to fail", async () => {
    // A worker whose step ends in an error at the word `broken`.
    const breaking = await stepsPackage((text) =>
      text.replace(
        'if (m.method === "playground/step") {',
        'if (m.method === "playground/step" && text.indexOf("broken") >= 0 && (m.params.from ? offsetOf(text, m.params.from) : 0) > 0) return send({ jsonrpc: "2.0", id: m.id, error: { code: -32000, message: "no more" } });\n  $&',
      ),
    );
    const playgrounds = await echoDirectory({ packages: [breaking] });
    const code = "intro n.\nbroken.\n";
    const site = await siteOf({
      "p.html": pageOf(playgrounds, [["steps playground states", code]]),
    });
    await expect(buildPages(site, { playgrounds })).rejects.toThrow(/states: a step: no more/);
    expect(await readdir(site)).toEqual(["p.html"]);
    const meant = await siteOf({
      "p.html": pageOf(playgrounds, [["steps playground states fails", code]]),
    });
    // `fails` keeps the states before the step that errs (only `states` runs: the step `runs` would
    // hold the run itself to `fails`).
    await expect(buildPages(meant, { playgrounds, only: ["states"] })).resolves.toMatchObject({
      states: 1,
    });
    expect(await readdir(join(meant, "paidia-states"))).toHaveLength(1);
  });
});
