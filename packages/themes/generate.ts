/**
 * Writes the preset files from `presets.ts` and `packages/core/tokens.ts`
 * (docs/plan.md D83): `css/<name>.css` for each preset and `css/all.css`. Each opens with the notice of
 * the palettes in it (D235), so that a copy of one file has it too.
 *
 *   node packages/themes/generate.ts          check them
 *   node packages/themes/generate.ts --write  rewrite them
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sameCss } from "../core/tokens-gen.ts";
import { allFile, PRESETS, type Preset, presetFile } from "./theme.ts";

/** The words of the MIT licence below its copyright line: the framework's own text has them. */
const MIT = readFileSync(join(import.meta.dirname, "..", "..", "LICENSE-MIT"), "utf8");
const PERMISSION = MIT.slice(MIT.indexOf("Permission is hereby granted")).trim();

/** The notice of the palettes of `presets`, a comment that minifiers keep; empty where all are our own. */
function notice(presets: readonly Preset[]): string {
  const credits = presets.flatMap((p) => p.credits ?? []);
  if (credits.length === 0) return "";
  const lines = [
    "The colours follow the colour schemes below, changed for contrast.",
    ...credits,
    "",
    "The MIT licence:",
    "",
    ...PERMISSION.split("\n"),
  ];
  return `/*!\n${lines.map((l) => ` * ${l}`.trimEnd()).join("\n")}\n */\n`;
}

/** The files, by name under `css/`. */
export function files(): Record<string, string> {
  return {
    ...Object.fromEntries(PRESETS.map((p) => [`${p.name}.css`, notice([p]) + presetFile(p)])),
    "all.css": notice(PRESETS) + allFile(),
  };
}

if (import.meta.main) {
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const dir = join(import.meta.dirname, "css");
  mkdirSync(dir, { recursive: true });
  for (const [name, css] of Object.entries(files())) {
    const path = join(dir, name);
    if (process.argv.includes("--write")) writeFileSync(path, css);
    else {
      let have = "";
      try {
        have = readFileSync(path, "utf8");
      } catch {}
      if (!sameCss(have, css)) {
        console.error(
          `packages/themes/css/${name} is not what generate.ts writes: run it with --write and nix fmt`,
        );
        process.exitCode = 1;
      }
    }
  }
}
