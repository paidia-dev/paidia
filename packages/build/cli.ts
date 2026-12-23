#!/usr/bin/env node
/**
 * The `paidia` command (docs/plan.md D67, D142): what a language package's or a site's author
 * runs, in place of paths to scripts. Its commands are the rows of `COMMANDS`, read by
 * `./cli-table.ts`: `paidia --help`, `paidia <command> --help` and `docs/cli.md` are printed from
 * them. Nix's `lib.checkLanguage`, `lib.checkExercises`, `lib.mkPlaygrounds` and `lib.checkSite`
 * run the same command.
 *
 * A row loads what it runs when it runs (`import()` in its `run`), so this file imports only the
 * table and the switches' flags: a tool set that holds one command's modules runs that command
 * (the kit's has no headers and no server, the playgrounds builder's no kit).
 */
import { fileURLToPath } from "node:url";
import type { KitOptions, RemoteOptions } from "../conformance/kit.ts";
import type { Manifest, Policy, RemoteWorker } from "../protocol/index.ts";
import type { Host, RenderOptions } from "../headers/index.ts";
import type { AllowableFenceAttribute } from "../data/fence.ts";
import type { ImportMap } from "./inline-scripts.ts";
import type { ModuleReport } from "./module-report.ts";
import { type AnyTools, FRAME_TOOLS, flagsOf, TOOLS } from "../sandbox/node.ts";
import type { SwitchValues } from "../sandbox/rules.ts";
import {
  type Command,
  command,
  dispatch,
  type Io,
  type Options,
  type Program,
  referenceOf,
  UsageError,
} from "./cli-table.ts";
import { REMOTE_COMMANDS, type RemoteCommand } from "./remote-control.ts";
import { WORKER_COMMANDS } from "./worker-commands.ts";

export type { Io } from "./cli-table.ts";

/** The part of `packages/remote` that the engine server of `serve` uses. */
interface Listening {
  remote: { drain(ms: number): Promise<void> };
  url: string;
  secret: Uint8Array | undefined;
  close(): Promise<void>;
}

interface RemoteModule {
  listen(options: {
    engines: string[];
    origins: string[];
    sandbox: unknown;
    host: string;
    port: number;
    tickets?: { secret: Uint8Array; required: boolean };
    mounts?: string[];
    trustedProxies?: string[];
    publicUrl?: string;
    limits?: unknown;
    control?: string;
    maintenance?: boolean;
    fallback?: (
      request: import("node:http").IncomingMessage,
      response: import("node:http").ServerResponse,
    ) => void;
    log(event: unknown): void;
  }): Promise<Listening>;
  sandboxFromFlags(flags: {
    sandbox: string | undefined;
    seccomp: string | undefined;
    bwrap: string | undefined;
    cgroup: string | undefined;
    landlock: string | undefined;
  }): unknown;
  readLimits(file: string): Promise<unknown>;
  readSecretFile(file: string): Promise<Uint8Array>;
  isLoopbackHost(host: string): boolean;
}

async function manifestOf(dir: string): Promise<Manifest> {
  const { readFile } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { formatIssues, manifestSchema, validate } = await import("../protocol/index.ts");
  const result = validate(
    manifestSchema,
    JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")),
  );
  if (!result.ok) throw new Error(`${dir}/manifest.json:\n${formatIssues(result.issues)}`);
  return result.value;
}

/** The reports as text, or as one JSON array. */
async function printModules(reports: ModuleReport[], json: boolean): Promise<string> {
  const { formatReport } = await import("./module-report.ts");
  return json ? JSON.stringify(reports, null, 2) : reports.map(formatReport).join("\n\n");
}

/** A file's text, or `undefined` for no file. */
async function read(path: string | undefined): Promise<string | undefined> {
  if (path === undefined) return undefined;
  const { readFile } = await import("node:fs/promises");
  return readFile(path, "utf8");
}

/** The `cdn/` directory of the npm package this file is part of, as `dist/build/cli.js`. */
const frameworkCdn = () => fileURLToPath(new URL("../../cdn/", import.meta.url));

/** The message of what a call threw. */
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** A page's directives, one per line as `name sources;`. */
const directives = (additions: Record<string, string[]>): string =>
  Object.entries(additions)
    .map(([name, sources]) => `${name} ${sources.join(" ")};`)
    .join("\n");

// ---- Option groups that several commands share ------------------------------------------------

/**
 * Where `check`, `exercises` and `pages` run the workers: in this process, or through a remote.
 */
const REMOTE_OPTIONS = {
  remote: {
    type: "string",
    value: "<url>",
    description:
      "Run every worker through the remote at <url> (`ws://…`, docs/remote.md) instead of in this process.",
  },
  "ticket-secret-file": {
    type: "string",
    value: "<file>",
    description:
      "With --remote: the remote's ticket secret, in hex, from which a ticket is signed for each connection.",
  },
  engines: {
    type: "string",
    value: "<dir>",
    description:
      "Start a remote on loopback over the engines directory <dir> (`paidia engines`) and run every worker through it. Needs packages/remote, which @paidia/core does not include.",
  },
} as const satisfies Options;

/**
 * Runs `use` with the remote that `--remote` or `--engines` names, or none; a remote started
 * here is closed after it.
 */
async function throughRemote<T>(
  values: {
    remote?: string | undefined;
    "ticket-secret-file"?: string | undefined;
    engines?: string;
  },
  use: (remote: RemoteOptions | undefined) => Promise<T>,
): Promise<T> {
  if (values.remote !== undefined && values.engines !== undefined)
    throw new UsageError("--remote and --engines exclude each other");
  if (values.remote !== undefined) {
    const url = values.remote;
    const { signRemoteTicket } = await import("../protocol/index.ts");
    const secret = values["ticket-secret-file"]
      ? Buffer.from((await read(values["ticket-secret-file"])) as string, "hex")
      : undefined;
    return use({
      url,
      ...(secret
        ? {
            ticket: () =>
              signRemoteTicket(new Uint8Array(secret), { ttlSeconds: 60, audience: url }),
          }
        : {}),
    });
  }
  if (values.engines === undefined) return use(undefined);
  const { startEngines } = await import("../conformance/engines.ts");
  const started = await startEngines(values.engines);
  try {
    return await use(started.remote);
  } finally {
    await started.close();
  }
}

/** The longest delay a timer of Node's takes; a longer one fires at once. */
const MAX_TIMER_MS = 2 ** 31 - 1;

/** The milliseconds the option `--<name>` gives, or `undefined` without it. */
function milliseconds(name: string, value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const ms = /^[0-9]+$/.test(value) ? Number(value) : 0;
  if (ms < 1 || ms > MAX_TIMER_MS)
    throw new UsageError(`--${name} takes milliseconds, 1 to ${MAX_TIMER_MS}, not ${value}`);
  return ms;
}

