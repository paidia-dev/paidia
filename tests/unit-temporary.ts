/**
 * The unit tests' temporary directory (`globalSetup` of `vitest.config.ts`): one for the run, which
 * `os.tmpdir()` gives in every test and in every process that a test starts. It goes with all that is
 * in it when the run ends, however its tests ended: a test makes a directory in it and removes none.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export default async function setup(): Promise<() => Promise<void>> {
  const before = process.env["TMPDIR"];
  const dir = await mkdtemp(join(tmpdir(), "paidia-tests-"));
  process.env["TMPDIR"] = dir;
  return async () => {
    if (before === undefined) delete process.env["TMPDIR"];
    else process.env["TMPDIR"] = before;
    // A process that a test left may still write there for a moment.
    await rm(dir, { recursive: true, force: true, maxRetries: 5 });
  };
}
