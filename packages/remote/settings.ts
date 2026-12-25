// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The remote's settings, described once (docs/plan.md D142). A row of `SETTINGS` is one setting:
 * its schema, the option that sets it on the command line, its default and what it does. From the
 * rows come the file `--config` reads (strict: a key no row names is refused), the options of
 * `paidia-remote`, and the table in docs/remote.md; the NixOS module writes that file and checks
 * it in the build with `--check-config`. The limits are rows of their own (./limits.ts) and stand
 * in the file alone.
 *
 * `readSettings` and `settingsFaults` judge what is written and open no other file, so a file can
 * be checked where the engines and the secret are not. What it takes to start (./configure.ts) is
 * read from the settings.
 */
import { readFile } from "node:fs/promises";
import { isIP } from "node:net";
import { own } from "../protocol/freeze.ts";
import {
  array,
  boolean,
  type Infer,
  number,
  object,
  oneOf,
  optional,
  type Schema,
  string,
  validate,
} from "../protocol/schema.ts";
import { isEveryAddress, isLoopbackHost, proxyFaults } from "./address.ts";
import { mountFaults, STORE } from "./engines.ts";
import { copyLimits, floorFaults, limitsSettingSchema, MAX_SECONDS, shapeOf } from "./limits.ts";

/** The kinds of jail. */
export const JAILS = ["bubblewrap", "unsafe-process"] as const;
/** Who may start an engine: only a reader with a ticket, one with a good ticket or none, anyone. */
export const TICKETS = ["required", "optional", "off"] as const;

/** One setting. */
export interface Setting {
  readonly schema: Schema<unknown>;
  /** Its option on the command line, without the dashes; none for the engines, which are arguments. */
  readonly option?: string;
  /** The option's value in the usage; none for a switch. */
  readonly value?: string;
  /** The option's own schema, where the setting is a list: each use of the option is one entry. */
  readonly list?: true;
  readonly default: string;
  readonly description: string;
}

const text = () => string({ minLength: 1, maxLength: 4096 });

export const SETTINGS = {
  engines: {
    schema: array(text()),
    list: true,
    default: "none: at least one is needed",
    description: "The directories of engines (`paidia engines`), each holding `<id>.<build>/`.",
  },
  origins: {
    schema: array(text()),
    option: "origin",
    value: "<origin>",
    list: true,
    default: "none: every page is refused",
    description:
      "The origins of the pages that may connect, to the character (`https://example.org`).",
  },
  listen: {
    schema: text(),
    option: "listen",
    value: "<host>:<port>",
    default: "`127.0.0.1:8081`",
    description:
      "Where to listen: an IP address or `localhost`, and a port. Port 0 is one the system picks.",
  },
  publicUrl: {
    schema: text(),
    option: "public-url",
    value: "<url>",
    default: "the address it listens on",
    description:
      "The URL the pages connect to (`wss://example.org/remote/`). A ticket's `aud` must equal it to the character, so tickets need it behind a proxy (`trustedProxies`) and where it listens on every address (`0.0.0.0`).",
  },
  tickets: {
    schema: oneOf(TICKETS),
    option: "tickets",
    value: TICKETS.join("|"),
    default: "`required` with `ticketSecretFile`; without it the start fails",
    description:
      "`required`: only a reader with a ticket starts an engine. `optional`: one without a ticket may too. `off`: anyone may; an open remote is something you write down.",
  },
  ticketSecretFile: {
    schema: text(),
    option: "ticket-secret-file",
    value: "<file>",
    default: "none",
    description:
      "The file with the secret that signs the tickets: at least 32 bytes as hex, one newline at most after them.",
  },
  previousTicketSecretFile: {
    schema: text(),
    option: "previous-ticket-secret-file",
    value: "<file>",
    default: "none",
    description:
      "A second secret whose tickets are good too, while a site moves from it to the new one.",
  },
  trustedProxies: {
    schema: array(text()),
    option: "trusted-proxy",
    value: "<cidr>",
    list: true,
    default: "none",
    description:
      "The addresses of the proxies in front, as ranges (`127.0.0.1/32`): their `X-Forwarded-For` says who the reader is.",
  },
  mounts: {
    schema: array(text()),
    option: "mount",
    value: "<path>",
    list: true,
    default: `\`${STORE}\``,
    description:
      "The host's directories an engine's closure may come from, read-only in its jail. Absolute, and no symlink.",
  },
  source: {
    schema: text(),
    option: "source",
    value: "<url>",
    default: "this repository",
    description:
      "Where the source of this remote is, which it tells its users. Set it if you changed the program (section 13 of the AGPL).",
  },
  controlSocket: {
    schema: text(),
    option: "control-socket",
    value: "<path>",
    default: "none",
    description:
      "The Unix socket (mode 0600) that `status`, `maintenance` and `drain` of this command talk to. By it a second start also sees that this remote runs, and leaves its sessions alone.",
  },
  maintenance: {
    schema: boolean(),
    option: "maintenance",
    default: "`false`",
    description: "Start in maintenance: new sessions are refused, with the time to try again.",
  },
  stopSeconds: {
    schema: number({ integer: true, minimum: 0, maximum: MAX_SECONDS }),
    option: "stop-seconds",
    value: "<seconds>",
    default: "`5`",
    description:
      "How long the sessions may finish after SIGTERM before they are ended. A second signal ends them at once.",
  },
  logStderr: {
    schema: boolean(),
    option: "log-stderr",
    default: "`false`",
    description:
      "Keep in the log what each engine writes to stderr, the last 4 KiB of a session. It can quote a reader's program.",
  },
  jail: {
    schema: oneOf(JAILS),
    option: "jail",
    value: JAILS.join("|"),
    default: "`bubblewrap`",
    description:
      "What holds an engine. `unsafe-process` holds nothing: a plain process with your rights, for trying an engine on your own machine. It listens on loopback only, and prints a ticket secret of its own.",
  },
  seccomp: {
    schema: text(),
    option: "seccomp",
    value: "<file>",
    default: "`$PAIDIA_SECCOMP`",
    description: "The jail's seccomp filter. The Nix package brings it.",
  },
  landlock: {
    schema: text(),
    option: "landlock",
    value: "<file>",
    default: "`$PAIDIA_LANDLOCK`",
    description: "The jail's Landlock launcher. The Nix package brings it.",
  },
  bwrap: {
    schema: text(),
    option: "bwrap",
    value: "<path>",
    default: "`$PAIDIA_BWRAP`, else `bwrap` on the path",
    description: "The bubblewrap program.",
  },
  cgroup: {
    schema: text(),
    option: "cgroup",
    value: "<dir>",
    default: "the one the service was given (`Delegate=yes`)",
    description: "The cgroup that holds the jails.",
  },
} as const satisfies Record<string, Setting>;

