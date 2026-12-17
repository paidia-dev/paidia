import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

// What `.github/workflows/release.yml` lets the job with the OIDC token run (D82, D102): the
// workflow names its tools itself, and its inputs are checked there.
const workflow = readFileSync(
  join(import.meta.dirname, "../../.github/workflows/release.yml"),
  "utf8",
);

/** The text of each job, by id. */
function jobs(text: string): Map<string, string> {
  const body = text.slice(text.indexOf("\njobs:\n") + 7);
  const parts = body.split(/^ {2}([a-z][a-z-]*):$/m);
  const out = new Map<string, string>();
  for (let i = 1; i < parts.length; i += 2) out.set(parts[i] ?? "", parts[i + 1] ?? "");
  return out;
}

/** A step's text (from its `- name:` line to the next step), by the start of its name. */
function step(job: string, name: string): string {
  const parts = job.split(/^ {6}- /m);
  const found = parts.find((p) => p.startsWith(`name: ${name}`));
  if (found === undefined) throw new Error(`no step named ${name}`);
  return found;
}

/** The lines of a step's `run: |` block, dedented. */
function script(stepText: string): string {
  const lines = stepText.split("\n");
  const at = lines.findIndex((l) => l.trim() === "run: |");
  const out: string[] = [];
  for (const l of lines.slice(at + 1)) {
    if (l.trim() !== "" && !l.startsWith("          ")) break;
    out.push(l.slice(10));
  }
  return out.join("\n");
}

const tokenJobs = [...jobs(workflow)].filter(([, text]) => /^\s+id-token: write\b/m.test(text));

/** The store path (first four parts) a command resolves to on this machine's PATH. */
function storePathOf(file: string): string {
  return realpathSync(file).split("/").slice(0, 4).join("/");
}

function onPath(name: string): string {
  for (const dir of (process.env["PATH"] ?? "").split(delimiter)) {
    try {
      return realpathSync(join(dir, name));
    } catch {}
  }
  throw new Error(`${name} is not on PATH`);
}

describe("the job that holds the OIDC token", () => {
  it("is the publish job alone", () => {
    expect(tokenJobs.map(([id]) => id)).toEqual(["publish"]);
  });

  it("takes from another job only a train, a version or a dist-tag, matched against a pattern", () => {
    for (const [, job] of tokenJobs) {
      for (const m of job.matchAll(/\$\{\{[^}]*\bneeds\.[^}]*\}\}/g)) {
        expect(m[0]).toMatch(/needs\.[a-z-]+\.outputs\.(train|version|dist_tag)\s*\}\}$/);
        // Its variable is tested in the same job, against a literal pattern.
        const variable = job
          .slice(0, job.indexOf(m[0]))
          .split("\n")
          .pop()
          ?.match(/^\s+([A-Z_]+):/)?.[1];
        expect(variable, m[0]).toBeDefined();
        expect(job, m[0]).toMatch(
          new RegExp(
            `(case "\\$${variable}" in|\\[\\[ \\$${variable} =~|grep -Eqx? .*\\$${variable})`,
          ),
        );
      }
      expect(job).not.toMatch(/\bneeds\.[a-z-]+\.(?!outputs\.)/);
    }
  });

  it("runs no code of the repository and no tool another job named", () => {
    for (const [, job] of tokenJobs) {
      expect(job).not.toMatch(/actions\/checkout|nix develop|nix run|nix build|\bnpx\b|npm ci/);
      expect(job).not.toMatch(/GITHUB_PATH|\bPATH=|steps\.npm\./);
      for (const m of job.matchAll(/^\s+uses: (\S+)/gm))
        expect(m[1], "an action is pinned to a commit").toMatch(/@[0-9a-f]{40}$/);
    }
  });

  it("runs the Node.js and npm the dev shell has, by absolute path", () => {
    const stage = step(jobs(workflow).get("publish") ?? "", "Stage each package");
    const node = stage.match(/^\s+NODE_STORE: (\/nix\/store\/\S+)$/m)?.[1];
    const npm = stage.match(/^\s+NPM_STORE: (\/nix\/store\/\S+)$/m)?.[1];
    expect(node).toMatch(/^\/nix\/store\/[0-9a-z]{32}-nodejs-slim-[0-9.]+$/);
    expect(npm).toMatch(/^\/nix\/store\/[0-9a-z]{32}-nodejs-slim-[0-9.]+-npm$/);
    // The test runs on the dev shell's Node.js and npm (`tests`, the flake's `unit` check).
    expect(node).toBe(storePathOf(process.execPath));
    expect(npm).toBe(storePathOf(onPath("npm")));
    const run = script(stage);
    expect(run).toContain(
      '"$NODE_STORE/bin/node" "$NPM_STORE/lib/node_modules/npm/bin/npm-cli.js"',
    );
    expect(run).not.toMatch(/export PATH|PATH=/);
  });

  it("validates the dist-tag, passes it as --tag=<value> and fixes npm's configuration", () => {
    const run = script(step(jobs(workflow).get("publish") ?? "", "Stage each package"));
    expect(run).toMatch(/case "\$DIST_TAG" in\s+latest \| next\) ;;\s+\*\) .*exit 1/);
    expect(run).toContain('--tag="$DIST_TAG"');
    expect(run).not.toMatch(/--tag "/);
    expect(run).toContain("--userconfig=/dev/null");
    expect(run).toContain("--globalconfig=/dev/null");
    expect(run).toContain("--registry=https://registry.npmjs.org/");
    expect(run).toContain("--ignore-scripts");
    // From an empty directory outside the artifact; the artifact's files are named by path.
    expect(run).toContain('cd -- "$RUNNER_TEMP/stage"');
    expect(step(jobs(workflow).get("publish") ?? "", "Stage each package")).not.toMatch(
      /working-directory/,
    );
  });
});