/** What the frames' headers say of their embedding: `headers` and `verify`. */
const RENDER_OPTIONS = {
  "frame-ancestors": {
    type: "string",
    value: "<sources>",
    description:
      "Who may embed a frame, as `frame-ancestors` sources (default `'self'`). A directory with the framed embed's page (`embed/`) adds the page's ancestors to every frame document: `*`, which overrides this list, unless --embed-ancestors is given.",
  },
  "x-frame-options": {
    type: "string",
    value: "keep|detach",
    description:
      "`keep` (default) leaves the site's own `X-Frame-Options` on the frames and the embed page; `detach` removes it there, so `frame-ancestors` decides.",
  },
  "embed-ancestors": {
    type: "string",
    value: "<sources>",
    description:
      "Who may frame the framed embed's page, `embed/` (`site --embed-page`, D101), as `frame-ancestors` sources (default `*`); every frame document of the directory allows them too.",
  },
  threads: {
    type: "string",
    value: "off",
    description:
      "`off`: no frame document is isolated (D160), also where the directory was built with them: a variant that needs threads does not run, and its package's next one does.",
  },
} as const satisfies Options;

/** `--frame-ancestors`, `--x-frame-options`, `--embed-ancestors` and `--threads` as render options. */
function renderOptions(values: {
  "frame-ancestors"?: string | undefined;
  "x-frame-options"?: string | undefined;
  "embed-ancestors"?: string | undefined;
  threads?: string | undefined;
}): Omit<RenderOptions, "base"> {
  const frameOptions = values["x-frame-options"];
  if (frameOptions !== undefined && frameOptions !== "keep" && frameOptions !== "detach")
    throw new UsageError(`unknown --x-frame-options ${frameOptions}`);
  if (values.threads !== undefined && values.threads !== "off")
    throw new UsageError(`unknown --threads ${values.threads}`);
  return {
    ...(values["frame-ancestors"] === undefined
      ? {}
      : { frameAncestors: values["frame-ancestors"] }),
    ...(frameOptions === undefined ? {} : { xFrameOptions: frameOptions }),
    ...(values["embed-ancestors"] === undefined
      ? {}
      : { embedAncestors: values["embed-ancestors"] }),
    ...(values.threads === undefined ? {} : { threads: "off" as const }),
  };
}

/** The security switches' flags (D105, D134), one per switch of `tools`: a new switch adds its own. */
function switchOptions(tools: AnyTools): Options {
  const flags = flagsOf(tools);
  return Object.fromEntries(
    tools.map(({ rules, build }) => [
      rules.id,
      {
        ...flags[rules.id],
        type: "string",
        value: build.flag.takes,
        description: `The pages' \`sandbox.${rules.id}\`, as \`configure({ sandbox })\` takes it (docs/sandbox.md).`,
      },
    ]),
  );
}

/** The engine server's options of `serve`: none of them is taken without `--engines`. */
const ENGINE_OPTIONS = {
  origin: {
    type: "string",
    multiple: true,
    value: "<origin>",
    description: "A page origin whose sessions the remote takes.",
  },
  listen: {
    type: "string",
    value: "<host:port>",
    description: "Where the whole server listens (default `127.0.0.1:<--port>`).",
  },
  sandbox: {
    type: "string",
    value: "bubblewrap|unsafe-process",
    description:
      "How a worker is held: `bubblewrap` is the jail (docs/remote.md), which needs --seccomp, --landlock and a delegated cgroup; `unsafe-process` contains nothing and listens on loopback only.",
  },
  seccomp: {
    type: "string",
    value: "<file>",
    description: "The jail's seccomp filter (`packages.remote-seccomp`).",
  },
  landlock: {
    type: "string",
    value: "<file>",
    description:
      "The jail's Landlock launcher (default `$PAIDIA_LANDLOCK`); on a kernel without Landlock the remote says so once and jails run without it.",
  },
  mount: {
    type: "string",
    multiple: true,
    value: "<path>",
    description:
      "Where a jail may mount its closure from (default the Nix store): absolute, no symlink; checked at start.",
  },
  bwrap: { type: "string", value: "<path>", description: "The bubblewrap program." },
  cgroup: { type: "string", value: "<dir>", description: "The delegated cgroup the jails go in." },
  "trusted-proxy": {
    type: "string",
    multiple: true,
    value: "<cidr>",
    description: "A proxy whose forwarded client address is believed.",
  },
  "limits-file": {
    type: "string",
    value: "<file>",
    description: "The remote's limits, as JSON (docs/remote.md); an unknown key is refused.",
  },
  "public-url": {
    type: "string",
    value: "<url>",
    description: "The URL pages use, when a proxy stands in front.",
  },
  "ticket-secret-file": {
    type: "string",
    value: "<file>",
    description:
      "The ticket secret (hex, at least 32 bytes): tickets are then required. Without it, `unsafe-process` makes one at start and prints it once as `secret <hex>`.",
  },
  control: {
    type: "string",
    value: "<socket>",
    description: "Make the control socket (mode 0600) that `paidia remote` talks to.",
  },
  maintenance: {
    type: "boolean",
    description: "Start refusing new sessions (`paidia remote resume` ends it).",
  },
} as const satisfies Options;

// ---- The commands, by name --------------------------------------------------------------------

const CHECK = command({
  name: "check",
  summary: "Checks a built language package with the conformance kit.",
  args: ["<package-dir> [options.json]"],
  details:
    "The JSON file after the package directory holds the kit's options (docs/guide.md). A worker with no browser variant is\nchecked only through a remote: --engines or --remote.",
  options: {
    update: {
      type: "string",
      value: "<examples-dir>",
      description:
        "Write the expected files the manifest names into <examples-dir>, instead of comparing them.",
    },
    ...REMOTE_OPTIONS,
    modules: {
      type: "boolean",
      description:
        "Also print the modules of the elements a playground of the package loads, with their sizes (D124).",
    },
    json: { type: "boolean", description: "With --modules: print them as JSON." },
    element: {
      type: "string",
      value: "<dir>",
      description: "With --modules: the elements' directory (default: this npm package's).",
    },
  },
  async run({ positionals, values }, io) {
    const [dir, optionsFile] = positionals;
    if (!dir) throw new UsageError("check needs a package directory");
    let options: KitOptions = {};
    if (optionsFile) {
      const given: unknown = JSON.parse((await read(optionsFile)) as string);
      const { kitOptionsProblem } = await import("../conformance/kit.ts");
      const problem = kitOptionsProblem(given);
      if (problem !== undefined) throw new UsageError(`${optionsFile}: ${problem}`);
      options = given as KitOptions;
    }
    return throughRemote(values, async (remote) => {
      const { checkPackage, report } = await import("../conformance/kit.ts");
      const findings = await checkPackage(dir, {
        ...options,
        ...(values.update === undefined ? {} : { update: values.update }),
        ...(remote ? { remote } : {}),
      });
      if (findings.some((f) => f.check === "manifest" && f.ok)) {
        const { manifestSchema } = await import("../protocol/index.ts");
        const { unknownKeys } = await import("../protocol/unknown-keys.ts");
        for (const { path, message } of unknownKeys(manifestSchema, await manifestOf(dir)))
          findings.push({ check: `manifest ${path}`, ok: true, warning: true, message });
      }
      io.out(report(findings));
      if (values.modules) {
        const { join } = await import("node:path");
        const { moduleReport } = await import("./module-report.ts");
        io.out(
          await printModules(
            [
              moduleReport(
                values.element ?? join(frameworkCdn(), "element"),
                await manifestOf(dir),
              ),
            ],
            values.json === true,
          ),
        );
      }
      return findings.every((f) => f.ok) ? 0 : 1;
    });
  },
});

