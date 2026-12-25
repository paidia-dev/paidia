// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * `paidia-remote` as a table (`../build/cli-table.ts`, docs/plan.md D142): the program itself, which
 * runs a remote, and the commands that talk to one that runs through its control socket. The
 * program's options are the rows of `SETTINGS` (./settings.ts). `--help`, and the reference in
 * docs/remote.md, are printed from the table.
 */
import { execFile } from "node:child_process";
import { readdir, stat } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import {
  command,
  dispatch,
  type Io,
  type Option,
  type Program,
  UsageError,
} from "../build/cli-table.ts";
import { validate } from "../protocol/schema.ts";
import { listenOptionsWith } from "./configure.ts";
import { ask, type ControlRequest } from "./control.ts";
import { type Listening, listenWith } from "./listen.ts";
import { logLine } from "./log.ts";
import { type RemoteStatus, VERSION } from "./server.ts";
import {
  readSettingsFile,
  SETTINGS,
  type Setting,
  type Settings,
  settingsFaults,
} from "./settings.ts";
import { type Site, siteAddress, siteKey } from "./site.ts";

const rows = Object.entries(SETTINGS) as [keyof typeof SETTINGS, Setting][];

/** The settings' options, by the option's name. */
const SETTING_OPTIONS: Record<string, Option> = Object.fromEntries(
  rows.flatMap(([, row]): [string, Option][] =>
    row.option === undefined
      ? []
      : [
          [
            row.option,
            {
              description:
                row.default.startsWith("none") || row.value === undefined
                  ? row.description
                  : `${row.description} Default: ${row.default}.`,
              ...(row.value === undefined
                ? { type: "boolean" as const }
                : { type: "string" as const, value: row.value }),
              ...(row.list ? { multiple: true } : {}),
            },
          ],
        ],
  ),
);

/** The settings that a command line gives: each option checked by its row, under the option's name. */
function settingsOf(
  engines: string[],
  values: Readonly<Record<string, string | boolean | (string | boolean)[] | undefined>>,
): Settings {
  const settings: Record<string, unknown> = engines.length > 0 ? { engines } : {};
  for (const [name, row] of rows) {
    const given = row.option === undefined ? undefined : values[row.option];
    if (given === undefined) continue;
    // A number is written in digits; anything else is its text, which the schema refuses.
    const value = name === "stopSeconds" && /^\d+$/.test(String(given)) ? Number(given) : given;
    const checked = validate(row.schema, value);
    if (!checked.ok)
      throw new UsageError(
        `--${row.option}: ${checked.issues.map((issue) => issue.message).join("; ")}`,
      );
    settings[name] = value;
  }
  return settings as Settings;
}

/** Fails for an argument that is no directory: a word that was meant as a command, perhaps. */
async function checkDirectories(words: readonly string[]): Promise<void> {
  for (const word of words)
    if (!(await stat(word).catch(() => undefined))?.isDirectory())
      throw new UsageError(`${word} is no command and no directory of engines`);
}

/** When a remote stops. */
export interface Stop {
  /** Asked to stop: the sessions may finish, for `stopSeconds`. */
  asked: Promise<void>;
  /** Asked again: the sessions are ended now. */
  again: Promise<void>;
}

/**
 * The signals that stop a remote: SIGTERM, SIGINT, and SIGHUP of a terminal that closes. The first
 * asks, one after that asks again; a later one changes nothing. With `stdin`, the end of the
 * standard input asks too. No signal ends the program before its sessions, whose engines would
 * run on.
 */
function stopSignals(stdin: boolean): Stop {
  let ask = () => {};
  let askAgain = () => {};
  const stop: Stop = {
    asked: new Promise((resolve) => (ask = resolve)),
    again: new Promise((resolve) => (askAgain = resolve)),
  };
  let asked = false;
  const first = () => {
    asked = true;
    ask();
  };
  for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const)
    process.on(signal, () => (asked ? askAgain() : first()));
  // Whatever comes is read and dropped: only its end says something.
  if (stdin) process.stdin.once("end", first).once("error", first).resume();
  return stop;
}

/**
 * Tells systemd that the remote listens, where its unit asked to be told (`Type=notify`): what is
 * ordered after the unit then starts, and `systemctl start` says whether it did. Node has no Unix
 * datagram socket, so systemd's own program sends the word.
 */
async function sayReady(io: Io): Promise<void> {
  if (process.env["NOTIFY_SOCKET"] === undefined) return;
  try {
    await promisify(execFile)("systemd-notify", ["--ready"], { timeout: 10_000 });
  } catch (error) {
    const message = `systemd is not told that the remote is ready, and will end it if the unit has Type=notify: ${(error as Error).message.trim()}`;
    io.err(logLine({ event: "warning", time: new Date().toISOString(), message }));
  }
}