const settingsSchema = object(
  { ...shapeOf(SETTINGS), limits: optional(limitsSettingSchema) },
  { strict: true },
);

/** The settings of a remote, as its file holds them. */
export type Settings = Infer<typeof settingsSchema>;

/** The address a remote listens on when nothing says another. */
export const LISTEN = "127.0.0.1:8081";

/**
 * `<host>:<port>` in its parts, an IPv6 address without its brackets; undefined for anything else.
 * The host is an IP address or `localhost`: another name, or a number the system would read as an
 * address (`0`), would be judged here by its text and listened on by what it resolves to.
 */
export function readListen(listen: string): { host: string; port: number } | undefined {
  const [, bracketed, plain, digits] = /^(?:\[([^\]]+)\]|([^:[\]]+)):(\d{1,5})$/.exec(listen) ?? [];
  const host = bracketed ?? plain;
  const port = Number(digits);
  const family = host === undefined ? 0 : isIP(host);
  const known = bracketed === undefined ? family === 4 || host === "localhost" : family === 6;
  return host === undefined || !known || port > 65_535 ? undefined : { host, port };
}

/** Whether `text` is a URL of one of `protocols`. */
function isUrl(text: string, protocols: readonly string[]): boolean {
  return URL.canParse(text) && protocols.includes(new URL(text).protocol);
}

/** What is wrong with a list of origins, one line each. */
export function originFaults(origins: readonly string[]): string[] {
  return origins.flatMap((origin) =>
    origin === "*"
      ? ['origins: "*" is refused; list each origin']
      : URL.canParse(origin) && new URL(origin).origin === origin
        ? []
        : [
            `origins: ${JSON.stringify(origin)} is not an origin (\`https://example.org\`: no path, no slash at the end)`,
          ],
  );
}

/** The two ways to say who may start an engine, for a start that said neither. */
export const TICKETS_UNSAID =
  'nothing says who may start an engine: give a ticket secret (ticketSecretFile, --ticket-secret-file), or let anyone (tickets: "off", --tickets off)';

/**
 * What is wrong with the settings, one line each, from what they say alone: every fault that needs
 * no file to be seen, so that `--check-config` passes none that the start would find in the text.
 * `site`: the remote stands beside a site on this machine (`--site`), and then makes a secret of
 * its own.
 */
