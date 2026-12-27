/**
 * Builds what `tests/embed.spec.ts` and `tests/embed-frame.spec.ts` serve (docs/plan.md D88,
 * D101), into `.cache/embed` (or the given directory), the way a CDN that mirrors npm would
 * hold it:
 *
 *   cdn-root/paidia/cdn/   embed.js, embed-frame.js, embed-page.js, element/, chunks/ and mapped/,
 *                          frames/
 *   cdn-root/paidia/themes/   the theme presets
 *   cdn-root/{echo,escape,packed}/cdn/   three languages as npm packages (`npm-language.ts`)
 *   site/   a playgrounds directory of them, with the framed embed's page (`embed/`), as
 *           `paidia site --embed-page` writes it
 *
 *   node tests/embed-prepare.ts [out]
 */
import { cp, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assemble, type ManifestSource } from "../packages/build/assemble.ts";
import { writeLanguageNpm } from "../packages/build/npm-language.ts";
import { writeCoreMapped } from "../packages/build/npm-mapped.ts";
import { assembleSite } from "../packages/build/site.ts";
import { buildElement } from "../packages/element/build.ts";
import { buildEmbed } from "../packages/element/embed-build.ts";
import { buildFrames } from "../packages/frame/build.ts";
import { writePacked } from "./packed.ts";

const root = join(import.meta.dirname, "..");
const out = process.argv[2] ?? join(root, ".cache", "embed");

await rm(out, { recursive: true, force: true });
const parts = await mkdtemp(join(tmpdir(), "embed-parts-"));
const frames = join(parts, "frames");
await buildFrames(frames);

const framework = join(out, "cdn-root", "paidia");
await mkdir(join(framework, "cdn"), { recursive: true });
await buildElement(join(framework, "cdn"));
writeCoreMapped(join(framework, "cdn"));
await cp(join(root, "packages", "themes", "css"), join(framework, "themes"), { recursive: true });
await buildEmbed(framework, frames);

const languages: Record<string, string> = {
  echo: join(root, "packages", "conformance", "fixtures", "echo"),
  escape: join(root, "tests", "packages", "escape"),
};
for (const [id, dir] of Object.entries(languages)) {
  const target = join(parts, "packages", id);
  await cp(dir, target, { recursive: true });
  const source = JSON.parse(await readFile(join(target, "source.json"), "utf8")) as ManifestSource;
  await assemble(target, source);
}
await writePacked(join(parts, "packages", "packed"));
const ids = [...Object.keys(languages), "packed"];
for (const id of ids) {
  const target = join(parts, "packages", id);
  await writeLanguageNpm({ out: join(out, "cdn-root", id), packageDir: target, frames, name: id });
}
await assembleSite({
  out: join(out, "site"),
  frames: join(framework, "cdn"),
  element: join(framework, "cdn"),
  packages: ids.map((id) => join(out, "cdn-root", id)),
  embedPage: join(framework, "cdn", "embed-page.js"),
});
console.log(`prepared ${out}`);
