import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { describe, expect, it } from "vitest";
import { readRepo } from "./npm-common.ts";
import { npmTemplates, staleVersions } from "./template-locks.ts";

describe("the templates' npm packages", () => {
  it.each(npmTemplates().map((dir) => [basename(dir), dir]))(
    "%s: at this repository's versions, which its lock has too",
    async (_, dir) => {
      expect(staleVersions(dir, await readRepo())).toEqual({});
      const read = (file: string) => JSON.parse(readFileSync(join(dir, file), "utf8"));
      expect(read("package-lock.json").packages[""].devDependencies).toEqual(
        read("package.json").devDependencies,
      );
    },
  );
});