export function settingsFaults(settings: Settings, site = false): string[] {
  const faults: string[] = [];
  const say = (wrong: boolean, message: string) => {
    if (wrong) faults.push(message);
  };
  const { jail = "bubblewrap", listen = LISTEN, tickets, ticketSecretFile } = settings;
  const unsafe = jail === "unsafe-process";
  /** Whether it signs its tickets with a secret of its own where none is given. */
  const own = unsafe || site;
  say(!settings.engines?.length, "engines: names no directory of engines");
  faults.push(...originFaults(settings.origins ?? []));
  const at = readListen(listen);
  say(
    !at,
    `listen: ${JSON.stringify(listen)} is not <host>:<port> (${LISTEN}, [::1]:8081, localhost:8081): the host is an IP address or localhost`,
  );
  say(
    unsafe && at !== undefined && !isLoopbackHost(listen),
    `listen: jail unsafe-process holds nothing, so it listens on loopback only, not on ${at?.host}`,
  );
  say(
    site && at !== undefined && !isLoopbackHost(listen),
    `listen: --site is for this machine alone, so it listens on loopback only, not on ${at?.host}`,
  );
  say(
    site && (settings.publicUrl !== undefined || (settings.trustedProxies?.length ?? 0) > 0),
    "publicUrl, trustedProxies: --site is for this machine alone, with no proxy in front",
  );
  say(
    unsafe && (settings.trustedProxies?.length ?? 0) > 0,
    "trustedProxies: jail unsafe-process takes no proxy: it listens on loopback only",
  );
  say(
    unsafe && tickets !== undefined && tickets !== "required",
    `tickets: jail unsafe-process holds nothing, so every reader needs a ticket: not ${tickets}`,
  );
  say(
    settings.publicUrl !== undefined && !isUrl(settings.publicUrl, ["ws:", "wss:"]),
    `publicUrl: ${JSON.stringify(settings.publicUrl)} is no ws:// or wss:// URL`,
  );
  // The address it listens on is then not the one a page connects to, and no ticket would fit.
  const proxied = (settings.trustedProxies?.length ?? 0) > 0;
  say(
    ticketSecretFile !== undefined &&
      tickets !== "off" &&
      settings.publicUrl === undefined &&
      (proxied || (at !== undefined && isEveryAddress(at.host))),
    `publicUrl: tickets need it ${proxied ? "behind a proxy (trustedProxies)" : `where it listens on every address (${at?.host})`}: a ticket's aud must equal the URL the pages connect to`,
  );
  faults.push(...proxyFaults(settings.trustedProxies ?? []));
  if (settings.mounts !== undefined) faults.push(...mountFaults(settings.mounts));
  say(
    settings.source !== undefined && !isUrl(settings.source, ["http:", "https:"]),
    `source: ${JSON.stringify(settings.source)} is no http:// or https:// URL`,
  );
  if (ticketSecretFile === undefined) {
    say(tickets === undefined && !own, `tickets: ${TICKETS_UNSAID}`);
    say(
      !own && (tickets === "required" || tickets === "optional"),
      `tickets: ${tickets} needs ticketSecretFile`,
    );
    say(
      settings.previousTicketSecretFile !== undefined,
      "previousTicketSecretFile: needs ticketSecretFile, the new secret",
    );
  } else say(tickets === "off", "tickets: off, and ticketSecretFile names a secret: keep one");
  faults.push(...floorFaults(settings.limits ?? {}));
  return faults;
}

/**
 * `value` as settings: a copy of its own keys, checked, so that what was checked is what applies.
 * A fault throws, one line per problem, each after `name`: the file's path.
 */
export function readSettings(value: unknown, name: string): Settings {
  const copied =
    typeof value === "object" && value !== null && !Array.isArray(value) ? own(value) : value;
  if (copied !== value && Object.hasOwn(copied as object, "limits"))
    (copied as Record<string, unknown>)["limits"] = copyLimits(
      (copied as Record<string, unknown>)["limits"],
    );
  const checked = validate(settingsSchema, copied);
  if (checked.ok) return checked.value;
  throw new Error(
    checked.issues
      .map((issue) => `${name}: ${issue.path || "(root)"}: ${issue.message}`)
      .join("\n"),
  );
}

/** The settings in a JSON file. One that is not JSON throws with its name alone. */
export async function readSettingsFile(file: string): Promise<Settings> {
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
