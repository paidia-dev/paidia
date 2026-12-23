/**
 * Writes (`--write`) or checks every file that `generatedFiles()` prints: those of the
 * elements' API (docs/plan.md D87), `docs/modules.md`, `docs/plan.md` and the tables of methods
 * and members of a run in `docs/protocol.md`:
 *
 *   node packages/adapters/gen/write.ts --write
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { generatedFiles } from "./index.ts";

const root = join(import.meta.dirname, "..", "..", "..");

for (const [file, text] of generatedFiles()) {
  const path = join(root, file);
  if (process.argv.includes("--write")) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  } else {
    let have: string | undefined;
    try {
      have = readFileSync(path, "utf8");
    } catch {
      // Not written yet.
    }
    if (have !== text) {
      console.error(`${file} is not what the generators print: run write.ts with --write`);
      process.exitCode = 1;
    }
  }
}