const COMPOSE = command({
  name: "compose",
  summary: "Prints the document a host sends the package for some code.",
  args: ["<package-dir> --code <file>", "<package-dir> --exercise <dir>"],
  details:
    "The hidden parts, each closed by the manifest's terminator, then the code, and the line where the\ncode starts.",
  options: {
    code: { type: "string", value: "<file>", description: "The code." },
    setup: { type: "string", value: "<file>", description: "With --code: the hidden setup." },
    prelude: { type: "string", value: "<file>", description: "With --code: the hidden prelude." },
    exercise: {
      type: "string",
      value: "<dir>",
      description: "An exercise's directory, whose files say each part.",
    },
    part: {
      type: "string",
      value: "template|solution",
      description: "With --exercise: the code it takes (default `template`).",
    },
    json: {
      type: "boolean",
      description: "Print `{ text, firstLine, codeStart }` as JSON.",
    },
  },
  async run({ positionals, values }, io) {
    const [dir] = positionals;
    if (!dir) throw new UsageError("compose needs a package directory");
    const { join } = await import("node:path");
    const manifest = await manifestOf(dir);
    let parts: { setup?: string | undefined; prelude?: string | undefined; code: string };
    if (values.exercise !== undefined) {
      const { discover } = await import("../conformance/exercises.ts");
      const found = (await discover(values.exercise, manifest.extensions)).exercises;
      const exercise = found.find((e) => e.path === ".") ?? found[0];
      if (!exercise) throw new UsageError(`no exercise under ${values.exercise}`);
      const role = values.part ?? "template";
      if (role !== "template" && role !== "solution") throw new UsageError(`unknown part ${role}`);
      const file = (name: string | undefined) =>
        name === undefined ? undefined : join(values.exercise as string, exercise.path, name);
      const code = await read(file(exercise.files[role]));
      if (code === undefined) throw new UsageError(`the exercise has no ${role}`);
      parts = {
        setup: await read(file(exercise.files["setup"])),
        prelude: await read(file(exercise.files["prelude"])),
        code,
      };
    } else if (values.code !== undefined) {
      parts = {
        setup: await read(values.setup),
        prelude: await read(values.prelude),
        code: (await read(values.code)) as string,
      };
    } else throw new UsageError("compose needs --code or --exercise");
    const { composeDocument } = await import("../data/prefix.ts");
    const document = composeDocument(parts, manifest);
    io.out(
      values.json
        ? JSON.stringify(document)
        : `${document.text}\n-- the code starts at line ${document.firstLine} (from 0), offset ${document.codeStart}`,
    );
    return 0;
  },
});

const ENGINES = command({
  name: "engines",
  summary: "Writes a package as an engine: what a remote serves.",
  args: ["<package-dir> <engines-dir>"],
  details:
    "Writes `<engines-dir>/<id>.<build>/`: the package and its `remote.json` (D71). A hosted worker\nruns `worker world` through --node and --cli.",
  options: {
    node: {
      type: "string",
      value: "<path>",
      description: "The Node.js a hosted worker runs on (default: this process's).",
    },
    cli: {
      type: "string",
      value: "<path>",
      description:
        "The program a hosted worker runs, given `worker world …` (default: this command; `packages/conformance/world-cli.ts` holds the world alone).",
    },
    closure: {
      type: "string",
      value: "<file>",
      description:
        "A file of store paths, one to a line (what `closureInfo` writes), that a jail binds read-only.",
    },
    native: {
      type: "string",
      value: "<file>",
      description:
        "A JSON file of the entries of the workers that declare `remote` (their command, closure and limits, by worker id), whose hashes the manifest lists (D99).",
    },
  },
  async run({ positionals, values }, io) {
    const [dir, engines] = positionals;
    if (!dir || !engines)
      throw new UsageError("engines needs a package directory and an engines directory");
    const { writeEngine } = await import("./engines.ts");
    const native = await read(values.native);
    const closure = await read(values.closure);
    const made = await writeEngine(dir, engines, {
      hosted: [values.node ?? process.execPath, values.cli ?? fileURLToPath(import.meta.url)],
      ...(native === undefined
        ? {}
        : { native: JSON.parse(native) as Record<string, RemoteWorker> }),
      ...(closure === undefined ? {} : { closure: closure.split("\n").filter((l) => l !== "") }),
    });
    io.out(`${made.dir}`);
    return 0;
  },
});

const EXERCISES = command({
  name: "exercises",
  summary: "Checks a site's cells and exercises on a built package.",
  args: ["<package-dir> <dir>"],
  details:
    "Each cell (a file with one of the package's extensions) and each exercise (a directory with\n`template`, `solution` and `tests` files) under `<dir>`, in each browser variant of the package's\nworkers, or through a remote with --engines or --remote (docs/guide.md). It names each failure and\nexits 1.",
  options: {
    output: {
      type: "string",
      value: "<id>",
      description:
        "The output that answers an exercise's tests (default: those that declare `tests`, else `check`).",
    },
    mode: {
      type: "string",
      value: "tests|gaps",
      description:
        "`tests` (default): the template fails the tests and the solution passes them; `gaps`: both run clean, with no tests file.",
    },
    ...REMOTE_OPTIONS,
  },
  async run({ positionals, values }, io) {
    const [dir, src] = positionals;
    const mode = values.mode ?? "tests";
    if (!dir || !src) throw new UsageError("exercises needs a package directory and a directory");
    if (mode !== "tests" && mode !== "gaps") throw new UsageError(`unknown mode ${mode}`);
    return throughRemote(values, async (remote) => {
      const { relative } = await import("node:path");
      const { checkExercises } = await import("../conformance/exercises.ts");
      const { report } = await import("../conformance/findings.ts");
      const findings = await checkExercises(dir, src, {
        mode,
        ...(values.output ? { checkOutput: values.output } : {}),
        ...(remote ? { remote } : {}),
      });
      io.out(report(findings));
      const failed = findings.filter((f) => !f.ok).length;
      io.out(
        failed === 0
          ? `\n${findings.length} checks passed (${relative(process.cwd(), src) || src})`
          : `\n${failed} of ${findings.length} checks failed`,
      );
      return failed === 0 ? 0 : 1;
    });
  },
});

