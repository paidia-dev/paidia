// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The command lines' view of a sandbox (`paidia serve --sandbox`, the
 * remote's own `cli.ts`): a name and a few paths in, a `Sandbox` out; and a
 * limits file in, `LimitSettings` out; and a ticket secret file in, its bytes out.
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
  /** The Landlock launcher (bubblewrap); default `$PAIDIA_LANDLOCK`. */
  landlock?: string | undefined;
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
      const landlock = flags.landlock ?? process.env["PAIDIA_LANDLOCK"];
      if (!landlock)
        throw new Error(
          "--sandbox bubblewrap needs the Landlock launcher: --landlock <file> (or PAIDIA_LANDLOCK)",
        );
      return bubblewrap({
        seccomp,
        landlock,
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

/** The fewest bytes a secret file holds once decoded. */
export const SECRET_FILE_MIN_BYTES = 32;

/**
 * The ticket secret in a file: hex (an even count of `0-9a-f`, with at most one newline after it)
 * that decodes to at least `SECRET_FILE_MIN_BYTES` bytes. Anything else throws naming the file and
 * quoting none of it: base64, a `0x` prefix, spaces or a short key would otherwise decode to a
 * key a forger can guess or to none.
 */
export async function readSecretFile(file: string): Promise<Uint8Array> {
  const text = await readFile(file, "utf8");
  const hex = /^([0-9a-fA-F]*)\n?$/.exec(text)?.[1];
  if (hex === undefined || hex.length % 2 !== 0 || hex.length / 2 < SECRET_FILE_MIN_BYTES)
    throw new Error(
      `${file}: the secret is not hex of at least ${SECRET_FILE_MIN_BYTES} bytes (${SECRET_FILE_MIN_BYTES * 2} hex digits, one newline at most after them)`,
    );
  return new Uint8Array(Buffer.from(hex, "hex"));
}