describe("the artifact's allowed set", () => {
  const publish = jobs(workflow).get("publish") ?? "";
  const check = script(step(publish, "The artifact holds"));
  const dirs: string[] = [];
  afterAll(() => {
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
  });

  function run(setup: (dir: string) => void): number | null {
    const dir = mkdtempSync(join(tmpdir(), "release-artifact-"));
    dirs.push(dir);
    writeFileSync(join(dir, "SHA512SUMS"), "");
    writeFileSync(join(dir, "release-notes.md"), "");
    writeFileSync(join(dir, "paidia-core-1.0.0-rc.1.tgz"), "");
    setup(dir);
    return spawnSync("bash", ["-c", check], {
      cwd: dir,
      env: { PATH: process.env["PATH"] ?? "", VERSION: "1.0.0-rc.1" },
    }).status;
  }

  it("takes the tarballs of the version, SHA512SUMS and release-notes.md", () => {
    expect(run(() => {})).toBe(0);
  });

  it("refuses any other file, a directory, a link, a hidden file or another version", () => {
    expect(run((d) => writeFileSync(join(d, ".npmrc"), "registry=http://x/"))).toBe(1);
    expect(run((d) => writeFileSync(join(d, "package.json"), "{}"))).toBe(1);
    expect(run((d) => mkdirSync(join(d, "node_modules")))).toBe(1);
    expect(run((d) => symlinkSync("/etc/passwd", join(d, "paidia-x-1.0.0-rc.1.tgz")))).toBe(1);
    expect(run((d) => writeFileSync(join(d, "paidia-core-1.0.0.tgz"), ""))).toBe(1);
    expect(run((d) => rmSync(join(d, "release-notes.md")))).toBe(1);
  });
});

describe("the header", () => {
  const header = workflow.slice(0, workflow.indexOf("\nname: release"));

  it("lists the four settings the release rests on", () => {
    expect(header).toMatch(
      /trusted publisher[^\n]*\n?[^\n]*may stage only: no direct publish, no dist-tag/,
    );
    expect(header).toMatch(/environment `npm' has required reviewers and a deployment rule/);
    expect(header).toMatch(/tags `v\*' and `protocol-v\*'/);
    expect(header).toMatch(/tag ruleset on `v\*' and `protocol-v\*'/);
    expect(header).toMatch(/integrity[\s\S]*nix build \.#npm-tarballs[\s\S]*at the tag/);
  });

  it("says the literal path pins what the cache's signature binds", () => {
    expect(header).toContain("the literal path in this file is what pins it");
    expect(header).not.toMatch(/which Nix checks by its signature/);
  });
});
