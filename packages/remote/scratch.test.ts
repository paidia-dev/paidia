// SPDX-License-Identifier: AGPL-3.0-or-later
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it, onTestFinished, vi } from "vitest";
import { clearDeadFolders, scratchFolder } from "./scratch.ts";

it.runIf(process.platform === "linux")(
  "takes away the folder of a program that was killed, and no other (D71)",
  async () => {
    const folders = await mkdtemp(join(tmpdir(), "folders-"));
    onTestFinished(() => rm(folders, { recursive: true, force: true }));
    vi.stubEnv("TMPDIR", folders);
    onTestFinished(() => void vi.unstubAllEnvs());
    const maker = spawn(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `import { scratchFolder } from ${JSON.stringify(pathToFileURL(join(import.meta.dirname, "scratch.ts")).href)};
         console.log(scratchFolder("jail"));
         setTimeout(() => {}, 30000);`,
      ],
      { stdio: ["ignore", "pipe", "ignore"] },
    );
    const [said] = (await once(maker.stdout, "data")) as [Buffer];
    const dead = said.toString().trim();
    await writeFile(join(dead, "left"), "");

    // Its maker runs.
    await clearDeadFolders();
    expect(await readdir(folders)).toEqual([basename(dead)]);

    maker.kill("SIGKILL");
    await once(maker, "exit");
    const own = basename(scratchFolder("args"));
    const [, , boot, space, pid, start] = own.split("-") as string[];
    const gone = basename(dead).split("-")[4];
    const reused = `paidia-jail-${boot}-${space}-${pid}-${Number(start) - 1}-abcdef`;
    const kept = [
      own,
      // Of another boot or namespace, whose processes this one cannot see; not a name of ours; no folder.
      `paidia-jail-${boot === "00000000" ? "1" : "0"}0000000-${space}-${gone}-${start}-abcdef`,
      `paidia-jail-${boot}-1-${gone}-${start}-abcdef`,
      "paidia-jail-abcdef",
      `paidia-jail-${boot}-${space}-${gone}-${start}-abcdef-mine`,
    ];
    for (const name of [reused, ...kept.slice(1)]) await mkdir(join(folders, name));
    const link = `paidia-jail-${boot}-${space}-${gone}-${start}-uvwxyz`;
    await symlink(own, join(folders, link));
    await clearDeadFolders();
    expect((await readdir(folders)).sort()).toEqual([...kept, link].sort());
  },
);
