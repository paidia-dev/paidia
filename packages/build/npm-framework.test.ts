import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { asSource, frameworkManifest, frameworkReadme } from "./npm-framework.ts";
import { coreRange, names, PACKAGES, readRepo, root } from "./npm-common.ts";

const repo = await readRepo();
const frameworks = PACKAGES.filter((p) => p.builder === "framework");

describe("the framework packages (docs/plan.md D148)", () => {
  it("take the core as a peer of the same train, beside their framework, and depend on nothing", () => {
    expect(frameworks.map((p) => p.id)).toEqual([
      "react",
      "preact",
      "vue",
      "svelte",
      "solid",
      "angular",
      "astro",
    ]);
    for (const p of frameworks) {
      const manifest = frameworkManifest(repo, p.id);
      expect(manifest.name).toBe(names[p.id]);
      // Astro imports `@paidia/core/fences`, outside the semver guarantee: the exact version (D150).
      expect(manifest.peerDependencies[names.core]).toBe(
        p.id === "astro" ? repo.paidia.version : coreRange(repo),
      );
      expect(Object.keys(manifest.peerDependencies)).toEqual(
        expect.arrayContaining(Object.keys(p.frameworks ?? {})),
      );
      expect(manifest).not.toHaveProperty("dependencies");
      expect(manifest.sideEffects).toBe(false);
      const readme = frameworkReadme(repo, p.id);
      expect(readme).toContain(`npm install ${names.core} ${names[p.id]}`);
      expect(readme).toMatch(
        new RegExp(`\\n\`\`\`\\w+\\n[^\`]*from "${names[p.id]}";[^\`]*\\n\`\`\`\\n`),
      );
    }
    // Astro's shows the fence that becomes a playground, whole.
    expect(frameworkReadme(repo, "astro")).toMatch(
      /\n````md\n[^`]*\n```python playground\n[^`]*\n```\n````\n/,
    );
    expect(frameworkManifest(repo, "angular").peerDependenciesMeta).toEqual({
      "@angular/forms": { optional: true },
    });
  });

  it("ship the Svelte and Astro components and the bare elements' types as they are", () => {
    expect(asSource("generated/Playground.svelte")).toBe(true);
    expect(asSource("generated/Playground.svelte.d.ts")).toBe(true);
    expect(asSource("generated/elements.d.ts")).toBe(true);
    expect(asSource("Playground.astro")).toBe(true);
    expect(asSource("index.ts")).toBe(false);
    expect(asSource("jsx.check.tsx")).toBe(false);
  });
});

describe("one kernel on a page (D135, D148)", () => {
  /** Each consumer site and the framework packages its package.json names. */
  const sites: Record<string, string[]> = {
    "tests/consumer": ["core", "astro", "solid"],
    "tests/consumers/vite": ["core", "react", "preact", "vue", "svelte", "solid"],
    "tests/consumers/angular": ["core", "angular"],
  };

  it.each(Object.entries(sites))("%s locks one @paidia/core, from the store", (site, ids) => {
    const read = (file: string) => readFileSync(join(root, site, file), "utf8");
    const lock = JSON.parse(read("package-lock.json")) as {
      packages: Record<string, { resolved?: string; peerDependencies?: Record<string, string> }>;
    };
    const cores = Object.keys(lock.packages).filter((key) =>
      key.endsWith(`node_modules/${names.core}`),
    );
    expect(cores).toEqual([`node_modules/${names.core}`]);
    const manifest = JSON.parse(read("package.json")) as { dependencies: Record<string, string> };
    for (const id of ids) {
      expect(manifest.dependencies[names[id as "core"]]).toBe(`file:.paidia-${id}`);
      expect(lock.packages[`node_modules/${names[id as "core"]}`]?.resolved).toBe(
        `file:.paidia-${id}`,
      );
    }
    expect(Object.keys(lock.packages).filter((key) => /node_modules\/paidia$/.test(key))).toEqual(
      [],
    );
    expect(read("package-lock.json")).not.toContain("/nix/store");
  });
});
