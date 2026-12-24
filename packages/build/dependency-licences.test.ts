import { describe, expect, it, test } from "vitest";
import {
  bundledProblems,
  check,
  type Lock,
  type Manifest,
  passes,
  REMOTE,
  SHIPPED,
  undeclaredImports,
} from "./dependency-licences.ts";

describe("passes", () => {
  it("evaluates an SPDX expression against a list", () => {
    expect(passes("MIT OR GPL-3.0-only", SHIPPED)).toBe(true);
    expect(passes("MIT AND GPL-3.0-only", SHIPPED)).toBe(false);
    expect(passes("(MIT OR GPL-3.0-only) AND (Apache-2.0 WITH LLVM-exception)", SHIPPED)).toBe(
      true,
    );
    expect(passes("BlueOak-1.0.0", SHIPPED)).toBe(true);
    expect(passes("MPL-2.0", SHIPPED)).toBe(false);
    expect(passes("MPL-2.0", REMOTE)).toBe(true);
  });

  it("fails a missing, unknown or malformed licence", () => {
    for (const expression of [
      undefined,
      "",
      "SEE LICENSE IN LICENSE",
      "(MIT",
      "(MIT ISC OR Apache-2.0",
      "MIT ISC",
      "MIT OR",
      "MIT OR )",
      "MIT OR AND",
      "GPL-3.0-only WITH OR MIT",
      "GPL-3.0-only WITH ) OR MIT",
      "MIT WITH Commons-Clause",
      "Apache-2.0 WITH LicenseRef-NonCommercial",
    ])
      expect(passes(expression, SHIPPED)).toBe(false);
  });
});

describe("check", () => {
  const main: Manifest = {
    name: "@paidia/core",
    version: "1.0.0",
    license: "MIT OR Apache-2.0",
    dependencies: { a: "^1.0.0", "@paidia/protocol": "^1.0.0" },
    optionalDependencies: { e: "^1.0.0" },
    peerDependencies: { b: "^1.0.0", site: "*" },
    peerDependenciesMeta: { site: { optional: true } },
  };
  const protocol: Manifest = {
    name: "@paidia/protocol",
    version: "1.0.0",
    license: "MIT OR Apache-2.0",
  };
  const remote: Manifest = { name: "@paidia/remote", dependencies: { site: "*" } };
  // Its framework is the site's choice: in no lock here, and not followed. Its core is.
  const react: Manifest = {
    name: "@paidia/react",
    peerDependencies: { react: ">=19", "react-dom": ">=19", "@paidia/core": "^1.0.0" },
  };
  const lock: Lock = {
    packages: {
      "": {},
      "node_modules/a": { version: "1.0.0", license: "MIT", dependencies: { c: "^1.0.0" } },
      "node_modules/b": { version: "1.0.0", license: "ISC", peerDependencies: { c: "*" } },
      "node_modules/c": { version: "1.0.0", license: "MIT", dependencies: { a: "^1.0.0" } },
      "node_modules/e": { version: "1.0.0", license: "MIT" },
      "node_modules/site": { version: "1.0.0", license: "MPL-2.0" },
    },
  };

  it("walks dependencies and required peers, through the lock and the published packages", () => {
    // `site` is an optional peer of the core, and the remote's list takes MPL-2.0.
    expect(check([main, protocol, remote, react], lock)).toEqual([]);
    expect(check([{ ...react, peerDependencies: { preact: ">=11" } }], lock)).toEqual([
      "@paidia/react: preact (needed by @paidia/react) is not in the lock",
    ]);
  });

  it("names each package of the closure whose licence fails, or that the lock lacks", () => {
    const bad = structuredClone(lock);
    bad.packages["node_modules/b"] = { version: "1.0.0", license: "LGPL-3.0-only" };
    bad.packages["node_modules/a"] = {
      version: "1.0.0",
      license: "MIT",
      dependencies: { c: "^2.0.0", gone: "^1.0.0" },
      optionalDependencies: { site: "*" },
    };
    bad.packages["node_modules/a/node_modules/c"] = {
      version: "2.0.0",
      license: "MPL-2.0",
      dependencies: { d: "^1.0.0" },
    };
    bad.packages["node_modules/a/node_modules/d"] = { version: "2.0.0" };
    bad.packages["node_modules/d"] = { version: "1.0.0", license: "MIT" };
    bad.packages["node_modules/e"] = { version: "1.0.0", license: "GPL-3.0-only" };
    expect(check([main, { ...protocol, license: "GPL-3.0-only" }], bad)).toEqual([
      "@paidia/core: gone (needed by a) is not in the lock",
      "@paidia/core: c@2.0.0: licence MPL-2.0",
      "@paidia/core: d@2.0.0: licence missing",
      "@paidia/core: site@1.0.0: licence MPL-2.0",
      "@paidia/core: @paidia/protocol@1.0.0: licence GPL-3.0-only",
      "@paidia/core: e@1.0.0: licence GPL-3.0-only",
      "@paidia/core: b@1.0.0: licence LGPL-3.0-only",
    ]);
  });
});

test("bundledProblems: what a script holds of a package has a licence of the list", () => {
  const held = (identifier: string) => ({ name: "a", version: "1.0.0", identifier });
  expect(
    bundledProblems({ name: "@paidia/core" }, [held("BSD-2-Clause"), held("MPL-2.0")]),
  ).toEqual(["@paidia/core: a@1.0.0, which it holds: licence MPL-2.0"]);
});

describe("undeclaredImports", () => {
  it("names a package the code imports that the manifest does not declare", () => {
    const manifest: Manifest = {
      name: "@paidia/core",
      dependencies: { a: "^1.0.0" },
      peerDependencies: { "@scope/b": "*" },
    };
    const code = `import "node:fs"; import "fs"; import x from "./x.js"; export * from "@paidia/core/y";
      import { a } from "a/sub"; export { b } from "@scope/b/c";
      const lazy = () => import("dev-only"); const url = new URL("https://a.example/");`;
    expect(undeclaredImports(manifest, [{ path: "dist/m.js", code }])).toEqual([
      "@paidia/core: dist/m.js imports dev-only, which it does not declare",
    ]);
  });
});