/** Runs a remote until `stop` says so: by default at a signal (`stopSignals`). */
export async function serve(
  settings: Settings,
  site: string | undefined,
  io: Io,
  stop: () => Stop = () => stopSignals(false),
): Promise<number> {
  const options = await listenOptionsWith(settings, site !== undefined);
  const { asked, again } = stop();
  const beside: Site | undefined =
    site === undefined ? undefined : { directory: site, key: siteKey() };
  const listening: Listening = await listenWith(
    { ...options, log: (event) => io.err(logLine(event)) },
    beside === undefined ? {} : { site: beside },
  );
  if (beside !== undefined) io.out(`site ${siteAddress(listening.url, beside.key)}`);
  // The jail that holds nothing is for a test or a try: whoever started it needs both.
  if (options.sandbox.unsafe) {
    io.out(`listening ${listening.url}`);
    if (options.tickets === undefined && listening.secret)
      io.out(`secret ${Buffer.from(listening.secret).toString("hex")}`);
  }
  await sayReady(io);
  await asked;
  await Promise.race([listening.remote.drain({ waitSeconds: settings.stopSeconds ?? 5 }), again]);
  await listening.close();
  return 0;
}

const MAIN = command({
  name: "",
  summary: "Runs a site's engines on this machine, each reader's in a jail of its own.",
  args: ["<engines-dir>…", "--config <file>"],
  details: [
    "The settings are in a file (`--config`, JSON), in options, or in both: an option wins over the\nfile, and an option given several times replaces the file's list. The limits are in the file\nalone. https://github.com/paidia-dev/paidia/blob/main/docs/remote.md describes each.",
    "Who may start an engine is said, never assumed: a ticket secret, or `--tickets off`. Without\neither it does not start.",
    "The log goes to stderr, one JSON object a line.",
    "SIGTERM, SIGINT or SIGHUP stops it once the sessions have finished, or after `--stop-seconds`;\na second one ends them at once.",
  ].join("\n\n"),
  options: {
    config: {
      type: "string",
      value: "<file>",
      description: "The settings, as JSON. A key that is no setting is an error.",
    },
    "check-config": {
      type: "boolean",
      description:
        "Check the settings and end: 0, or 1 with a line for each fault. It opens no other file, so neither the engines nor the secrets need to be there.",
    },
    site: {
      type: "string",
      value: "<dir>",
      description:
        "To try engines on your own machine: serve this built site too, with the remote at `/remote/` and a fresh ticket for its pages at `/remote/ticket`. On loopback only. Open the address it prints: the key in it lets that browser fetch tickets, which reaching the port does not.",
    },
    "stop-on-stdin-close": {
      type: "boolean",
      description:
        "Stop when the standard input closes, as at SIGTERM: for a program that starts the remote and must not leave it or its engines running, however it ends itself. What an engine leaves outside its own session (`setsid`), only a jail ends.",
    },
    ...SETTING_OPTIONS,
  } as {
    config: { type: "string"; description: string };
    "check-config": { type: "boolean"; description: string };
    site: { type: "string"; description: string };
    "stop-on-stdin-close": { type: "boolean"; description: string };
  } & Record<string, Option>,
  async run({ positionals, values }, io) {
    const { config, "check-config": check, site, "stop-on-stdin-close": stdin } = values;
    const given = settingsOf(positionals, values);
    const settings: Settings = {
      ...(config === undefined ? {} : await readSettingsFile(config)),
      ...given,
    };
    if (positionals.length === 0 && config === undefined)
      throw new UsageError("names no directory of engines, and no --config");
    if (check) {
      const faults = settingsFaults(settings, site !== undefined);
      for (const fault of faults) io.err(config === undefined ? fault : `${config}: ${fault}`);
      return faults.length > 0 ? 1 : 0;
    }
    await checkDirectories(positionals);
    return serve(settings, site, io, () => stopSignals(stdin === true));
  },
});

/** Where the NixOS module puts the sockets: `<name>/control.sock`, one an instance. */
const SOCKETS = "/run/paidia-remote";

const SOCKET = {
  socket: {
    type: "string",
    value: "<path>",
    description: `The remote's control socket (\`controlSocket\`). Default: \`$PAIDIA_REMOTE_SOCKET\`, else the one instance in \`${SOCKETS}\`.`,
  },
} as const;

