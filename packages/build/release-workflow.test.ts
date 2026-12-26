import { spawnSync } from "node:child_process";
import {
  closeSync,
  mkdirSync,
  mkdtempSync,
  openSync,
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

// The workflow runs the dev shell's Node.js and npm, so only there is something to compare.
const skipped =
  process.execPath.startsWith("/nix/store/") || process.env["NIX_BUILD_TOP"]
    ? ""
    : " (skipped: this Node.js is not the dev shell's)";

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

  it.skipIf(skipped)(
    `runs the Node.js and npm the dev shell has, by absolute path${skipped}`,
    () => {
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
    },
  );

  it.skipIf(skipped)(
    `runs npm as the job sets it up, with no setting of the environment or a file${skipped}`,
    () => {
      const lines = script(step(jobs(workflow).get("publish") ?? "", "Stage each package")).split(
        "\n",
      );
      // What the job runs between fetching the store paths and its first call of npm.
      const from = lines.findIndex((l) => l.includes("nix-store --realise"));
      const to = lines.findIndex((l) => l.startsWith("have=$(npm --version)"));
      expect(from).toBeGreaterThanOrEqual(0);
      expect(to).toBeGreaterThan(from);
      const setup = lines.slice(from + 1, to).join("\n");
      const dir = mkdtempSync(join(tmpdir(), "release-npm-"));
      // A `.npmrc` in the home directory, in the working directory (a checkout) and in a project
      // above the job's stage directory; each sets what npm's default would be.
      const home = join(dir, "home");
      const temp = join(dir, "temp");
      const work = join(dir, "work");
      for (const d of [home, temp, work]) mkdirSync(d);
      for (const d of [dir, work]) writeFileSync(join(d, "package.json"), "{}\n");
      writeFileSync(join(home, ".npmrc"), "init-license=from-home\n");
      writeFileSync(join(work, ".npmrc"), "init-license=from-cwd\n");
      writeFileSync(join(dir, ".npmrc"), "init-license=from-project\n");
      // A setting whose variable bash cannot unset: its name holds `/` and `:`.
      const scoped = "//example.invalid/:always-auth";
      // To a file: npm exits before a pipe takes the error it prints while it reads its configuration.
      const stderr = openSync(join(dir, "stderr"), "w");
      try {
        const ran = spawnSync(
          "bash",
          [
            "-e",
            "-c",
            `${setup}\nnpm --version\nnpm stage --help > /dev/null\nnpm config get init-license\nnpm config get ${scoped}`,
          ],
          {
            cwd: work,
            encoding: "utf8",
            stdio: ["ignore", "pipe", stderr],
            env: {
              PATH: process.env["PATH"] ?? "",
              HOME: home,
              RUNNER_TEMP: temp,
              CI: "true",
              npm_config_init_license: "from-env",
              NPM_CONFIG_INIT_LICENSE: "from-ENV",
              "npm_config_init-license": "from-dash",
              [`npm_config_${scoped}`]: "from-slash",
              NODE_STORE: storePathOf(process.execPath),
              NPM_STORE: storePathOf(onPath("npm")),
            },
          },
        );
        expect(readFileSync(join(dir, "stderr"), "utf8")).toBe("");
        expect(ran.status).toBe(0);
        expect(ran.stdout).toMatch(/^\d+\.\d+\.\d+\nISC\nundefined\n$/);
      } finally {
        closeSync(stderr);
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  it("validates the dist-tag, passes it as --tag=<value> and fixes npm's configuration", () => {
    const run = script(step(jobs(workflow).get("publish") ?? "", "Stage each package"));
    expect(run).toMatch(/case "\$DIST_TAG" in\s+latest \| next\) ;;\s+\*\) .*exit 1/);
    expect(run).toContain('--tag="$DIST_TAG"');
    expect(run).not.toMatch(/--tag "/);
    expect(run).toContain('--userconfig="$RUNNER_TEMP/npm-user"');
    expect(run).toContain('--globalconfig="$RUNNER_TEMP/npm-global"');
    expect(run).toContain("--registry=https://registry.npmjs.org/");
    expect(run).toContain("--ignore-scripts");
    // From an empty directory outside the artifact; the artifact's files are named by path.
    expect(run).toContain('cd -- "$RUNNER_TEMP/stage"');
    expect(step(jobs(workflow).get("publish") ?? "", "Stage each package")).not.toMatch(
      /working-directory/,
    );
  });
});

describe("the loop that stages", () => {
  const run = script(step(jobs(workflow).get("publish") ?? "", "Stage each package"));
  const loop = run.slice(run.indexOf("integrity() {"));

  // `npm` is a function that has published `core` with these bytes and `data` with others, and
  // refuses `react`.
  function stage(files: string[]) {
    const dir = mkdtempSync(join(tmpdir(), "release-stage-"));
    try {
      mkdirSync(join(dir, "release"));
      for (const f of files) writeFileSync(join(dir, "release", f), f);
      writeFileSync(join(dir, "release/SHA512SUMS"), files.map((f) => `0  ${f}\n`).join(""));
      const npm = `npm() {
        case "$*" in
          "view @paidia/core@1.0.0-rc.1 dist.integrity") integrity "$GITHUB_WORKSPACE/release/paidia-core-1.0.0-rc.1.tgz" ;;
          "view @paidia/data@"*) echo sha512-other ;;
          view*) return 1 ;;
          *react*) return 1 ;;
          *) echo "$3 $4 $5" ;;
        esac
      }`;
      mkdirSync(join(dir, "node/bin"), { recursive: true });
      symlinkSync(process.execPath, join(dir, "node/bin/node"));
      return spawnSync("bash", ["-e", "-c", `${npm}\n${loop}`], {
        encoding: "utf8",
        // On a pipe Node.js makes, bash takes itself for a remote shell's and reads ~/.bashrc.
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          PATH: process.env["PATH"] ?? "",
          GITHUB_WORKSPACE: dir,
          NODE_STORE: join(dir, "node"),
          DIST_TAG: "next",
        },
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  const files = (...ids: string[]) => ids.map((id) => `paidia-${id}-1.0.0-rc.1.tgz`);

  it("leaves alone what is published with the same tarball, and stages the rest", () => {
    const { status, stdout, stderr } = stage(files("core", "data", "vue"));
    expect(stderr).toBe("");
    expect(status).toBe(0);
    expect(stdout.split("\n")).toEqual([
      "published already: @paidia/core@1.0.0-rc.1",
      expect.stringMatching(/paidia-data-1\.0\.0-rc\.1\.tgz --tag=next --access=public$/),
      expect.stringMatching(/paidia-vue-1\.0\.0-rc\.1\.tgz --tag=next --access=public$/),
      "",
    ]);
  });

  it("goes on after one that npm refuses, and fails at the end", () => {
    const { status, stdout, stderr } = stage(files("react", "vue"));
    expect(status).toBe(1);
    expect(stdout).toContain("paidia-vue-");
    expect(stderr).toBe("not staged: paidia-react-1.0.0-rc.1.tgz\n");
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

describe("the job that makes the release", () => {
  const job = jobs(workflow).get("release") ?? "";

  /** What the job asks of `gh` where these releases are there, a line of tag and `isDraft` each. */
  function run(...releases: string[]): string[] {
    const gh = `gh() {
      if [ "$2" = list ]; then printf '%s\\n' "$RELEASES"; else echo "$*"; fi
    }`;
    const { status, stdout, stderr } = spawnSync(
      "bash",
      ["-e", "-c", `${gh}\n${script(step(job, "The draft"))}`],
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          PATH: process.env["PATH"] ?? "",
          GITHUB_REPOSITORY: "o/r",
          TAG: "v1.0.0-rc.2",
          VERSION: "1.0.0-rc.2",
          RELEASES: releases.join("\n"),
        },
      },
    );
    expect(stderr).toBe("");
    expect(status).toBe(0);
    return stdout.trimEnd().split("\n");
  }
  const draft =
    "release create v1.0.0-rc.2 --repo o/r --draft --verify-tag --prerelease --title v1.0.0-rc.2 --notes-file release/release-notes.md release/SHA512SUMS";

  it("makes a draft, and never publishes one", () => {
    expect(run()).toEqual([draft]);
    expect(run("v1.0.0-rc.1 false", "protocol-v1.0.0-rc.2 true")).toEqual([draft]);
    expect(job).not.toContain("--draft=false");
  });

  it("puts it in the place of the one that an earlier run left", () => {
    const gone = "release delete v1.0.0-rc.2 --repo o/r --yes";
    expect(run("v1.0.0-rc.2 true", "v1.0.0-rc.1 false")).toEqual([gone, draft]);
  });

  it("leaves a published release alone", () => {
    expect(run("v1.0.0-rc.2 true", "v1.0.0-rc.2 false")).toEqual([
      "published already: v1.0.0-rc.2",
    ]);
  });
});

describe("the header", () => {
  const header = workflow.slice(0, workflow.indexOf("\nname: release"));

  it("lists the settings the release rests on, and what the maintainer does", () => {
    expect(header).toMatch(
      /trusted publisher[^\n]*\n?[^\n]*may stage only: no direct publish, no dist-tag/,
    );
    expect(header).toMatch(/environment `npm' has required reviewers and a deployment rule/);
    expect(header).toMatch(/tags `v\*' and `protocol-v\*'/);
    expect(header).toMatch(/tag ruleset on `v\*' and `protocol-v\*'/);
    expect(header).toMatch(
      /at the tag:[\s\S]*nix build \.#npm-tarballs[\s\S]*npm-staged\.ts[\s\S]*approve on npmjs\.com[\s\S]*publish the draft/,
    );
  });

  it("says the literal path pins what the cache's signature binds", () => {
    expect(header).toContain("the literal path in this file is what pins it");
    expect(header).not.toMatch(/which Nix checks by its signature/);
  });
});
