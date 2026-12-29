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
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import type { KitOptions, RemoteOptions } from "../conformance/kit.ts";
import { printable } from "../data/printable.ts";
import type { Manifest, NativeEntry, Policy } from "../protocol/index.ts";
import type { RenderOptions } from "../headers/index.ts";
import type { ServeOptions } from "../serve/index.ts";
import type { ImportMap } from "./inline-scripts.ts";
import type { ModuleReport } from "./module-report.ts";
import { count } from "./count.ts";
import { type AnyTools, FRAME_TOOLS, flagsOf, TOOLS } from "../sandbox/node.ts";
import type { SwitchValues } from "../sandbox/rules.ts";
import {
  type Args,
  checkChoice,
  type Command,
  command,
  dispatch,
  type Io,
  type Options,
  type Program,
  referenceOf,
  UsageError,
} from "./cli-table.ts";
import { WORKER_COMMANDS } from "./worker-commands.ts";

export type { Io } from "./cli-table.ts";

async function manifestOf(dir: string): Promise<Manifest> {
  const { readFile } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { formatIssues, manifestSchema, validate } = await import("../protocol/index.ts");
  const text = await readFile(join(dir, "manifest.json"), "utf8").catch(() => {
    throw new Error(`${dir} is no built language package: it holds no manifest.json`);
  });
  const result = validate(manifestSchema, JSON.parse(text));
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

/** Where a command takes the framework's files from. */
const CDN_FROM = {
  type: "string",
  value: "<dir>",
  description: "The framework's `cdn/` directory (default: this npm package's).",
} as const satisfies Options[string];

/**
 * Where `check`, `exercises` and `pages` run the workers: in this process, or through a remote.
 */
const REMOTE_OPTIONS = {
  remote: {
    type: "string",
    value: "<url>",
    description:
      "Run every worker through the remote at <url> (`ws://…`, https://github.com/paidia-dev/paidia/blob/main/docs/remote.md) instead of in this process.",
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
      "Start a remote on loopback over the engines directory <dir> (`paidia engines`) and run every worker through it. Needs `paidia-remote`, the program of @paidia/remote.",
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
    const file = values["ticket-secret-file"];
    // `Buffer.from` would stop at the first character that is no hex, and sign with the rest.
    const hex = (await read(file))?.trim();
    if (hex !== undefined && !/^(?:[0-9a-f]{2})+$/i.test(hex))
      throw new Error(`${file}: the remote's ticket secret is in hex, and this is not`);
    const secret = hex === undefined ? undefined : Buffer.from(hex, "hex");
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

/** What the file of `--native` holds, which `nativeEntries` checks against the package. */
async function nativeFile(
  file: string | undefined,
): Promise<Record<string, NativeEntry> | undefined> {
  const text = await read(file);
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${file} is no JSON: ${messageOf(error)}`);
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
    choices: ["keep", "detach"],
    description:
      "`keep` (default) leaves the site's own `X-Frame-Options` on the frames and the embed page; `detach` removes it there, so `frame-ancestors` decides.",
  },
  "embed-ancestors": {
    type: "string",
    value: "<sources>",
    description:
      "Who may frame the framed embed's page, `embed/` (`site --embed-page`), as `frame-ancestors` sources (default `*`); every frame document of the directory allows them too.",
  },
  threads: {
    type: "string",
    choices: ["off"],
    description:
      "`off`: no frame document is isolated, also where the directory was built with them: a variant that needs threads does not run, and its package's next one does.",
  },
} as const satisfies Options;

/** `--frame-ancestors`, `--x-frame-options`, `--embed-ancestors` and `--threads` as render options. */
function renderOptions(values: Args<typeof RENDER_OPTIONS>["values"]): Omit<RenderOptions, "base"> {
  const frameOptions = values["x-frame-options"];
  return {
    ...(values["frame-ancestors"] === undefined
      ? {}
      : { frameAncestors: values["frame-ancestors"] }),
    ...(frameOptions === undefined ? {} : { xFrameOptions: frameOptions }),
    ...(values["embed-ancestors"] === undefined
      ? {}
      : { embedAncestors: values["embed-ancestors"] }),
    ...(values.threads === undefined ? {} : { threads: values.threads }),
  };
}

/** The security switches' flags (D105, D134), one per switch of `tools`: a new switch adds its own. */
function switchOptions(tools: AnyTools): Options {
  return Object.fromEntries(
    Object.entries(flagsOf(tools)).map(([id, flag]) => [
      id,
      {
        ...flag,
        description: `The pages' \`sandbox.${id}\`, as \`configure({ sandbox })\` takes it.`,
      },
    ]),
  );
}

/** The settings of `site` and `verify` in a file, which the Nix library writes. */
const SETTINGS_FILE = {
  settings: {
    type: "string",
    value: "<file.json>",
    description:
      "A JSON object of this command's options: `embedPage` for --embed-page, a list where an option is repeated, and for `site` the switches under `sandbox`, as `configure({ sandbox })` takes them. A relative path in it is from the file's own directory. An option given beside it wins. `lib.mkPlaygrounds` and `lib.checkSite` take the same names.",
  },
} as const satisfies Options;

/** An option's name as a key of a settings file, and as an argument of the Nix library. */
const settingOf = (option: string): string =>
  option.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());

/**
 * What a settings file says, as the values of `options`; `sandbox` apart, unchecked, where `switches`.
 * A directory is taken from the file's own. What is no JSON, a key that is no option's, or a value the
 * option does not take, is a `UsageError`.
 */
async function settingsIn<O extends Options>(
  file: string | undefined,
  options: O,
  switches = false,
): Promise<{ values: Args<O>["values"]; sandbox?: unknown }> {
  if (file === undefined) return { values: {} as Args<O>["values"] };
  const { dirname, resolve } = await import("node:path");
  const text = (await read(file)) as string;
  let given: unknown;
  try {
    given = JSON.parse(text);
  } catch (error) {
    throw new UsageError(`${file}: no JSON: ${messageOf(error)}`);
  }
  if (typeof given !== "object" || given === null || Array.isArray(given))
    throw new UsageError(`${file}: a JSON object of settings, not ${JSON.stringify(given)}`);
  const { sandbox, ...rest } = given as Record<string, unknown>;
  if (sandbox !== undefined && !switches) throw new UsageError(`${file}: unknown setting sandbox`);
  const values: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rest)) {
    const [name, option] = Object.entries(options).find(([o]) => settingOf(o) === key) ?? [];
    if (name === undefined || option === undefined)
      throw new UsageError(`${file}: unknown setting ${key}`);
    const texts = option.multiple ? value : [value];
    const type = option.type === "boolean" ? "true or false" : "a string";
    if (!Array.isArray(texts) || texts.some((text) => typeof text !== option.type))
      throw new UsageError(`${file}: ${key} is ${option.multiple ? "a list of strings" : type}`);
    checkChoice(`${file}: ${key}`, option, texts);
    values[name] = option.value === "<dir>" ? resolve(dirname(file), String(value)) : value;
  }
  return {
    values: values as Args<O>["values"],
    ...(sandbox === undefined ? {} : { sandbox }),
  };
}