/** The socket to talk to: the one that is named, or the only one there is. */
async function socketOf(named: string | undefined): Promise<string> {
  const given = named ?? process.env["PAIDIA_REMOTE_SOCKET"];
  if (given) return given;
  const instances = await readdir(SOCKETS).catch(() => []);
  const [only, ...more] = instances.map((name) => `${SOCKETS}/${name}/control.sock`);
  if (only === undefined)
    throw new Error(`no remote in ${SOCKETS}: name its control socket with --socket <path>`);
  if (more.length > 0)
    throw new Error(
      `several remotes run here: name one with --socket: ${[only, ...more].join(", ")}`,
    );
  return only;
}

const countOf = (n: number, thing: string) => `${n} ${thing}${n === 1 ? "" : "s"}`;

/** One line for a person: `serving: 3 running, 1 waiting; 1572 of 5952 MiB and 384 of 8128 processes promised; …`. */
export function describeStatus(status: RemoteStatus): string {
  const refused = Object.entries(status.refused).map(([word, n]) => `${word} ${n}`);
  return [
    `${status.maintenance ? "maintenance, new sessions are refused" : "serving"}: ${status.running} running, ${status.waiting} waiting`,
    `${status.promisedMemoryMiB} of ${status.limits.totalMemoryMiB} MiB and ${status.promisedPids} of ${status.limits.totalPids} processes promised`,
    ...(refused.length > 0 ? [`refused since ${status.started}: ${refused.join(", ")}`] : []),
  ].join("; ");
}

const STATUS = command({
  name: "status",
  summary: "Says what a running remote does.",
  args: [],
  details:
    "`--json` prints one object: `version`, `started`, `maintenance`, `sessions` (the connections open),\n`running` and `waiting`, `promisedMemoryMiB` and `promisedPids`, `limits` (those in force) and `refused`, the refusals\nsince the start by the word the page was told. A later release may add a key.",
  options: {
    json: { type: "boolean", description: "Print it as JSON, for a program." },
    ...SOCKET,
  },
  async run({ values }, io) {
    const status = await ask(await socketOf(values.socket), { command: "status" });
    io.out(values.json ? JSON.stringify(status) : describeStatus(status));
    return 0;
  },
});

const MAINTENANCE = command({
  name: "maintenance",
  summary: "Turns maintenance on or off: new sessions are refused, those that run finish.",
  args: ["on|off"],
  details:
    "A page is told to try again after `limits.maintenanceRetrySeconds`, and uses the browser where the\nlanguage runs there too. It ends no session: `drain` does.",
  options: SOCKET,
  async run({ positionals: [word], values }, io) {
    if (word !== "on" && word !== "off") throw new UsageError("maintenance takes on or off");
    const request: ControlRequest = { command: "maintenance", on: word === "on" };
    io.out(describeStatus(await ask(await socketOf(values.socket), request)));
    return 0;
  },
});

/** How often `drain` asks whether a session is left. */
const DRAIN_POLL_MS = 250;

const DRAIN = command({
  name: "drain",
  summary: "Turns maintenance on and waits until the last session has ended: before a deploy.",
  args: [],
  details:
    "Exits 0 once no session is left. When `--wait-seconds` are over it ends the rest (4512\n`draining`), and exits 1. The remote stays in maintenance: stop it, or `maintenance off`.",
  options: {
    "wait-seconds": {
      type: "string",
      value: "<seconds>",
      description: "How long the sessions may finish. Default: as long as they take.",
    },
    ...SOCKET,
  },
  async run({ values }, io) {
    const given = values["wait-seconds"];
    if (given !== undefined && !/^\d+$/.test(given))
      throw new UsageError(`--wait-seconds takes a whole number, not ${given}`);
    const deadline = given === undefined ? Infinity : Date.now() + Number(given) * 1000;
    const socket = await socketOf(values.socket);
    let status = await ask(socket, { command: "maintenance", on: true });
    while (status.sessions > 0) {
      const left = deadline - Date.now();
      if (left <= 0) {
        // The answer comes once each session is closed, which a full machine delays.
        await ask(socket, { command: "end" }, 30_000);
        io.out(`ended ${countOf(status.sessions, "session")} that had not finished`);
        return 1;
      }
      await sleep(Math.min(DRAIN_POLL_MS, left));
      status = await ask(socket, { command: "status" });
    }
    io.out("no session is left");
    return 0;
  },
});

export const COMMANDS = [MAIN, STATUS, MAINTENANCE, DRAIN];

export const PROGRAM: Program = { name: "paidia-remote", version: async () => VERSION };

/** Runs a command line; its exit status. */
export const run = (argv: readonly string[], io: Io): Promise<number> =>
  dispatch(COMMANDS, argv, io, PROGRAM);
