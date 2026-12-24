// What the tests of the rules share: one run of Biome, with the repository's own configuration and
// rules, over files written for it.
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

/** The repository. */
export const root = join(import.meta.dirname, "..");

/**
 * Why the rules' tests are skipped, where they are: Biome is in the dev shell and no npm package. The
 * gate skips nothing: there a missing Biome fails.
 */
export const skipped =
  spawnSync("biome", ["--version"]).error && !process.env["NIX_BUILD_TOP"]
    ? " (skipped: no `biome` on the PATH, which the dev shell has)"
    : "";

export interface Finding {
  readonly path: string;
  readonly line: number;
  readonly message: string;
}

/** What `biome lint` reports on the files, each at its path in the repository. */
export function lint(files: Readonly<Record<string, string>>): Finding[] {
  const dir = mkdtempSync(join(tmpdir(), "lint-"));
  try {
    for (const name of ["biome.json", "package.json", "biome-plugins"])
      cpSync(join(root, name), join(dir, name), { recursive: true });
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    // `biome lint` exits 1 for what it finds; a run that did not happen prints no report.
    const { stdout, stderr, error } = spawnSync(
      "biome",
      ["lint", "--reporter=rdjson", "--max-diagnostics=none"],
      { cwd: dir, encoding: "utf8" },
    );
    if (error || !stdout) throw new Error(`biome did not run: ${error?.message ?? stderr}`);
    const report = JSON.parse(stdout) as {
      diagnostics: {
        message: string;
        location: { path: string; range: { start: { line: number } } };
      }[];
    };
    return report.diagnostics.map(({ message, location }) => ({
      path: location.path,
      line: location.range.start.line,
      message,
    }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