// ---- The commands, by name --------------------------------------------------------------------

const CHECK = command({
  name: "check",
  summary: "Checks a built language package with the conformance kit.",
  args: ["<package-dir> [options.json]"],
  details:
    "The JSON file after the package directory holds the kit's options (https://github.com/paidia-dev/paidia/blob/main/docs/guide.md). A worker with no browser variant is checked only through a remote: --engines or --remote.",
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
        "Also print the modules of the elements a playground of the package loads, with their sizes.",
    },
    json: {
      type: "boolean",
      description:
        "Print one JSON array and nothing else on standard output: the findings, `{ check, ok, warning?, message? }`; with --modules the modules, and the findings on standard error.",
    },
    element: {
      type: "string",
      value: "<dir>",
      description:
        "With --modules: the directory that holds the elements' `element/` and `chunks/` (default: this npm package's `cdn/`).",
    },
  },
  async run({ positionals, values }, io) {
    const [dir, optionsFile] = positionals;
    if (!dir) throw new UsageError("check needs a package directory");
    const files = await (await import("node:fs/promises")).readdir(dir);
    if (files.includes("source.json") && !files.includes("manifest.json"))
      throw new Error(
        `${dir} is a package's source: build it first, paidia package ${dir} <out-dir>`,
      );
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
          findings.push({
            check: `manifest ${path}`,
            ok: true,
            warning: true,
            message: `${message} (a host ignores it)`,
          });
      }
      const json = values.json === true;
      if (!json) io.out(report(findings));
      else if (values.modules) io.err(report(findings));
      else io.out(JSON.stringify(findings, null, 2));
      if (values.modules) {
        const { moduleReport } = await import("./module-report.ts");
        io.out(
          await printModules(
            [moduleReport(values.element ?? frameworkCdn(), await manifestOf(dir))],
            json,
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
    "The hidden parts, each closed by the manifest's terminator, then the code, and the line where the code starts.",
  options: {
    code: { type: "string", value: "<file>", description: "The code." },
    setup: {
      type: "string",
      value: "<file>",
      description: "With --code: the setup, which runs first.",
    },
    prelude: {
      type: "string",
      value: "<file>",
      description: "With --code: the prelude, which runs after the setup.",
    },
    exercise: {
      type: "string",
      value: "<dir>",
      description: "An exercise's directory, whose files say each part.",
    },
    part: {
      type: "string",
      choices: ["template", "solution"],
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
      const { discover } = await import("../conformance/exercise-files.ts");
      const found = (await discover(values.exercise, manifest.extensions)).exercises;
      const exercise = found.find((e) => e.path === ".") ?? found[0];
      if (!exercise) throw new UsageError(`no exercise under ${values.exercise}`);
      const role = values.part ?? "template";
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
    "Writes `<engines-dir>/<id>.<build>/`: the package and its `remote.json`. A hosted worker runs `worker world` through --node and --cli.\n\nA package with a link that leads out of <package-dir>, other than straight to a path of the Nix store, is refused.",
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
        "The program a hosted worker runs, given `worker world …` (default: this command).",
    },
    compact: {
      type: "boolean",
      description:
        "For a site that is built with `paidia site --compact`: a remote runs a package for the pages that have the same form of it.",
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
        "A JSON file of the entries of the workers that declare `remote`, by worker id, whose hashes the manifest lists: each a `command`, and if need be `env`, `limits` and `closure` (the paths of the Nix store that a jail may read).",
    },
  },
  async run({ positionals, values }, io) {
    const [dir, engines] = positionals;
    if (!dir || !engines)
      throw new UsageError("engines needs a package directory and an engines directory");
    const { writeEngine } = await import("./engines.ts");
    const native = await nativeFile(values.native);
    const closure = await read(values.closure);
    const made = await writeEngine(dir, engines, {
      hosted: [values.node ?? process.execPath, values.cli ?? fileURLToPath(import.meta.url)],
      ...(values.compact ? { compact: true } : {}),
      ...(native === undefined ? {} : { native }),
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
    "Each cell (a file with one of the package's extensions) and each exercise (a directory with `template`, `solution` and `tests` files) under `<dir>`, in each browser variant of the package's workers, or through a remote with --engines or --remote (https://github.com/paidia-dev/paidia/blob/main/docs/building.md). It names each failure and exits 1.",
  options: {
    output: {
      type: "string",
      value: "<id>",
      description:
        "The output that answers an exercise's tests (default: those that declare `tests`, else `check`).",
    },
    mode: {
      type: "string",
      choices: ["tests", "gaps"],
      description:
        "`tests` (default): the template fails the tests and the solution passes them; `gaps`: both run clean, with no tests file.",
    },
    ...REMOTE_OPTIONS,
  },
  async run({ positionals, values }, io) {
    const [dir, src] = positionals;
    const mode = values.mode ?? "tests";
    if (!dir || !src) throw new UsageError("exercises needs a package directory and a directory");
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
    "Copies the frame documents (`<policy>/<hash>.html`) of the framework's npm package into `<out-dir>`: serve it as `text/html`, call `configure({ frames: \"<its URL>\" })`, and give the page's policy `frame-src 'self'`. A switch's flag also writes the frames made for its value.",
  options: {
    from: CDN_FROM,
    ...switchOptions(FRAME_TOOLS),
  },
  async run({ positionals, values }, io) {
    const [target] = positionals;
    if (!target) throw new UsageError("frames needs an output directory");
    const { readdir } = await import("node:fs/promises");
    const { join } = await import("node:path");
    const { copy } = await import("./output.ts");
    const from = join((values["from"] as string | undefined) ?? frameworkCdn(), "frames");
    const found = await readdir(from).catch(() => undefined);
    if (found === undefined)
      throw new Error(
        `no frame documents in ${from}: run this from the npm package, or pass --from <cdn dir>`,
      );
    // The documents may be the Nix store's: the next run writes over the copy.
    await copy(from, target);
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

/** The options of `headers` that say how a directory is served. */
const OF_DIRECTORY = ["base", "host", "json", "into", ...Object.keys(RENDER_OPTIONS)];
/** The options of `headers` that are a page's own policy, each with the one it goes with. */
const OF_PAGE: Readonly<Record<string, string | undefined>> = {
  cdn: undefined,
  importmap: undefined,
  "trusted-types": undefined,
  connect: "cdn",
  "served-frames": "cdn",
  styles: "cdn",
  network: "cdn",
  from: "importmap",
};

/**
 * Refuses options of `headers` that do not go together: they are security headers, so one that did
 * nothing would leave a site with another policy than its author asked for.
 */
function fitting(dir: string | undefined, values: Readonly<Record<string, unknown>>): void {
  for (const option of Object.keys(values)) {
    if (option in OF_PAGE && dir !== undefined)
      throw new UsageError(
        `--${option} is about a page's own policy, not about the directory's header file: leave out ${dir}`,
      );
    const needs = OF_PAGE[option];
    if (needs !== undefined && !(needs in values))
      throw new UsageError(`--${option} needs --${needs}`);
    if (OF_DIRECTORY.includes(option) && dir === undefined)
      throw new UsageError(`--${option} needs a directory`);
  }
}

const HEADERS = command({
  name: "headers",
  summary:
    "Prints the headers a playgrounds directory needs, or joins them into the site's own file, or prints what a page adds to its policy.",
  args: [
    "<dir> --base <base> --host <host>",
    "<dir> --base <base> --host <vercel|firebase> --into <file>",
    "<dir> --base <base> --json",
    "--cdn <url>… [--importmap <url>] [--trusted-types]",
    "--importmap <url> [--trusted-types]",
    "--trusted-types",
  ],
  details: [
    "With a directory: the header file for the directory served under `<base>`, from its `headers.json`, on the standard output. The file begins with a comment: the policy that a page with a playground needs, which the site's own headers send (https://github.com/paidia-dev/paidia/blob/main/docs/hosts.md). JSON has no comments, so for `vercel` and `firebase` standard error says it. Every other form is about a page's own policy, and takes no directory.",
    "With --into: Vercel and Firebase Hosting read one JSON file of the whole site, and the command joins the directory's rules into it: they take the place of those that an earlier run wrote, after the site's own, and every other setting stays. A second run changes nothing. A file with comments, which only Firebase takes, would lose them: the command says so and writes nothing.",
    "With --cdn: what a page that loads the elements and languages from a CDN adds to its policy: `script-src` and `connect-src` for the CDN's prefixes, `img-src` for the images a program draws, and what the flags below add. Never `'unsafe-eval'`.",
    "With --importmap: the import map of a page that loads the elements from a CDN, `<url>` the core package's URL there: the `<script type=\"importmap\">` line, then its hash in `script-src`, alone or with the rest of a CDN page's additions.",
    "With --trusted-types: the two directives of a page that enforces Trusted Types, `require-trusted-types-for 'script'` and `trusted-types paidia paidia-loader`. A page's own scripts that use a sink add their policies by hand; an inline frame cannot run under them (serve the frames).",
  ].join("\n\n"),
  options: {
    base: {
      type: "string",
      value: "<base>",
      description: "With a directory: the URL path the site serves it under.",
    },
    host: {
      type: "string",
      choices: ["cloudflare", "netlify", "vercel", "firebase", "nginx", "caddy", "apache"],
      description: "With a directory: the host whose file it is.",
    },
    into: {
      type: "string",
      value: "<file>",
      description:
        "With `--host vercel` or `firebase`: the site's own `vercel.json` or `firebase.json`, which the rules are joined into; a new one if there is none.",
    },
    json: {
      type: "boolean",
      description:
        "With a directory: the path, name and value of each header as JSON, for a server framework's own settings.",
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
        "With --cdn: an origin of the page's `sandbox.network`, in `connect-src` for an inline frame, which inherits the page's policy.",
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
    fitting(positionals[0], values);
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
    const trusted = values["trusted-types"] ? headers.trustedTypesAdditions() : {};
    /** The policy's lines, after the map's element when there is one. */
    const page = (additions: Record<string, string[]>) =>
      map === undefined ? directives(additions) : `${map.element}\n${directives(additions)}`;
    if (values.cdn === undefined && (map !== undefined || values["trusted-types"])) {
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
    if (!dir || !values.base || (values.host === undefined) === !values.json)
      throw new UsageError("headers needs a directory, --base, and --host or --json");
    const { host, into } = values;
    if (into !== undefined && (host === undefined || !headers.hasSiteFile(host))) {
      const own = host && headers.SERVER_FILES[host];
      const instead = own ? `> ${join(dir, own)}` : ">> <site>/_headers";
      throw new UsageError(
        host === undefined
          ? "--into needs --host vercel or firebase"
          : `--into is for vercel and firebase, which read one JSON file of the whole site. For ${host} leave it out, and write what is printed with ${instead}`,
      );
    }
    const render = { base: values.base, ...renderOptions(values) };
    const data = headers.validateHeadersData(
      JSON.parse(await readFile(join(dir, "headers.json"), "utf8")),
    );
    if (host !== undefined && headers.hasSiteFile(host)) {
      io.err(headers.policyNote(data).join("\n"));
      if (into !== undefined) {
        const { joinInto } = await import("./site-file.ts");
        const site = await joinInto({ host, file: into, dir, data, render });
        const { file, did, joined } = site;
        const rules = count(site.rules.length, "rule");
        io.out(
          did === "kept"
            ? `${file} holds the ${rules} for ${render.base} already`
            : `${file}: ${did === "started" ? "written with" : "now holds"} the ${rules} for ${render.base}`,
        );
        if (
          host === "firebase" &&
          joined.sites.some(({ settings: s }) => !(s["public"] ?? s["source"]))
        )
          io.err('Firebase Hosting needs "public" beside "headers": the folder of the built site.');
        return 0;
      }
    }
    io.out(
      (host === undefined
        ? headers.toJson(headers.rulesFor(data, render))
        : headers.renderFor(host, data, render)
      ).trimEnd(),
    );
    return 0;
  },
});

const PAGES = command({
  name: "pages",
  summary:
    "Finishes the playgrounds of a built site's pages: makes them of the fences a generator left, answers their notes, computes their outputs, and runs each one, so that a broken one fails the build.",
  args: ["<site-dir> <playgrounds-dir>"],
  details:
    "It runs the code of your pages on this machine, with your rights and not in a reader's sandbox. Build only pages whose authors you would let run a program here; `--no-execute` runs no playground's code.\n\nRun it once, on the pages a site generator has just written. Its steps, in this order, over every `.html` file:\n\n- `fences`: a code block whose fence said `playground` becomes one, and the part fences before it (`setup`, `tests`, `hint`, `solution` and the others) go into it, if the generator kept the fence's words: mdBook does, Hugo with a render hook (https://github.com/paidia-dev/paidia/blob/main/docs/generators.md, \"With a fence's words\"). A site whose generator has a Markdown plugin has no such blocks.\n- `notes`: the notes in the code of each `<paidia-playground notes>` are answered by its package (https://github.com/paidia-dev/paidia/blob/main/docs/fences.md, \"Notes\"). An error the notes do not expect and a note with no answer fail the command.\n- `outputs`: each `<paidia-playground precompute>` gets its outputs. An output that fails or takes too long is said on standard error and left out. The playgrounds of one `session` on a page run in one environment, in the page's order; at the first that fails the later ones are left out (https://github.com/paidia-dev/paidia/blob/main/docs/playgrounds.md). A playground that has outputs keeps them.\n- `runs`: every playground is run, as a press of Run would, and one that ends with an error fails the command, with its line. `fails`, `untested` and an `expected` fence say otherwise (https://github.com/paidia-dev/paidia/blob/main/docs/fences.md, \"Words for the build\").\n- `states`: a playground whose fence says `states`, or every one whose package checks in steps with `--states`, has its proof checked a step at a time, and what its outputs that follow the cursor show after each step goes into a file `paidia-states/<hash>.json` at the site's root. The page fetches it at the reader's first press of Step, and starts no engine while the code is as it was built (https://github.com/paidia-dev/paidia/blob/main/docs/playgrounds.md, \"Proof states\"). A proof that does not check fails the command, with the step; `fails` keeps the states before it.\n\nEach package's workers start once for all of it. The command fails after it read every page, with a line for each problem that names the page and the playground, and then it has changed no file. A playground whose package is missing, or whose workers do not start here, is left as it is; standard error says how many, and why.",
  options: {
    only: {
      type: "string",
      multiple: true,
      choices: ["fences", "notes", "outputs", "runs", "states"],
      description: "Do only this step, or each one it is given with.",
    },
    "no-execute": {
      type: "boolean",
      description:
        'Run no code of a page: no package starts, and of the steps `fences` alone is done. For pages whose authors you would not let run a program on this machine (https://github.com/paidia-dev/paidia/blob/main/docs/building.md, "The build runs your pages\' code").',
    },
    states: {
      type: "boolean",
      description:
        'Write the proof states of every playground whose package checks in steps, not only of those whose fence says `states` (https://github.com/paidia-dev/paidia/blob/main/docs/playgrounds.md, "Proof states"). A site with many proofs of its own has them all.',
    },
    base: {
      type: "string",
      value: "<url>",
      description:
        "Where the site serves the playgrounds directory, for the playgrounds that `fences` makes (default `/paidia/`).",
    },
    allow: {
      type: "string",
      multiple: true,
      choices: ["toolbar", "keymap", "live", "start", "disable", "session", "notes"],
      description:
        'An option that the fences `fences` reads may give besides the default ones (https://github.com/paidia-dev/paidia/blob/main/docs/fences.md, "`allow` and `defaults`").',
    },
    "tab-groups": {
      type: "string",
      value: "<label>",
      description:
        'Join neighbouring playgrounds whose fences have the word `tab` into one group with a tab for each. <label> says what the reader chooses, such as `Language`, and a choice holds in every group of the site that has the tab (https://github.com/paidia-dev/paidia/blob/main/docs/fences.md, "Tabs").',
    },
    mistakes: {
      type: "string",
      choices: ["warn", "error", "off"],
      description:
        'What to do where a fence that `fences` reads says something that nothing takes: say it (default), fail the command, or nothing (https://github.com/paidia-dev/paidia/blob/main/docs/fences.md, "Mistakes").',
    },
    "other-words": {
      type: "string",
      multiple: true,
      value: "<word>",
      description: "A word that another tool of the site reads from a fence, which is no mistake.",
    },
    ...REMOTE_OPTIONS,
    remote: {
      ...REMOTE_OPTIONS.remote,
      description:
        "Run the packages that the remote at <url> holds (`ws://…`, https://github.com/paidia-dev/paidia/blob/main/docs/remote.md) through it, such as those with no browser variant, and the others in this process.",
    },
    engines: {
      ...REMOTE_OPTIONS.engines,
      description:
        "Start a remote on loopback over the engines directory <dir> (`paidia engines`), and run the packages it holds through it, the others in this process. Needs `paidia-remote`, the program of @paidia/remote.",
    },
    jobs: {
      type: "string",
      value: "<n>",
      description:
        "How many packages work at the same time (default: one less than the processor's cores, 1 to 4). The playgrounds of one package run one after the other.",
    },
    "timeout-ms": {
      type: "string",
      value: "<ms>",
      description:
        "How long a package's workers may take to start, and for each answer or step of a run, in milliseconds (default 60000).",
    },
    "diagnostics-ms": {
      type: "string",
      value: "<ms>",
      description:
        "How long to wait for a package's diagnostics once its notes are answered, in milliseconds (default 3000). A package that publishes none by then has no error. One that says it is still checking the code is waited for until it is done, at most --timeout-ms in all; if it is not done by then, the command fails.",
    },
  },
  async run({ positionals, values }, io) {
    const [site, playgrounds] = positionals;
    if (!site || !playgrounds)
      throw new UsageError("pages needs a site and a playgrounds directory");
    const timeoutMs = milliseconds("timeout-ms", values["timeout-ms"]);
    const groups = values["tab-groups"];
    const otherWords = values["other-words"];
    const diagnosticsMs = milliseconds("diagnostics-ms", values["diagnostics-ms"]);
    const { buildPages, PAGES_STEPS } = await import("./pages.ts");
    const { only, allow } = values;
    const execute = !values["no-execute"];
    if (!execute) {
      const asked = [
        ...(only ?? []).filter((step) => step !== "fences").map((step) => `--only ${step}`),
        ...(["states", "remote", "engines"] as const)
          .filter((name) => values[name])
          .map((name) => `--${name}`),
      ];
      if (asked.length > 0)
        throw new UsageError(`--no-execute runs no code of a page, which ${asked[0]} asks for`);
    }
    const jobs = values.jobs === undefined ? undefined : Number(values.jobs);
    if (jobs !== undefined && !(Number.isSafeInteger(jobs) && jobs > 0))
      throw new UsageError(`--jobs takes a number from 1, not ${values.jobs}`);
    return throughRemote(values, async (remote) => {
      const done = await buildPages(site, {
        playgrounds,
        warn: io.err,
        ...(only === undefined ? {} : { only }),
        ...(execute ? {} : { execute }),
        ...(values.states ? { states: true } : {}),
        ...(jobs === undefined ? {} : { jobs }),
        fences: {
          ...(values.base === undefined ? {} : { base: values.base }),
          ...(allow === undefined ? {} : { allow }),
          ...(groups === undefined ? {} : { tabGroups: { label: groups, sync: groups } }),
          ...(values.mistakes === undefined ? {} : { mistakes: values.mistakes }),
          ...(otherWords === undefined ? {} : { otherWords }),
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
          (only?.includes(step) ?? (execute || step === "fences")) &&
          (step !== "states" || done.states > 0 || only !== undefined),
      );
      io.out(`${count(done.pages, "page")} written: ${steps.map((step) => did[step]).join(", ")}`);
      return 0;
    });
  },
});

const PACKAGE = command({
  name: "package",
  summary: "Builds a language package from its source, for a site or for npm.",
  args: ["<source-dir> <out-dir>"],
  details:
    "<source-dir> holds `source.json` and the files it names: the workers your own build made, the grammar and the examples (https://github.com/paidia-dev/paidia/blob/main/docs/guide.md). <out-dir> gets a copy of them and `manifest.json`, with every file's hash and size; large files are split and others compressed. `lib.mkLanguage` does the same in a flake.\n\n<out-dir> is new or empty, or it holds a package, and then everything in it is replaced once the new package is whole. Any other directory is refused. A `.git` in it stays, and one in <source-dir> is not copied.\n\nWith --npm, <out-dir> is an npm package instead, ready for `npm publish`: `package.json`, a README and `cdn/`, which a site takes with `paidia site` and a CDN serves. It is replaced only if it holds nothing but these three. <source-dir> may then also be a package that is built already, with no link that leads out of it, other than straight to a path of the Nix store.",
  options: {
    npm: {
      type: "string",
      value: "<name>[@<version>]",
      description:
        "Write an npm package of this name (`@me/tally`), of the manifest's version unless one is given.",
    },
    "part-bytes": {
      type: "string",
      value: "<size>",
      description:
        "Store a file larger than <size> as parts of at most that size, which the page joins (default 16MiB; bytes, or a number with KiB, MiB or GiB).",
    },
    "no-compile-grammar": {
      type: "boolean",
      description:
        "Ship the grammar alone, without the form of it that is compiled for a faster page.",
    },
    native: {
      type: "string",
      value: "<file>",
      description:
        "A JSON file of the entries of the workers that declare `remote`, as `paidia engines` takes it: the manifest gets their hashes.",
    },
    frames: {
      type: "string",
      value: "<dir>",
      description:
        "With --npm: the frame documents, as `paidia site` takes them (default: this npm package's).",
    },
  },
  async run({ positionals, values }, io) {
    const [from, out] = positionals;
    if (!from || !out) throw new UsageError("package needs a source and an output directory");
    const { packageLanguage, parseSize } = await import("./assemble.ts");
    const usage = <T>(read: () => T): T => {
      try {
        return read();
      } catch (error) {
        throw new UsageError(messageOf(error));
      }
    };
    const { "part-bytes": size } = values;
    const native = await nativeFile(values.native);
    const options = {
      ...(size === undefined ? {} : { partBytes: usage(() => parseSize(size)) }),
      ...(values["no-compile-grammar"] ? { compileGrammar: false } : {}),
      ...(native === undefined ? {} : { native }),
    };
    if (values.npm === undefined) {
      if (values.frames !== undefined) throw new UsageError("--frames goes with --npm");
      const { name, version } = await packageLanguage(from, out, options);
      io.out(`wrote ${out}: ${name} ${version}`);
      return 0;
    }
    const { directoryForNpm, npmName, writeLanguageNpm } = await import("./npm-language.ts");
    const { NPM_PACKAGE } = await import("./built-files.ts");
    const { replaceOutput } = await import("./output.ts");
    const named = usage(() => npmName(values.npm as string));
    const { access, mkdtemp, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const has = (file: string) =>
      access(join(from, file)).then(
        () => true,
        () => false,
      );
    const built = !(await has("source.json")) && (await has("manifest.json"));
    if (built && Object.keys(options).length > 0)
      throw new UsageError(`${from} is built already: --npm alone goes with it`);
    const temporary = built ? undefined : await mkdtemp(join(tmpdir(), "paidia-package-"));
    try {
      const packageDir = temporary ? join(temporary, "package") : from;
      if (temporary) await packageLanguage(from, packageDir, options);
      const frames = values.frames ?? frameworkCdn();
      await replaceOutput([from], out, NPM_PACKAGE, (dir) =>
        writeLanguageNpm({ out: dir, packageDir, frames, ...named }),
      );
    } finally {
      if (temporary) await rm(temporary, { recursive: true, force: true });
    }
    io.out(`wrote ${out}: the npm package ${named.name}, for npm publish ${directoryForNpm(out)}`);
    return 0;
  },
});

/** Where `serve` listens: `--listen`, or `--port` on loopback. */
function addressOf(
  listen: string | undefined,
  port: string | undefined,
): { host: string; port: number } {
  if (listen !== undefined && port !== undefined)
    throw new UsageError("--listen and --port exclude each other");
  const at = /^(\[[^[\]]+\]|[^[\]]+):(\d+)$/.exec(listen ?? `127.0.0.1:${port ?? 8080}`);
  if (at === null || Number(at[2]) > 65535)
    throw new UsageError(
      listen === undefined
        ? `--port takes a number up to 65535, not ${port}`
        : `--listen takes <host>:<port>, not ${listen}`,
    );
  return { host: (at[1] as string).replace(/^\[(.*)\]$/, "$1"), port: Number(at[2]) };
}

/** The handler of a playgrounds directory; an error in words where the directory is none. */
async function directoryHandler(dir: string, options: ServeOptions) {
  const { stat } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { serveDirectory, toNodeHandler } = await import("../serve/index.ts");
  if (!(await stat(join(dir, "index.json")).catch(() => undefined))?.isFile())
    throw new Error(`${dir} is no playgrounds directory: it holds no index.json`);
  return toNodeHandler(serveDirectory(dir, options));
}

/** Listens, and gives the address as a URL: the real port, and an IPv6 host in brackets. */
async function listenOn(server: Server, host: string, port: number): Promise<string> {
  const { EventEmitter } = await import("node:events");
  server.listen(port, host);
  try {
    await EventEmitter.once(server, "listening");
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    const why =
      code === "EADDRINUSE"
        ? "another program listens there (choose another --port)"
        : messageOf(error);
    throw new Error(`cannot listen on ${host}:${port}: ${why}`);
  }
  const at = server.address() as AddressInfo;
  return `http://${at.family === "IPv6" ? `[${at.address}]` : at.address}:${at.port}`;
}

const SERVE = command({
  name: "serve",
  summary: "Serves a playgrounds directory with its headers.",
  args: ["<dir>"],
  details:
    "The directory is one that `paidia site` or Nix built. If it was built with compressed files (`paidia site --precompress`), a client gets those that it takes. It is served to this machine alone, unless --listen names another address. To try engines beside a site, `paidia-remote --site <dir>` of @paidia/remote serves both (https://github.com/paidia-dev/paidia/blob/main/docs/remote.md).",
  options: {
    base: {
      type: "string",
      value: "<base>",
      description: "The URL path the directory is served under (default `/`).",
    },
    port: {
      type: "string",
      value: "<n>",
      description: "The port on this machine (default 8080; 0 is any free one).",
    },
    listen: {
      type: "string",
      value: "<host:port>",
      description:
        "The address to listen on, in place of `127.0.0.1` and --port: `0.0.0.0:8080` is every network the machine is on.",
    },
    "html-handling": {
      type: "string",
      choices: ["none", "cloudflare"],
      description:
        "`cloudflare` serves `<name>.html` at `<name>` as Cloudflare does (default `none`).",
    },
  },
  async run({ positionals, values }, io) {
    const [dir] = positionals;
    if (!dir) throw new UsageError("serve needs a directory");
    const handling = values["html-handling"] ?? "none";
    const { host, port } = addressOf(values.listen, values.port);
    const { normaliseBase } = await import("../headers/index.ts");
    const base = normaliseBase(values.base ?? "/");
    const handler = await directoryHandler(dir, {
      base,
      htmlHandling: handling,
    });
    const { createServer } = await import("node:http");
    const server = createServer((request, response) => handler(request, response));
    io.out(`serving ${dir} on ${await listenOn(server, host, port)}${base}`);
    return 0;
  },
});

/** What `site` writes, its sandbox apart: a key each of its settings file. */
const SITE_OPTIONS = {
  base: {
    type: "string",
    value: "<base>",
    description: "Where the site serves the directory: also writes `headers/` for that base.",
  },
  compact: {
    type: "boolean",
    description:
      "Store the languages' files compressed, which takes less than half the space: for a host that limits the size of a site, such as GitHub Pages (1 GB), or that compresses nothing. The page unpacks them. Give `paidia engines` the same option.",
  },
  precompress: {
    type: "boolean",
    description:
      "Write `<file>.br` and `<file>.gz` beside each file a host would compress, and headers that serve them from nginx and Caddy.",
  },
  messages: {
    type: "string",
    value: "<dir>",
    description:
      "A directory of the site's own texts, `<tag>.json` for each language, a few words or a whole catalogue: they lie over the shipped catalogues, which the directory holds anyway.",
  },
  titles: {
    type: "string",
    value: "<dir>",
    description:
      "A directory of the site's own titles for what the packages declare, `<package>/<tag>.json` in the shape of a package's `l10n` files: they lie over the package's translations and its manifest.",
  },
  connect: {
    type: "string",
    multiple: true,
    value: "<origin>",
    description:
      "A server of the site's that its pages connect to, such as a remote (`wss://run.example.org`): `headers.json` lists it for the pages' `connect-src`, and `paidia verify` holds each page to it.",
  },
  "embed-page": {
    type: "boolean",
    description:
      "Also write the framed embed's page, `embed/`, for an `<iframe>` or `embedFrame()`; only at the default sandbox.",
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
    description:
      "The directory that holds the elements' `element/` and `chunks/`, with their licence texts beside them (default: this npm package's `cdn/`).",
  },
} as const satisfies Options;

const SITE = command({
  name: "site",
  summary: "Builds a playgrounds directory from built and npm language packages.",
  args: ["<out> <package>…"],
  details:
    "A playgrounds directory from built package directories and from npm language packages (a package's `cdn/` directory), with the framework's frame documents and elements. A switch's flag is the pages' `sandbox` setting (https://github.com/paidia-dev/paidia/blob/main/docs/sandbox.md): the build makes frames for it, records it in `index.json` and writes `element/sandbox.js`, which a page loads in place of `define.js` to configure the same values.\n\n<out> is new or empty, or it holds an earlier build, and then all of that is replaced once the new one is whole. A directory with a file that no build wrote, or that was changed since, is refused. A `.git` stays, and so does a header file that `paidia headers` wrote there (`_headers`, `.htaccess`, `headers/nginx.conf`, `headers/Caddyfile`), unless this build writes it.\n\nA package with a link that leads out of its directory, other than straight to a path of the Nix store, is refused.",
  options: {
    ...SITE_OPTIONS,
    ...switchOptions(TOOLS),
    ...SETTINGS_FILE,
    modules: {
      type: "boolean",
      description:
        "Also print, for each package, the modules of the elements a playground loads and their sizes.",
    },
    json: {
      type: "boolean",
      description:
        "With --modules: print them as one JSON array, and everything else on standard error.",
    },
  },
  async run({ positionals, values: given }, io) {
    const { readFlags } = await import("../sandbox/node.ts");
    if (given.json && !given.modules) throw new UsageError("--json needs --modules");
    const file = await settingsIn(given.settings, SITE_OPTIONS, true);
    const values = { ...file.values, ...given };
    let sandbox: Record<string, unknown>;
    try {
      sandbox = readFlags(given);
    } catch (error) {
      throw new UsageError(messageOf(error));
    }
    if (file.sandbox !== undefined) {
      const { checkSwitches, onlySwitches } = await import("../sandbox/rules.ts");
      try {
        sandbox = { ...onlySwitches(file.sandbox), ...sandbox };
        checkSwitches(sandbox);
      } catch (error) {
        throw new UsageError(`${given.settings}: sandbox: ${messageOf(error)}`);
      }
    }
    const [out, ...packages] = positionals;
    if (!out || packages.length === 0)
      throw new UsageError("site needs an output directory and a package");
    const { join } = await import("node:path");
    const cdn = frameworkCdn();
    const frames = values.frames ?? cdn;
    const element = values.element ?? cdn;
    const embedPage = join(frames, "embed-page.js");
    if (values["embed-page"] && (await read(embedPage).catch(() => undefined)) === undefined)
      throw new UsageError(
        `--embed-page needs the framework's cdn/ directory as --frames: ${frames} holds no embed-page.js`,
      );
    const connect = values.connect === undefined ? {} : { connectSrc: values.connect };
    try {
      (await import("../headers/index.ts")).pageAdditions(connect);
    } catch (error) {
      throw new UsageError(`--connect: ${messageOf(error)}`);
    }
    const { assembleSite, indexIntegrity } = await import("./site.ts");
    await assembleSite({
      out,
      frames,
      element,
      packages,
      ...(values.base === undefined ? {} : { base: values.base }),
      ...(values.compact ? { compact: true } : {}),
      ...(values.precompress ? { precompress: true } : {}),
      ...(values.messages === undefined ? {} : { messages: values.messages }),
      ...(values.titles === undefined ? {} : { titles: values.titles }),
      ...connect,
      ...(values["embed-page"] ? { embedPage } : {}),
      ...sandbox,
      version: await frameworkVersion(),
    });
    // Of several things to say, the JSON alone is for the standard output.
    const say = values.json ? io.err : io.out;
    say(
      `wrote ${out}\nA page on another origin names it with its hash: data-sources="<its URL> ${await indexIntegrity(out)}", or as \`base\` and \`integrity\` in configure({ sources })`,
    );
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

const PACK = command({
  name: "pack",
  summary:
    "Writes the elements and chosen languages as one script, for a page that is opened as a file.",
  args: [
    "<out-dir> <package>…",
    "--page <page.html> <out.html> <package>…",
    "--module <out-dir> <package>…",
  ],
  details:
    'For pages whose playgrounds run where no server is: opened from a disk or a zip file, in a learning platform, or with no network (https://github.com/paidia-dev/paidia/blob/main/docs/offline.md).\n\nThe first form writes a folder, `<out-dir>`: `pack.js`, which holds everything that runs, the style sheets in `element/`, and the licence texts. Its pages load `pack.js` first, with `<script src="…/pack.js"></script>`, and import `@paidia/core/element` as they would from npm. The folder is new or empty, or it holds an earlier pack, which is replaced.\n\nThe second form reads a page that is written for such a folder and writes it as one file, with the script, the sheets that it links and the licence texts in it. The page is in UTF-8. What else its elements, its CSS and its modules load is named, and stays as it is.\n\nThe third form is for a page whose own bundler has the elements from npm, with CodeMirror extensions or a framework, say: `pack.js` is then a module that holds the languages alone, and its default export goes to `configure()`. Each language is a module of its own beside it, which the page loads when a reader first needs it, if the bundler keeps them apart.\n\nA `<package>` is what `paidia site` takes: a built package, a language\'s npm package or a playgrounds directory. One that runs only with threads or on a server is refused. The sandbox is the default. `paidia verify` checks what the first two forms write: the folder, the file, or a site that holds them.',
  options: {
    page: {
      type: "string",
      value: "<page.html>",
      description: "The page to write as one file, with the pack in it.",
    },
    module: {
      type: "boolean",
      description: "Write the languages alone, as a module for the page's own bundler.",
    },
    messages: SITE_OPTIONS.messages,
    titles: SITE_OPTIONS.titles,
    from: CDN_FROM,
  },
  async run({ positionals, values }, io) {
    const [out, ...packages] = positionals;
    if (!out || packages.length === 0)
      throw new UsageError(
        `pack needs ${values.page === undefined ? "an output directory" : "a file to write"} and a package`,
      );
    const { page, module = false } = values;
    if (module && page !== undefined)
      throw new UsageError("--module and --page are two forms of a pack: name one");
    const { packPage, writePack } = await import("./pack.ts");
    const options = {
      cdn: values.from ?? frameworkCdn(),
      packages,
      version: await frameworkVersion(),
      ...(values.messages === undefined ? {} : { messages: values.messages }),
      ...(values.titles === undefined ? {} : { titles: values.titles }),
    };
    const { ids, bytes, asks, moved } =
      page === undefined
        ? await writePack(out, options, { module })
        : await packPage(page, out, options);
    io.out(`wrote ${out}: ${ids.join(", ")} (${(bytes / 1e6).toFixed(1)} MB)`);
    if (asks.length > 0)
      io.err(
        `note: ${out} still loads what is not in it: ${asks.join(", ")}${moved ? ". It stands in another directory than the page, so these addresses now start from there" : ""}`,
      );
    return 0;
  },
});

const TEST_SERVER = command({
  name: "test-server",
  summary: "Serves a built directory to browser tests, with strict headers.",
  args: ["<dir>"],
  details:
    "For a Playwright `webServer` (https://github.com/paidia-dev/paidia/blob/main/docs/guide.md); from a test, `startTestServer()` of `@paidia/core/testing` is the same. <dir> is a playgrounds directory, or a built site that holds one: the server finds it by its `index.json` and `headers.json`, and does not start without.",
  options: {
    port: { type: "string", value: "<n>", description: "The port (default 4310)." },
    mode: {
      type: "string",
      choices: ["full", "none", "site"],
      description:
        "The headers beside the frames' own: `full` (default) is a strict policy for every page, `site` leaves the policy to the pages' own meta elements, `none` sends no header at all.",
    },
    base: {
      type: "string",
      value: "<base>",
      description:
        "Where in <dir> the playgrounds directory is, such as `/paidia/`: needed only where there are several.",
    },
  },
  async run({ positionals, values }, io) {
    const [dir] = positionals;
    if (!dir) throw new UsageError("test-server needs a directory");
    const { startTestServer } = await import("../testing/serve.ts");
    const { mode = "full" } = values;
    const port = Number(values.port ?? 4310);
    if (!Number.isInteger(port) || port < 0 || port > 65535)
      throw new UsageError(`--port takes a number up to 65535, not ${values.port}`);
    const { url } = await startTestServer({
      dir,
      port,
      mode,
      ...(values.base === undefined ? {} : { base: values.base }),
    });
    io.out(`serving ${dir} on ${url} (${mode} headers)`);
    return 0;
  },
});

const THEME = command({
  name: "theme",
  summary: "Prints the CSS of a theme: a preset with tokens of your own.",
  args: ["[<preset>]"],
  details:
    'A preset (default `native`; --list names them) with tokens set from --set or --values. It sets `--pgt-*` in the layer `paidia.themes`, for the whole page, or with --name behind `[data-pg-theme="<name>"]`. A value that is not a colour, a length, a number or a font-family list is refused (https://github.com/paidia-dev/paidia/blob/main/docs/styling.md).',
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
    const { readFile, writeFile } = await import("node:fs/promises");
    const { themes } = await import("./site.ts");
    // The palette's authors and their licence (D235): the preset's own sheet opens with them.
    const [notice = ""] =
      /^\/\*!.*?\*\/\n/s.exec(await readFile(join(await themes(), `${preset}.css`), "utf8")) ?? [];
    const css = notice + (values.name ? scopedCss(values.name, theme) : themeCss(theme));
    if (values.out) {
      await writeFile(values.out, css);
    } else io.out(css.trimEnd());
    return 0;
  },
});

/** What `verify` asks of a site: a key each of its settings file. */
const VERIFY_OPTIONS = {
  base: {
    type: "string",
    value: "<base>",
    description:
      "The URL path the site serves the directory under. Every option but --json goes with it.",
  },
  host: {
    type: "string",
    choices: ["cloudflare", "netlify", "vercel", "firebase", "nginx", "caddy", "apache", "none"],
    description:
      "The host (default `cloudflare`); `none` sends no headers, so each page carries its policy in a meta element.",
  },
  "host-file": {
    type: "string",
    value: "<file>",
    description:
      "With `--host vercel` or `firebase`: the site's own file that holds its header rules (default `vercel.json` or `firebase.json` in the working directory). It must hold those of the directory as `paidia headers --into` joins them.",
  },
  online: {
    type: "string",
    value: "<origin>",
    description:
      "Ask the live site at <origin> (`https://example.org`) for `index.json`, each frame document, the framed embed's page, each page with a playground and four files for how they are cached: the same checks read the headers it answers, and `index.json` and the framework's documents must be the directory's, byte for byte. Only `GET` requests with no cookie, to that origin alone, for 10 minutes at most.",
  },
  remote: {
    type: "string",
    value: "<url>",
    description:
      "Ask the site's remote at <url> (`wss://…`, as the page's `configure` has it) what it serves (`GET <url>info`). It fails for each package that only a remote runs and whose build in this directory the remote lacks, warns of one that has a browser variant too, and fails for a page whose policy does not let it reach the remote (https://github.com/paidia-dev/paidia/blob/main/docs/remote.md).",
  },
  origin: {
    type: "string",
    value: "<origin>",
    description:
      "With --remote and without --online: the site's origin, whose `'self'` in a page's policy reaches a remote there.",
  },
  page: {
    type: "string",
    multiple: true,
    value: "<path>",
    description:
      "Judge this page as one with a playground, by its file's path in <site-dir> (`play/index.html`): a page on which only a script makes the playgrounds, which its HTML does not say. A page that is not there is an error.",
  },
  ...RENDER_OPTIONS,
} as const satisfies Options;

const VERIFY = command({
  name: "verify",
  summary:
    "Checks a playgrounds directory, a pack, or a built site that holds one, as its host serves it.",
  args: ["<directory>", "<site-dir> --base <base>", "<page.html>"],
  details:
    "Without --base, <directory> is a playgrounds directory as `paidia site` or Nix built it, and it is checked alone. Every file the build wrote has to be there and unchanged, by the hashes in `files.json`, and the packages, the frame documents and the translations have to be sound. A header file that `paidia headers` wrote there is not looked at, and a file that no build wrote is a warning.\n\nWith --base it reads a whole site as well: it takes the site's header file and applies it as the host does (https://github.com/paidia-dev/paidia/blob/main/docs/hosts.md). It fails on:\n\n- a frame with no policy or two, or a frame document that is not the framework's;\n- a file cached otherwise than the build says;\n- a page policy that does not allow the sources `headers.json` lists for pages;\n- a page policy that limits no frame: no `frame-src`, `child-src` or `default-src`, or one that allows any host;\n- a rule the host would refuse;\n- on Vercel and Firebase Hosting, a settings file that does not hold the directory's rules as the build gives them now, with the command that joins them.\n\nThree things are warnings. One is a page with no policy at all, except with `--host none`. Another is a site none of whose pages shows a playground in its HTML, since no page's policy was checked then: `--page` names those to check. With `--host none` the third is a site over 1 GB, which GitHub Pages does not publish: `paidia site --compact` makes it smaller.\n\nWith --online it asks the live site instead of reading the header file, and also fails on a document that is not the directory's.\n\nWhat `paidia pack` wrote is checked for a page that is opened as a file: the folder, a site that has the folder at `--base`, or one HTML file. The files of the folder have to be unchanged. A page has to load the pack before every module script and import map, with no policy that limits its scripts, and to load no module from a file and no script or sheet from another host. An import map of the page's own is a warning, since browsers before Chrome 133, Safari 18.4 and Firefox 162 take one map alone, which is the pack's.",
  options: {
    ...VERIFY_OPTIONS,
    ...SETTINGS_FILE,
    json: {
      type: "boolean",
      description:
        "Print the findings as one JSON array of `{ check, ok, warning?, message? }`, and nothing else on standard output.",
    },
  },
  async run({ positionals, values: given }, io) {
    const file = await settingsIn(given.settings, VERIFY_OPTIONS);
    const values = { ...file.values, ...given };
    const [site] = positionals;
    if (!site) throw new UsageError("verify needs a playgrounds directory, or a site and --base");
    const { verifyPack } = await import("./verify-pack.ts");
    const pack = await verifyPack(site, values.base);
    const stray = Object.keys(values).find((option) => option !== "json" && option !== "settings");
    const other = Object.keys(values).find(
      (option) => !["json", "settings", "base"].includes(option),
    );
    if (pack !== undefined && other !== undefined)
      throw new UsageError(`--${other} is not for a pack, which no host's settings change`);
    if (values.base === undefined && stray !== undefined)
      throw new UsageError(`--${stray} needs --base: it is about a site that holds the directory`);
    const { host = "cloudflare" } = values;
    const hostFile = values["host-file"];
    if (hostFile !== undefined) {
      const { hasSiteFile } = await import("../headers/index.ts");
      if (!hasSiteFile(host)) throw new UsageError("--host-file needs --host vercel or firebase");
    }
    const render = renderOptions(values);
    const { ORIGIN, REMOTE_ADDRESS, remoteAddress, siteOrigin } = await import("./online.ts");
    if (values.online !== undefined && siteOrigin(values.online) === undefined)
      throw new UsageError(`--online takes ${ORIGIN}`);
    if (values.origin !== undefined && siteOrigin(values.origin) === undefined)
      throw new UsageError(`--origin takes ${ORIGIN}`);
    if (values.origin !== undefined && (values.remote === undefined || values.online !== undefined))
      throw new UsageError(
        "--origin goes with --remote, and without --online, which says the site's origin itself",
      );
    if (values.remote !== undefined && remoteAddress(values.remote) === undefined)
      throw new UsageError(`--remote takes ${REMOTE_ADDRESS}`);
    const asked = {
      ...(hostFile === undefined ? {} : { hostFile }),
      ...(values.online === undefined ? {} : { online: values.online }),
      ...(values.origin === undefined ? {} : { origin: values.origin }),
      ...(values.remote === undefined ? {} : { remote: values.remote }),
      ...(values.page === undefined ? {} : { page: values.page }),
    };
    const { verifySite } = await import("./verify.ts");
    const { report } = await import("../conformance/findings.ts");
    const findings =
      pack ??
      (await verifySite(
        site,
        values.base === undefined ? {} : { base: values.base, host, ...asked, ...render },
      ));
    if (values.json) {
      io.out(JSON.stringify(findings, null, 2));
      return findings.every((f) => f.ok) ? 0 : 1;
    }
    io.out(report(findings));
    const failed = findings.filter((f) => !f.ok).length;
    io.out(
      `\n${failed === 0 ? `${count(findings.length, "check")} passed` : `${count(failed, "check")} failed`}`,
    );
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
  PACK,
  PACKAGE,
  PAGES,
  SERVE,
  SITE,
  TEST_SERVER,
  THEME,
  VERIFY,
  ...WORKER_COMMANDS,
];

/** The keys of a settings file, by command: the Nix library takes each, or says why not (tests/nix-settings.ts). */
export const SETTINGS = {
  site: [...Object.keys(SITE_OPTIONS).map(settingOf), "sandbox"],
  verify: Object.keys(VERIFY_OPTIONS).map(settingOf),
};

/** What `docs/cli.md` says before the commands. */
const INTRO = `# The paidia command

<!-- Printed from the rows of packages/build/cli.ts by \`node packages/adapters/gen/write.ts --write\`: change them there. -->

\`paidia\` is the command of the npm package \`@paidia/core\`, and of the dev shell. This page is what its \`--help\` says.

| You have | Use, in order |
|---|---|
| a site (https://github.com/paidia-dev/paidia/blob/main/docs/building.md) | \`paidia site\`, \`paidia headers\`, \`paidia pages\`, \`paidia verify\`; \`paidia serve\` to look at it |
| a language of your own (https://github.com/paidia-dev/paidia/blob/main/docs/guide.md) | \`paidia package\`, \`paidia check\` |
| a page that is opened as a file, or an app (https://github.com/paidia-dev/paidia/blob/main/docs/offline.md) | \`paidia pack\`, \`paidia verify\` |
| exercises or a course (https://github.com/paidia-dev/paidia/blob/main/docs/course.md) | \`paidia exercises\` |
| a server that runs engines (https://github.com/paidia-dev/paidia/blob/main/docs/remote.md) | \`paidia engines\`; \`paidia-remote\` of \`@paidia/remote\` runs what it writes |`;

/**
 * The framework's version: the npm package's (`dist/build/cli.js`, its `package.json` two
 * directories up), or in the repository the framework train's, `paidia.version` of the root's
 * `package.json` (D82), which is the version the npm package is built with.
 */
async function frameworkVersion(): Promise<string> {
  const { readFile } = await import("node:fs/promises");
  const manifest = JSON.parse(
    await readFile(new URL("../../package.json", import.meta.url), "utf8"),
  ) as { version?: string; paidia?: { version?: string } };
  const version = manifest.paidia?.version ?? manifest.version;
  if (version === undefined) throw new Error("the package.json of paidia names no version");
  return version;
}

const PAIDIA: Program = { name: "paidia", version: frameworkVersion };

/** `docs/cli.md`. */
export const cliReference = (): string => referenceOf(COMMANDS, INTRO, PAIDIA);

/** Runs one command; the exit status. A terminal obeys nothing of what it prints: a page or a file's name may be a stranger's (D243). */
export function run(argv: readonly string[], { out, err }: Io): Promise<number> {
  const io: Io = { out: (text) => out(printable(text)), err: (text) => err(printable(text)) };
  return dispatch(COMMANDS, argv, io, PAIDIA);
}

if (import.meta.main) {
  process.exitCode = await run(process.argv.slice(2), {
    out: (text) => console.log(text),
    err: (text) => console.error(text),
  });
}
