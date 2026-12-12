// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The command lines' view of a sandbox (`paidia serve --sandbox`, the
 * remote's own `cli.ts`): a name and a few paths in, a `Sandbox` out; and a
 * limits file in, `LimitSettings` out.
 */
import { readFile } from "node:fs/promises";
import { bubblewrap } from "./bubblewrap.ts";
import { type LimitSettings, readSettings } from "./limits.ts";
import { type Sandbox, unsafeProcess } from "./sandbox.ts";

export const SANDBOX_NAMES = ["bubblewrap", "unsafe-process"] as const;

export interface SandboxFlags {
  sandbox?: string | undefined;
  /** The seccomp filter file (bubblewrap); default `$PAIDIA_SECCOMP`. */
  seccomp?: string | undefined;
  /** The `bwrap` program; default `$PAIDIA_BWRAP` or `bwrap` on PATH. */
  bwrap?: string | undefined;
  /** The cgroup for jails; default the delegated one. */
  cgroup?: string | undefined;
}

/** The sandbox a flag names; throws with the fix when it cannot be made. */
export function sandboxFromFlags(flags: SandboxFlags): Sandbox {
  switch (flags.sandbox) {
    case "unsafe-process":
      return unsafeProcess();
    case "bubblewrap": {
      const seccomp = flags.seccomp ?? process.env["PAIDIA_SECCOMP"];
      if (!seccomp)
        throw new Error(
          "--sandbox bubblewrap needs the seccomp filter: --seccomp <file> (or PAIDIA_SECCOMP); the Nix package holds one",
        );
      const bwrap = flags.bwrap ?? process.env["PAIDIA_BWRAP"];
      return bubblewrap({
        seccomp,
        ...(bwrap ? { bwrap } : {}),
        ...(flags.cgroup ? { cgroupRoot: flags.cgroup } : {}),
      });
    }
    default:
      throw new Error(
        `--sandbox is one of ${SANDBOX_NAMES.join(", ")}${flags.sandbox ? `, not ${flags.sandbox}` : ""}`,
      );
  }
}

/**
 * Limits from a JSON file (./limits.ts): any of `RemoteLimits`' fields, and `caps`, `defaults`
 * and `floors` as partial objects that are merged into the built-in ones. An unknown key or a
 * number out of its range throws, naming the file and the key; a file that is not JSON throws
 * with its name alone.
 */
export async function readLimits(file: string): Promise<LimitSettings> {
  let value: unknown;
  try {
    value = JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    // JSON's own message quotes the file: no part of a file named by mistake is printed.
    if (error instanceof SyntaxError) throw new Error(`${file}: not JSON`);
    throw error;
  }
  return readSettings(value, file);
}