const FRAMES = command({
  name: "frames",
  summary: "Copies the frame documents, for a page that serves them itself.",
  args: ["<out-dir>"],
  details:
    "Copies the frame documents (`<policy>/<hash>.html`) of the framework's npm package into\n`<out-dir>`: serve it as `text/html`, call `configure({ frames: \"<its URL>\" })`, and give the\npage's policy `frame-src 'self'`. A switch's flag also writes the frames made for its value\n(D105).",
  options: {
    from: {
      type: "string",
      value: "<dir>",
      description: "The framework's `cdn/` directory (default: this npm package's).",
    },
    ...switchOptions(FRAME_TOOLS),
  },
  async run({ positionals, values }, io) {
    const [target] = positionals;
    if (!target) throw new UsageError("frames needs an output directory");
    const { cp, readdir } = await import("node:fs/promises");
    const { join } = await import("node:path");
    const from = join((values["from"] as string | undefined) ?? frameworkCdn(), "frames");
    const found = await readdir(from).catch(() => undefined);
    if (found === undefined)
      throw new Error(
        `no frame documents in ${from}: run this from the npm package, or pass --from <cdn dir>`,
      );
    await cp(from, target, { recursive: true });
    const { buildSwitches, readFlags } = await import("../sandbox/node.ts");
    const flags = readFlags(values, FRAME_TOOLS);
    if (Object.keys(flags).length > 0) {
      const { checkSwitches } = await import("../sandbox/rules.ts");
      const { POLICIES } = await import("../protocol/index.ts");
      let switches: SwitchValues;
      try {
        switches = checkSwitches(flags, undefined, "--");
      } catch (error) {
        throw new UsageError(messageOf(error));
      }
      const frames = {} as Record<Policy, { path: string }>;
      for (const kind of POLICIES) {
        const [name] = (await readdir(join(target, kind))).filter((f) => f.endsWith(".html"));
        if (name === undefined) throw new Error(`${from}/${kind}/ holds no frame document`);
        frames[kind] = { path: `${kind}/${name}` };
      }
      await buildSwitches(switches, { out: target, frames, prefix: "" });
    }
    io.out(
      `copied the frame documents to ${target}: serve that directory (as text/html) and call configure({ frames: "<its URL>" }); the page's policy needs frame-src 'self'`,
    );
    return 0;
  },
});

const HEADERS = command({
  name: "headers",
  summary: "Prints the headers a playgrounds directory needs, or what a page adds to its policy.",
  args: [
    "<dir> --base <base> --for <host>",
    "--cdn <url>… [--importmap <url>] [--trusted-types]",
    "--importmap <url> [--trusted-types]",
    "--trusted-types",
  ],
  details: [
    "With a directory: the header file for the directory served under `<base>` (D68), from its\n`headers.json`, on the standard output.",
    "With --cdn: what a page that loads the elements and languages from a CDN adds to its policy\n(D88): `script-src` and `connect-src` for the CDN's prefixes, and what the flags below add.\nNever `'unsafe-eval'`.",
    "With --importmap: the import map of a page that loads the elements from a CDN (D151), `<url>`\nthe core package's URL there: the `<script type=\"importmap\">` line, then its hash in\n`script-src`, alone or with the rest of a CDN page's additions.",
    "With --trusted-types: the two directives of a page that enforces Trusted Types (D122),\n`require-trusted-types-for 'script'` and `trusted-types paidia paidia-loader`. A page's own\nscripts that use a sink add their policies by hand; an inline frame cannot run under them\n(serve the frames).",
  ].join("\n\n"),
  options: {
    base: {
      type: "string",
      value: "<base>",
      description: "With a directory: the URL path the site serves it under.",
    },
    for: {
      type: "string",
      value: "cloudflare|netlify|nginx|caddy|json",
      description:
        "With a directory: the host's syntax; `json` is the path, name and value of each header, for a server framework's own settings.",
    },
    ...RENDER_OPTIONS,
    cdn: {
      type: "string",
      multiple: true,
      value: "<url>",
      description: "A CDN prefix the page loads the elements and languages from.",
    },
    connect: {
      type: "string",
      multiple: true,
      value: "<source>",
      description: "With --cdn: another source for `connect-src`.",
    },
    "served-frames": {
      type: "boolean",
      description: "With --cdn: the frames are copied to the site (`frame-src 'self'`).",
    },
    styles: {
      type: "boolean",
      description: "With --cdn: the page links a theme preset (`style-src`).",
    },
    network: {
      type: "string",
      multiple: true,
      value: "<origin>",
      description:
        "With --cdn: an origin of the page's `sandbox.network` (D105), in `connect-src` for an inline frame, which inherits the page's policy.",
    },
    "trusted-types": {
      type: "boolean",
      description: "The directives of a page that enforces Trusted Types.",
    },
    importmap: {
      type: "string",
      value: "<url>",
      description: "The page's import map for the core package at <url> on a CDN, and its hash.",
    },
    from: {
      type: "string",
      value: "<dir>",
      description:
        "With --importmap: the `cdn/` directory whose table of mapped chunks names the map's key (default: this npm package's).",
    },
  },
  async run({ positionals, values }, io) {
    const { readFile } = await import("node:fs/promises");
    const { join } = await import("node:path");
    const headers = await import("../headers/index.ts");
    let map: ImportMap | undefined;
    if (values.importmap !== undefined) {
      const { importMap } = await import("./inline-scripts.ts");
      const table = join(values.from ?? frameworkCdn(), "mapped", "chunks.json");
      const prefix = await readFile(table, "utf8").then(
        (text) => (JSON.parse(text) as { prefix?: unknown }).prefix,
        () => undefined,
      );
      if (typeof prefix !== "string")
        throw new UsageError(`--importmap reads the prefix of ${table}: there is none`);
      try {
        map = importMap(values.importmap, prefix);
      } catch (error) {
        throw new UsageError(messageOf(error));
      }
    }
    if (map !== undefined && positionals.length > 0)
      throw new UsageError("--importmap is the page's: use it alone or with --cdn");
    const trusted = values["trusted-types"] ? headers.trustedTypesAdditions() : {};
    /** The policy's lines, after the map's element when there is one. */
    const page = (additions: Record<string, string[]>) =>
      map === undefined ? directives(additions) : `${map.element}\n${directives(additions)}`;
    if (
      values.cdn === undefined &&
      (map !== undefined || values["trusted-types"]) &&
      positionals.length === 0
    ) {
      io.out(page({ ...(map === undefined ? {} : { "script-src": [map.hash] }), ...trusted }));
      return 0;
    }
    if (values.cdn !== undefined) {
      // The page's own policy, which an inline frame inherits: the origins of this one switch.
      let origins: readonly string[] | undefined;
      try {
        if (values.network !== undefined) {
          const { network } = await import("../sandbox/network/validate.ts");
          origins = network.validate(values.network, "--network");
        }
      } catch (error) {
        throw new UsageError(messageOf(error));
      }
      const additions = headers.cdnAdditions({
        ...(origins === undefined ? {} : { network: [...origins] }),
        ...(map === undefined ? {} : { importMap: map }),
        cdn: values.cdn,
        ...(values.connect === undefined ? {} : { connect: values.connect }),
        ...(values["served-frames"] ? { servedFrames: true } : {}),
        ...(values.styles ? { styles: true } : {}),
      });
      io.out(page({ ...additions, ...trusted }));
      return 0;
    }
    const [dir] = positionals;
    if (!dir || !values.base || !values.for)
      throw new UsageError("headers needs a directory, --base and --for");
    if (values["trusted-types"])
      throw new UsageError("--trusted-types is the page's policy: use it alone or with --cdn");
    const host = values.for as Host | "json";
    if (host === "none") throw new UsageError("none sends no headers: there is nothing to render");
    if (!(headers.FORMATS as readonly string[]).includes(host))
      throw new UsageError(`unknown host ${values.for}`);
    const render = renderOptions(values);
    const data = headers.validateHeadersData(
      JSON.parse(await readFile(join(dir, "headers.json"), "utf8")),
    );
    const rules = headers.rulesFor(data, { base: values.base, ...render });
    io.out((host === "json" ? headers.toJson(rules) : headers.renderFor(host, rules)).trimEnd());
    return 0;
  },
});

