import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { run } from "./cli.ts";
import { echoDirectory, echoPackage, fakeElement, fakeFrames } from "./fixtures.ts";
import { writeLanguageNpm } from "./npm-language.ts";

const FILES = ["LICENSE-APACHE.txt", "LICENSE-MIT.txt", "licenses.md", "licenses.txt"];

/** The echo package with what a bundled program brings: texts, by names of every kind, and a source. */
async function withTexts(): Promise<string> {
  const dir = await echoPackage();
  await mkdir(join(dir, "legal"));
  for (const file of ["echo.LICENSE", "legal/aes.md", "echo.SOURCE.txt", "examples/in.argv"])
    await writeFile(join(dir, file), "text\n");
  return dir;
}

/** What the list of a directory says of the echo package. */
async function entry(dir: string): Promise<string> {
  const list = await readFile(join(dir, "licenses.txt"), "utf8");
  return list.slice(list.indexOf("\nEcho ")).replaceAll(/packages\/echo\.\w+\//g, "<echo>/");
}

it("a directory with the elements holds their licence texts, and a list of each package's", async () => {
  const element = await fakeElement();
  const source = await withTexts();
  const dir = await echoDirectory({ element, version: "1.2.3", packages: [source] });
  expect((await readdir(dir)).filter((name) => /^licen/i.test(name)).sort()).toEqual(FILES);
  const list = await readFile(join(dir, "licenses.txt"), "utf8");
  expect(list).toMatch(/^Paidia 1\.2\.3\n {2}License: MIT OR Apache-2\.0\n/m);
  // The presets' sheets hold the notices of the palettes they follow.
  expect(list).toContain("\n    element/themes/all.css (");
  // A server may name no charset; the mark at the start tells a browser that it is UTF-8.
  expect(list.startsWith("\uFEFF")).toBe(true);
  // No worker file, grammar or example: a page asks for those.
  expect(await entry(dir)).toMatch(
    /^\nEcho \(echo \S+\)\n {2}License: 0BSD\n {2}Texts and sources, in <echo>\/:\n {4}echo\.LICENSE\n {4}echo\.SOURCE\.txt\n {4}legal\/aes\.md\n$/,
  );
  const at = /in (packages\/\S+):$/m.exec(list)?.[1] ?? "";
  for (const path of [`${at}legal/aes.md`, "LICENSE-MIT.txt", "LICENSE-APACHE.txt"])
    await expect(readFile(join(dir, path)), path).resolves.toBeDefined();

  // The same from a language's npm package, which holds no elements and so none of these files.
  const npm = join(await mkdtemp(join(tmpdir(), "npm-")), "echo");
  await writeLanguageNpm({
    out: npm,
    packageDir: source,
    frames: await fakeFrames(),
    name: "echo",
  });
  expect((await readdir(join(npm, "cdn"))).filter((name) => /^licen/i.test(name))).toEqual([]);
  expect(await entry(await echoDirectory({ element, packages: [npm] }))).toBe(await entry(dir));

  // A deploy that leaves one out.
  const fixed = await readFile(join(dir, "fixed-names.txt"), "utf8");
  expect(fixed.split("\n")).toEqual(expect.arrayContaining(FILES.map((name) => `/${name}`)));
  await rm(join(dir, "licenses.md"));
  const said: string[] = [];
  const say = (text: string) => said.push(text);
  expect(await run(["verify", dir], { out: say, err: say })).toBe(1);
  expect(said.join("\n")).toMatch(/licenses\.md/);
});

it("elements without their licence texts are refused", async () => {
  const element = await fakeElement();
  await rm(join(element, "licenses.md"));
  await expect(echoDirectory({ element })).rejects.toThrow(`${element}: no licenses.md in it`);
});
