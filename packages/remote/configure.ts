// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * From the settings (./settings.ts) to a remote that can start (`ListenOptions`, ./listen.ts): the
 * jail with its programs, and the ticket secrets read from their files. `paidia-remote` does this
 * at its start, and so may a program of your own that reads the same file (`listenOptions`).
 */
import { readFile } from "node:fs/promises";
import { bubblewrap } from "./bubblewrap.ts";
import type { ListenOptions } from "./listen.ts";
import { type Sandbox, unsafeProcess } from "./sandbox.ts";
import { LISTEN, readListen, type Settings, settingsFaults } from "./settings.ts";

/** The jail the settings name; throws with the fix when it cannot be made. */
function jailOf(settings: Settings): Sandbox {
  if (settings.jail === "unsafe-process") return unsafeProcess();
  const program = (given: string | undefined, variable: string) => given ?? process.env[variable];
  const seccomp = program(settings.seccomp, "PAIDIA_SECCOMP");
  if (!seccomp)
    throw new Error(
      "jail bubblewrap needs the seccomp filter: seccomp, --seccomp <file> or $PAIDIA_SECCOMP; the Nix package brings one",
    );
  const landlock = program(settings.landlock, "PAIDIA_LANDLOCK");
  if (!landlock)
    throw new Error(
      "jail bubblewrap needs the Landlock launcher: landlock, --landlock <file> or $PAIDIA_LANDLOCK; the Nix package brings one",
    );
  const bwrap = program(settings.bwrap, "PAIDIA_BWRAP");
  return bubblewrap({
    seccomp,
    landlock,
    ...(bwrap ? { bwrap } : {}),
    ...(settings.cgroup === undefined ? {} : { cgroupRoot: settings.cgroup }),
  });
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

/** What `listen()` takes, from settings: checks them, and reads the secrets. Throws one line per fault. */
export const listenOptions = (settings: Settings): Promise<ListenOptions> =>
  listenOptionsWith(settings, false);

/** `listenOptions`; `site`: the remote stands beside a site on this machine (`paidia-remote --site`). */
export async function listenOptionsWith(settings: Settings, site: boolean): Promise<ListenOptions> {
  const faults = settingsFaults(settings, site);
  if (faults.length > 0) throw new Error(faults.join("\n"));
  const { ticketSecretFile, previousTicketSecretFile } = settings;
  const { host, port } = readListen(settings.listen ?? LISTEN) as { host: string; port: number };
  const tickets: ListenOptions["tickets"] =
    settings.tickets === "off"
      ? "off"
      : ticketSecretFile === undefined
        ? undefined
        : {
            secret: await readSecretFile(ticketSecretFile),
            ...(previousTicketSecretFile === undefined
              ? {}
              : { previousSecret: await readSecretFile(previousTicketSecretFile) }),
            required: settings.tickets !== "optional",
          };
  const { mounts, trustedProxies, publicUrl, source, controlSocket, limits } = settings;
  return {
    engines: settings.engines ?? [],
    origins: settings.origins ?? [],
    sandbox: jailOf(settings),
    host,
    port,
    maintenance: settings.maintenance === true,
    logStderr: settings.logStderr === true,
    ...(tickets === undefined ? {} : { tickets }),
    ...(mounts === undefined ? {} : { mounts }),
    ...(trustedProxies === undefined ? {} : { trustedProxies }),
    ...(publicUrl === undefined ? {} : { publicUrl }),
    ...(source === undefined ? {} : { source }),
    ...(controlSocket === undefined ? {} : { controlSocket }),
    ...(limits === undefined ? {} : { limits }),
  };
}