/** How many, with the noun in its number. */
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const PAGES = command({
  name: "pages",
  summary:
    "Finishes the playgrounds of a built site's pages: makes them of the fences a generator left, answers their notes, computes their outputs, and runs each one, so that a broken one fails the build.",
  args: ["<site-dir> <playgrounds-dir>"],
  details:
    'Run it once, on the pages a site generator has just written. Its steps, in this order, over every `.html` file:\n\n- `fences`: a code block whose fence said `playground` becomes one, and the part fences before it (`setup`, `tests`, `hint`, `solution` and the others) go into it, if the generator kept the fence\'s words: mdBook does, Hugo with a render hook (docs/sites.md, "Docs generators"). A site whose generator has a Markdown plugin has no such blocks.\n- `notes`: the notes in the code of each `<paidia-playground notes>` are answered by its package (docs/fences.md, "Notes"). An error the notes do not expect and a note with no answer fail the command.\n- `outputs`: each `<paidia-playground precompute>` gets its outputs. An output that fails or takes too long is said on standard error and left out. The playgrounds of one `session` on a page run in one environment, in the page\'s order; at the first that fails the later ones are left out (docs/playgrounds.md, D176). A playground that has outputs keeps them.\n- `runs`: every playground is run, as a press of Run would, and one that ends with an error fails the command, with its line. `fails`, `untested` and an `expected` fence say otherwise (docs/fences.md, "Words for the build").\n- `states`: a playground whose fence says `states`, or every one whose package checks in steps with `--states`, has its proof checked a step at a time, and what its outputs that follow the cursor show after each step goes into a file `paidia-states/<hash>.json` at the site\'s root. The page fetches it at the reader\'s first press of Step, and starts no engine while the code is as it was built (docs/playgrounds.md, "Proof states"). A proof that does not check fails the command, with the step; `fails` keeps the states before it.\n\nEach package\'s workers start once for all of it. The command fails after it read every page, with a line for each problem that names the page and the playground, and then it has changed no file. A playground whose package is missing, or whose workers do not start here, is left as it is; standard error says how many, and why.',
  options: {
    only: {
      type: "string",
      value: "<step>,…",
      description: "Do only these steps, of `fences`, `notes`, `outputs`, `runs` and `states`.",
    },
    states: {
      type: "boolean",
      description:
        'Write the proof states of every playground whose package checks in steps, not only of those whose fence says `states` (docs/playgrounds.md, "Proof states"). A site with many proofs of its own has them all.',
    },
    base: {
      type: "string",
      value: "<url>",
      description:
        "Where the site serves the playgrounds directory, for the playgrounds that `fences` makes (default `/paidia/`).",
    },
    allow: {
      type: "string",
      value: "<name>,…",
      description:
        'The options that the fences `fences` reads may give besides the default ones, such as `notes` or `toolbar` (docs/fences.md, "`allow` and `defaults`").',
    },
    tabs: {
      type: "string",
      value: "<label>",
      description:
        'Join neighbouring playgrounds whose fences have the word `tab` into one group with a tab for each. <label> says what the reader chooses, such as `Language`, and a choice holds in every group of the site that has the tab (docs/fences.md, "Tabs").',
    },
    ...REMOTE_OPTIONS,
    remote: {
      ...REMOTE_OPTIONS.remote,
      description:
        "Run the packages that the remote at <url> holds (`ws://…`, docs/remote.md) through it, such as those with no browser variant, and the others in this process.",
    },
    engines: {
      ...REMOTE_OPTIONS.engines,
      description:
        "Start a remote on loopback over the engines directory <dir> (`paidia engines`), and run the packages it holds through it, the others in this process. Needs packages/remote, which @paidia/core does not include.",
    },
    jobs: {
      type: "string",
      value: "<n>",
      description:
        "How many packages work at the same time (default: one less than the processor's cores, 1 to 4). The playgrounds of one package run one after the other.",
    },
    timeout: {
      type: "string",
      value: "<ms>",
      description:
        "How long a package's workers may take to start, and for each answer or step of a run, in milliseconds (default 60000).",
    },
    "diagnostics-ms": {
      type: "string",
      value: "<ms>",
      description:
        "How long to wait for a package's diagnostics once its notes are answered, in milliseconds (default 3000). A package that publishes none by then has no error. One that says it is still checking the code is waited for until it is done, at most --timeout in all; if it is not done by then, the command fails.",
    },
  },
  async run({ positionals, values }, io) {
    const [site, playgrounds] = positionals;
    if (!site || !playgrounds)
      throw new UsageError("pages needs a site and a playgrounds directory");
    const timeoutMs = milliseconds("timeout", values.timeout);
    const diagnosticsMs = milliseconds("diagnostics-ms", values["diagnostics-ms"]);
    const { buildPages, PAGES_STEPS } = await import("./pages.ts");
    const only = values.only?.split(",").map((step) => {
      const known = PAGES_STEPS.find((s) => s === step.trim());
      if (known === undefined)
        throw new UsageError(`--only takes steps of ${PAGES_STEPS.join(", ")}, not ${step}`);
      return known;
    });
    const jobs = values.jobs === undefined ? undefined : Number(values.jobs);
    if (jobs !== undefined && !(Number.isSafeInteger(jobs) && jobs > 0))
      throw new UsageError(`--jobs takes a number from 1, not ${values.jobs}`);
    return throughRemote(values, async (remote) => {
      const done = await buildPages(site, {
        playgrounds,
        warn: io.err,
        ...(only === undefined ? {} : { only }),
        ...(values.states ? { states: true } : {}),
        ...(jobs === undefined ? {} : { jobs }),
        fences: {
          ...(values.base === undefined ? {} : { base: values.base }),
          // Checked where it is read: a name that is none is a `TypeError`.
          ...(values.allow === undefined
            ? {}
            : { allow: values.allow.split(",") as AllowableFenceAttribute[] }),
          ...(values.tabs === undefined ? {} : { tabs: { label: values.tabs, sync: values.tabs } }),
        },
        ...(timeoutMs === undefined ? {} : { timeoutMs }),
        ...(diagnosticsMs === undefined ? {} : { diagnosticsMs }),
        ...(remote ? { remote } : {}),
      });
      const did: Record<(typeof PAGES_STEPS)[number], string> = {
        fences: `${count(done.fences, "code block")} made a playground`,
        notes: `notes answered in ${count(done.notes, "playground")}`,
        outputs: `outputs in ${count(done.outputs, "playground")}`,
        runs: `${count(done.runs, "playground")} run${done.untested > 0 ? `, ${done.untested} not (\`untested\`)` : ""}`,
        states: `proof states in ${count(done.states, "playground")}`,
      };
      // The proof states are said where they were asked for or written.
      const steps = PAGES_STEPS.filter(
        (step) =>
          (only?.includes(step) ?? true) &&
          (step !== "states" || done.states > 0 || only !== undefined),
      );
      io.out(`${count(done.pages, "page")} written: ${steps.map((step) => did[step]).join(", ")}`);
      return 0;
    });
  },
});

/** What each of `paidia remote status|drain|resume` does. */
const REMOTE_SUMMARIES: Readonly<Record<RemoteCommand, string>> = {
  drain:
    "Turns a running remote's maintenance on: new sessions are refused with 4503, the ones that run finish.",
  resume: "Turns a running remote's maintenance off.",
  status: "Asks a running remote whether it takes new sessions, and how many run.",
};

const REMOTE = REMOTE_COMMANDS.map((what) =>
  command({
    name: `remote ${what}`,
    summary: REMOTE_SUMMARIES[what],
    args: [],
    details:
      "Over the remote's control socket (D93): `--socket`, else `$PAIDIA_REMOTE_SOCKET`, else\n`/run/paidia-remote/control.sock`.",
    options: {
      socket: { type: "string", value: "<path>", description: "The control socket." },
    },
    async run({ values }, io) {
      const { DEFAULT_CONTROL_SOCKET, describeStatus, remoteControl } = await import(
        "./remote-control.ts"
      );
      const socket = values.socket ?? process.env["PAIDIA_REMOTE_SOCKET"] ?? DEFAULT_CONTROL_SOCKET;
      io.out(describeStatus(await remoteControl(socket, what)));
      return 0;
    },
  }),
);

const SERVE = command({
  name: "serve",
  summary: "Serves a playgrounds directory with its headers, and a remote's engines beside it.",
  args: ["<dir>", "[<dir>] --engines <dir>… --sandbox bubblewrap|unsafe-process"],
  details:
    "The directory is served by packages/serve. --engines also runs the engine\nserver of packages/remote over directories of engines (`paidia engines`), on the same port: the\nwire's upgrades and `GET /info` are its, everything else is the directory's. With no `<dir>` it is\nthe engine server alone.\n\npackages/remote is AGPL-3.0-or-later and not in @paidia/core: from the npm packages, --engines\nfails; run paidia-remote of @paidia/remote instead, and check a package with --remote <url>.",
  options: {
    base: {
      type: "string",
      value: "<base>",
      description: "The URL path the directory is served under (default `/`).",
    },
    port: { type: "string", value: "<n>", description: "The port (default 8080)." },
    "html-handling": {
      type: "string",
      value: "none|cloudflare",
      description:
        "`cloudflare` serves `<name>.html` at `<name>` as Cloudflare does (default `none`).",
    },
    precompressed: {
      type: "boolean",
      description: "Serve a `<file>.br` beside a file to a client that takes brotli.",
    },
    engines: {
      type: "string",
      multiple: true,
      value: "<dir>",
      description: "A directory of engines for the engine server (D71).",
    },
    ...ENGINE_OPTIONS,
  },
  async run({ positionals, values }, io) {
    const [dir] = positionals;
    const engines = values.engines ?? [];
    if (!dir && engines.length === 0) throw new UsageError("serve needs a directory or --engines");
    const handling = values["html-handling"] ?? "none";
    if (handling !== "none" && handling !== "cloudflare")
      throw new UsageError(`unknown --html-handling ${handling}`);
    if (engines.length === 0)
      for (const flag of Object.keys(ENGINE_OPTIONS) as (keyof typeof ENGINE_OPTIONS)[])
        if (values[flag] !== undefined) throw new UsageError(`--${flag} needs --engines`);
    const { serveDirectory, toNodeHandler } = await import("../serve/index.ts");
    const handler = dir
      ? toNodeHandler(
          serveDirectory(dir, {
            ...(values.base === undefined ? {} : { base: values.base }),
            htmlHandling: handling,
            ...(values.precompressed ? { precompressed: true } : {}),
          }),
        )
      : undefined;
    if (engines.length === 0) {
      const { createServer } = await import("node:http");
      const server = createServer((request, response) => handler?.(request, response));
      const port = Number(values.port ?? 8080);
      await new Promise<void>((done) => server.listen(port, done));
      io.out(`serving ${dir} on http://localhost:${port}${values.base ?? "/"}`);
      return 0;
    }
    // The engine server (D71): `--listen` is the address of the whole server.
    if (values.sandbox !== "unsafe-process" && values.sandbox !== "bubblewrap")
      throw new UsageError(
        "--engines needs --sandbox bubblewrap (the jail, with --seccomp and --landlock) or unsafe-process (a plain process, loopback only)",
      );
    if (values.listen !== undefined && values.port !== undefined)
      throw new UsageError("--listen and --port exclude each other");
    const at = (values.listen ?? `127.0.0.1:${values.port ?? 8080}`).match(/^(.*):(\d+)$/);
    if (!at) throw new UsageError("--listen takes <host>:<port>");
    const host = (at[1] as string).replace(/^\[(.*)\]$/, "$1");
    const { loadRemote } = await import("../conformance/engines.ts");
    const remote = await loadRemote<RemoteModule>(
      "index",
      "--engines needs packages/remote, which @paidia/core does not include (it is AGPL-3.0-or-later): run it from the repository, or run paidia-remote of @paidia/remote",
    );
    if (values.sandbox === "unsafe-process" && !remote.isLoopbackHost(host))
      throw new UsageError(
        `--sandbox unsafe-process listens on loopback only, not on ${host}: it contains nothing`,
      );
    const secret = values["ticket-secret-file"]
      ? await remote.readSecretFile(values["ticket-secret-file"])
      : undefined;
    const listening = await remote.listen({
      engines,
      origins: values.origin ?? [],
      sandbox: remote.sandboxFromFlags({
        sandbox: values.sandbox,
        seccomp: values.seccomp,
        bwrap: values.bwrap,
        cgroup: values.cgroup,
        landlock: values.landlock,
      }),
      host,
      port: Number(at[2]),
      ...(secret ? { tickets: { secret, required: true } } : {}),
      ...(values["public-url"] ? { publicUrl: values["public-url"] } : {}),
      ...(values["trusted-proxy"] ? { trustedProxies: values["trusted-proxy"] } : {}),
      ...(values.mount ? { mounts: values.mount } : {}),
      ...(values["limits-file"] ? { limits: await remote.readLimits(values["limits-file"]) } : {}),
      ...(values.control ? { control: values.control } : {}),
      ...(values.maintenance ? { maintenance: true } : {}),
      ...(handler ? { fallback: handler } : {}),
      log: (event) => console.error(JSON.stringify(event)),
    });
    if (dir) io.out(`serving ${dir} on http://${at[1]}:${at[2]}${values.base ?? "/"}`);
    io.out(`listening ${listening.url}`);
    // Printed once, and only when it was made here.
    if (!secret && listening.secret)
      io.out(`secret ${Buffer.from(listening.secret).toString("hex")}`);
    const stop = () => {
      void listening.remote
        .drain(5000)
        .then(() => listening.close())
        .then(() => process.exit(0));
    };
    process.on("SIGTERM", stop);
    process.on("SIGINT", stop);
    return 0;
  },
});

const SITE = command({
  name: "site",
  summary: "Builds a playgrounds directory from built and npm language packages.",
  args: ["<out> <package>…"],
  details:
    "A playgrounds directory (D68) from built package directories and from npm language packages (a\npackage's `cdn/` directory), with the framework's frame documents and elements. A switch's\nflag (or --sandbox) is the pages' `sandbox` setting (D105): the build makes frames for it,\nrecords it in `index.json` and writes `element/sandbox.js`, which a page loads in place of\n`define.js` to configure the same values.",
  options: {
    base: {
      type: "string",
      value: "<base>",
      description: "Where the site serves the directory: also writes `headers/` for that base.",
    },
    precompress: {
      type: "boolean",
      description:
        "Write `<file>.br` beside each file a host would compress, and headers that serve them from nginx and Caddy.",
    },
    messages: {
      type: "string",
      value: "<dir>",
      description:
        "A directory of the site's own texts, `<tag>.json` for each language, a few words or a whole catalogue (D204): they lie over the shipped catalogues, which the directory holds anyway.",
    },
    titles: {
      type: "string",
      value: "<dir>",
      description:
        "A directory of the site's own titles for what the packages declare, `<package>/<tag>.json` in the shape of a package's `l10n` files (D205): they lie over the package's translations and its manifest.",
    },
    "embed-page": {
      type: "boolean",
      description:
        "Also write the framed embed's page, `embed/`, for `embedFrame()` (D101); only at the default sandbox.",
    },
    frames: {
      type: "string",
      value: "<dir>",
      description:
        "The frame documents: the frame build's output, or the framework's `cdn/` (default: this npm package's).",
    },
    element: {
      type: "string",
      value: "<dir>",
      description: "The elements' directory (default: this npm package's).",
    },
    ...switchOptions(TOOLS),
    sandbox: {
      type: "string",
      value: "<json>",
      description:
        "Every switch's value as one JSON object, as `configure({ sandbox })` takes it, a default spelled out too (what `lib.mkPlaygrounds` passes, D134); not with a switch's flag.",
    },
    modules: {
      type: "boolean",
      description:
        "Also print, for each package, the modules of the elements a playground loads and their sizes (D124).",
    },
    json: { type: "boolean", description: "With --modules: print them as JSON." },
  },
  async run({ positionals, values }, io) {
    const { readFlags } = await import("../sandbox/node.ts");
    let sandbox: Record<string, unknown>;
    try {
      sandbox = readFlags(values);
    } catch (error) {
      throw new UsageError(messageOf(error));
    }
    if (values.sandbox !== undefined) {
      const given = Object.keys(sandbox);
      if (given.length > 0) throw new UsageError(`--sandbox and --${given[0]} exclude each other`);
      const { checkSwitches, onlySwitches } = await import("../sandbox/rules.ts");
      try {
        sandbox = { ...onlySwitches(JSON.parse(values.sandbox as string)) };
        checkSwitches(sandbox);
      } catch (error) {
        throw new UsageError(`--sandbox: ${messageOf(error)}`);
      }
    }
    const [out, ...packages] = positionals;
    if (!out || packages.length === 0)
      throw new UsageError("site needs an output directory and a package");
    const { readFile } = await import("node:fs/promises");
    const { join } = await import("node:path");
    const cdn = frameworkCdn();
    const frames = (values.frames as string | undefined) ?? cdn;
    const element = (values.element as string | undefined) ?? join(cdn, "element");
    const root = JSON.parse(
      await readFile(join(cdn, "..", "package.json"), "utf8").catch(() => "{}"),
    ) as { version?: string };
    const { assembleSite } = await import("./site.ts");
    await assembleSite({
      out,
      frames,
      element,
      packages,
      ...(values.base === undefined ? {} : { base: values.base as string }),
      ...(values.precompress ? { precompress: true } : {}),
      ...(values.messages === undefined ? {} : { messages: values.messages as string }),
      ...(values.titles === undefined ? {} : { titles: values.titles as string }),
      ...(values["embed-page"] ? { embedPage: join(cdn, "embed-page.js") } : {}),
      ...sandbox,
      ...(root.version === undefined ? {} : { version: root.version }),
    });
    io.out(`wrote ${out}`);
    if (values.modules) {
      const { moduleReport } = await import("./module-report.ts");
      const reports: ModuleReport[] = [];
      for (const dir of packages)
        reports.push(moduleReport(element, await manifestOf(dir).catch(() => undefined)));
      io.out(await printModules(reports, values.json === true));
    }
    return 0;
  },
});

const THEME = command({
  name: "theme",
  summary: "Prints the CSS of a theme: a preset with tokens of your own.",
  args: ["[<preset>]"],
  details:
    'A preset (default `native`; --list names them) with tokens set from --set or --values. It sets\n`--pgt-*` in the layer `paidia.themes`, for the whole page, or with --name behind\n`[data-pg-theme="<name>"]` and `.pg-theme-<name>`. A value that is not a colour, a length, a\nnumber or a font-family list is refused (docs/styling.md).',
  options: {
    list: { type: "boolean", description: "Name the presets." },
    set: {
      type: "string",
      multiple: true,
      value: "<token>=<value>",
      description: "A token's value (no `--pg-` prefix needed).",
    },
    values: {
      type: "string",
      value: "<file.json>",
      description: 'A JSON object of token names to values (`{"blue": "#0a7"}`).',
    },
    name: {
      type: "string",
      value: "<name>",
      description: "Scope the theme to that name: lower-case letters, digits and hyphens.",
    },
    out: {
      type: "string",
      value: "<file>",
      description: "Write the CSS there, not to the standard output.",
    },
  },
  async run({ positionals, values }, io) {
    const { PRESETS, customValues, scopedCss, themeCss } = await import("../themes/theme.ts");
    if (values.list) {
      io.out(PRESETS.map((p) => `${p.name}\t${p.doc}`).join("\n"));
      return 0;
    }
    const [preset = "native"] = positionals;
    const set: Record<string, string> = {};
    if (values.values) {
      const given: unknown = JSON.parse((await read(values.values)) as string);
      if (typeof given !== "object" || given === null || Array.isArray(given))
        throw new UsageError("--values is a JSON object of token names to values");
      for (const [k, v] of Object.entries(given)) {
        if (typeof v !== "string") throw new UsageError(`--values: ${k} is not a string`);
        set[k.replace(/^--pg-/, "")] = v;
      }
    }
    for (const entry of values.set ?? []) {
      const at = entry.indexOf("=");
      if (at < 1) throw new UsageError(`--set takes <token>=<value>, not ${entry}`);
      set[entry.slice(0, at).replace(/^--pg-/, "")] = entry.slice(at + 1);
    }
    if (values.name !== undefined && !/^[a-z][a-z0-9-]*$/.test(values.name))
      throw new UsageError("--name is lower-case letters, digits and hyphens");
    const theme = customValues(preset, set);
    const css = values.name ? scopedCss(values.name, theme) : themeCss(undefined, theme);
    if (values.out) {
      const { writeFile } = await import("node:fs/promises");
      await writeFile(values.out, css);
    } else io.out(css.trimEnd());
    return 0;
  },
});

const VERIFY = command({
  name: "verify",
  summary: "Checks a built site that holds a playgrounds directory, as its host serves it.",
  args: ["<site-dir> --base <base>"],
  details:
    "Reads the site's header file and applies it as the host does (packages/build/verify.ts,\ndocs/hosts.md). It fails on a frame with no policy or two, a frame document that is not the\nframework's, a page policy that does not allow the sources `headers.json` lists for pages or that\nlimits no frame (no `frame-src`, `child-src` or `default-src`, or one that allows any host), a\nmissing blob, and a rule the host would refuse. With --online it asks the live site instead of\nreading the header file, and also fails on a document that is not the directory's.",
  options: {
    base: {
      type: "string",
      value: "<base>",
      description: "The URL path the site serves the directory under.",
    },
    host: {
      type: "string",
      value: "cloudflare|netlify|nginx|caddy|none",
      description:
        "The host (default `cloudflare`); `none` sends no headers, so each page carries its policy in a meta element (D75).",
    },
    online: {
      type: "string",
      value: "<origin>",
      description:
        "Ask the live site at <origin> (`https://example.org`) for `index.json`, each frame document, the framed embed's page and each page with a playground: the same checks read the headers it answers, and `index.json` and the framework's documents must be the directory's, byte for byte. Only `GET` requests with no cookie, to that origin alone, for 10 minutes at most.",
    },
    ...RENDER_OPTIONS,
  },
  async run({ positionals, values }, io) {
    const [site] = positionals;
    if (!site || !values.base) throw new UsageError("verify needs a site directory and --base");
    const { HOSTS } = await import("../headers/index.ts");
    const host = (values.host ?? "cloudflare") as Host;
    if (!HOSTS.includes(host)) throw new UsageError(`unknown host ${host}`);
    const render = renderOptions(values);
    const { ORIGIN, siteOrigin } = await import("./online.ts");
    if (values.online !== undefined && siteOrigin(values.online) === undefined)
      throw new UsageError(`--online takes ${ORIGIN}`);
    const online = values.online === undefined ? {} : { online: values.online };
    const { verifySite } = await import("./verify.ts");
    const { report } = await import("../conformance/findings.ts");
    const findings = await verifySite(site, { base: values.base, host, ...online, ...render });
    io.out(report(findings));
    const failed = findings.filter((f) => !f.ok).length;
    io.out(failed === 0 ? `\n${findings.length} checks passed` : `\n${failed} checks failed`);
    return failed === 0 ? 0 : 1;
  },
});

/**
 * Every command, in the order of its first word. A command is a row here, its options in its row; an
 * option that several commands share is a group above (`REMOTE_OPTIONS`, `RENDER_OPTIONS`,
 * `ENGINE_OPTIONS`), and a security switch's flag comes from its own directory (`switchOptions`).
 */
export const COMMANDS: readonly Command[] = [
  CHECK,
  COMPOSE,
  ENGINES,
  EXERCISES,
  FRAMES,
  HEADERS,
  PAGES,
  ...REMOTE,
  SERVE,
  SITE,
  THEME,
  VERIFY,
  ...WORKER_COMMANDS,
];

/** What `docs/cli.md` says before the commands. */
const INTRO = `# The paidia command

<!-- Printed from the rows of packages/build/cli.ts by \`node packages/adapters/gen/write.ts --write\`: change them there. -->

\`paidia\` is the command of the npm package \`@paidia/core\` (and of the dev shell): it checks a
language package, builds and checks a playgrounds directory, prints the headers it needs, finishes
the pages of a site that uses it, and runs a remote's engines.`;

/**
 * The command, and its version: the npm package's (`dist/build/cli.js`, its `package.json` two
 * directories up), or in the repository the framework train's, `paidia.version` of the root's
 * `package.json` (D82), which is the version the npm package is built with.
 */
const PAIDIA: Program = {
  name: "paidia",
  async version() {
    const { readFile } = await import("node:fs/promises");
    const manifest = JSON.parse(
      await readFile(new URL("../../package.json", import.meta.url), "utf8"),
    ) as { version?: string; paidia?: { version?: string } };
    const version = manifest.paidia?.version ?? manifest.version;
    if (version === undefined) throw new Error("the package.json of paidia names no version");
    return version;
  },
};

/** `docs/cli.md`. */
export const cliReference = (): string => referenceOf(COMMANDS, INTRO, PAIDIA);

/** Runs one command; the exit status. */
export function run(argv: readonly string[], io: Io): Promise<number> {
  return dispatch(COMMANDS, argv, io, PAIDIA);
}

if (import.meta.main) {
  process.exitCode = await run(process.argv.slice(2), {
    out: (text) => console.log(text),
    err: (text) => console.error(text),
  });
}
