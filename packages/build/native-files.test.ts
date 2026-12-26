// SPDX-License-Identifier: MIT OR Apache-2.0
import { chmod, mkdir, mkdtemp, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { save, scratch } from "./native-files.ts";

const work = () => mkdtemp(join(tmpdir(), "scratch-"));

it("removes a directory before the next is made, and tries again what could not be removed", async () => {
  const dir = await work();
  const directories = scratch(dir);
  const first = await directories.make("run-");
  await Promise.all(Array.from({ length: 300 }, (_, i) => writeFile(join(first, `${i}`), "")));
  directories.remove(first);
  const second = await directories.make("run-");
  expect(await readdir(dir)).toEqual([second.split("/").at(-1)]);

  // Nothing can be removed from a directory that may not be written.
  await chmod(dir, 0o500);
  directories.remove(second);
  await expect(directories.make("run-")).rejects.toThrow(/EACCES/);
  await chmod(dir, 0o700);
  const third = await directories.make("run-");
  expect(await readdir(dir)).toEqual([third.split("/").at(-1)]);
});

it("writes a new file only, never through a link that lies there", async () => {
  const dir = await work();
  await mkdir(join(dir, "run"));
  await writeFile(join(dir, "other"), "kept");
  await symlink("../other", join(dir, "run", "main.txt"));
  await expect(save(join(dir, "run"), "main.txt", "code")).rejects.toThrow(/EEXIST/);
  expect(await readFile(join(dir, "other"), "utf8")).toBe("kept");
});
