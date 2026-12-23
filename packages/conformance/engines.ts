/**
 * Starts the remote's program over an engines directory, for `paidia check --engines`,
 * `exercises` and `pages`, and for the tests. The remote is AGPL-3.0-or-later while the rest is MIT
 * OR Apache-2.0, so nothing here imports it: it runs as a program of its own, which prints where it
 * listens and the secret its tickets are signed with (docs/remote.md, "Try it on your machine").
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { signRemoteTicket } from "../protocol/remote.ts";
import type { RemoteOptions } from "./remote-host.ts";

/** A remote started on loopback over an engines directory, and how to stop it. */
export interface StartedEngines {
  /** The remote as the options name one: its URL, a ticket for each connection, the directory. */
  remote: RemoteOptions;
  close(): Promise<void>;
}

/**
 * The remote's program: this repository's, else the one of `@paidia/remote` installed beside this
 * package, else `paidia-remote` on the path. Only its place is asked for: nothing of it is loaded.
 */
function program(): [string, ...string[]] {
  const own = fileURLToPath(new URL("../remote/cli.ts", import.meta.url));
  if (existsSync(own)) return [process.execPath, own];
  try {
    const installed = fileURLToPath(new URL("./cli.js", import.meta.resolve("@paidia/remote")));
    if (existsSync(installed)) return [process.execPath, installed];
  } catch {
    // Not installed here.
  }
  return ["paidia-remote"];
}

/**
 * Starts a remote on a loopback port over `engines` (`paidia engines`), with the jail that holds
 * nothing (`unsafe-process`) and a ticket secret of its own (D71): what `paidia check --engines`
 * runs on. It takes only a client that sends no `Origin`, as Node's. The remote stops when its
 * stdin closes, so it ends with this process however this one ends, also when it is killed.
 */
export async function startEngines(engines: string): Promise<StartedEngines> {
  const [command, ...args] = program();
  const child = spawn(
    command,
    [
      ...args,
      engines,
      "--jail",
      "unsafe-process",
      "--listen",
      "127.0.0.1:0",
      "--stop-on-stdin-close",
    ],
    { stdio: ["pipe", "pipe", "pipe"] },
  );
  // The pipe is written to by nobody: a child that is gone already must not fail this process.
  child.stdin.on("error", () => {});
  const ended = new Promise<void>((resolve) => {
    child.once("error", () => resolve());
    child.once("close", () => resolve());
  });
  const [url, secret] = await new Promise<[string, Buffer]>((resolve, reject) => {
    let out = "";
    let err = "";
    child.stdout.setEncoding("utf8").on("data", (text: string) => {
      out += text;
      const found = /^listening (\S+)\nsecret ([0-9a-f]+)$/m.exec(out);
      if (found) resolve([found[1] as string, Buffer.from(found[2] as string, "hex")]);
    });
    child.stderr.setEncoding("utf8").on("data", (text: string) => {
      // Its reason, if it does not start; then its log, which nobody reads here.
      if (err.length < 10_000) err += text;
    });
    child.once("error", (error: NodeJS.ErrnoException) =>
      reject(
        error.code === "ENOENT"
          ? new Error(
              "an engines directory needs the remote's program, paidia-remote: install @paidia/remote beside this package, or put its paidia-remote on the path (it is AGPL-3.0-or-later, so @paidia/core does not include it); or name a remote that runs (--remote, or startPackage's remote)",
            )
          : error,
      ),
    );
    child.once("close", (code) =>
      reject(new Error(`${engines}: the remote did not start (exit ${code}):\n${err.trim()}`)),
    );
  });
  return {
    remote: {
      url,
      ticket: () => signRemoteTicket(new Uint8Array(secret), { ttlSeconds: 60, audience: url }),
      engines,
    },
    async close() {
      child.stdin.end();
      await ended;
    },
  };
}
