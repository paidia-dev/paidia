#!/usr/bin/env node
/**
 * The `paidia` command (docs/plan.md D67): what a language package's or a
 * site's author runs, in place of paths to scripts. Nix wraps the same
 * functions (`lib.checkLanguage`, `lib.checkExercises`).
 *
 *   paidia check <package-dir> [options.json] [--update <examples-dir>]
 *       The conformance kit on a built package. `options.json` holds the
 *       kit's options (docs/guide.md). With `--update`, the expected files
 *       the manifest names are written into `<examples-dir>`, not compared.
 *       `--modules [--json] [--element <dir>]` also prints the modules of the elements a
 *       playground of the package loads and their sizes (D124).
 *   paidia exercises <package-dir> <dir> [--output <id>] [--mode tests|gaps]
 *       The cells and exercises under `<dir>`, on the package, in the page's own workers
 *       (`paidia check` takes `--remote` and `--engines`; this command does not).
 *   paidia engines <package-dir> <engines-dir> [--node <path>] [--cli <path>] [--closure <file>] [--native <file>]
 *       Writes `<engines-dir>/<id>.<build>/`: the package and its `remote.json`,
 *       what a remote serves. A hosted worker runs `worker world` through
 *       `--node` and `--cli` (default: this process's); `--cli` may be
 *       packages/conformance/world-cli.ts, which holds the world alone. A jail
 *       binds `--closure`, a file of store paths one to a line (what
 *       `closureInfo` writes), read-only. `--native` is a JSON file of the entries
 *       of the workers that declare `remote` (their command, closure and
 *       limits, by worker id), whose hashes the manifest lists (D99).
 *   paidia worker world <package-dir> <worker>
 *       The worker's browser variant under Node, JSON-RPC with LSP framing on
 *       stdin and stdout: what a remote starts for a hosted worker.
 *   paidia worker exec <package-dir> <worker> --file <name> --step <name>=<json argv>…
 *                      [--diagnostics <step>…] [--max-output <bytes>]
 *       A worker that runs the document natively, on a remote (D99): each step is a
 *       command run in the jail's working directory with the document saved as
 *       `<name>`; its output becomes items (native-exec.ts).
 *   paidia worker lsp <package-dir> <worker> [--root <dir>] -- <server command…>
 *       A native language server behind the wire (D99): the host's documents become
 *       files in the working directory and their URIs are rewritten (native-lsp.ts).
 *   paidia precompute <site-dir> <playgrounds-dir>
 *       Fills each `<paidia-playground precompute>` of a built site.
 *   paidia headers <dir> --base <base> --for cloudflare|netlify|nginx|caddy|json
 *                       [--frame-ancestors <sources>] [--x-frame-options keep|detach]
 *       The header file for a playgrounds directory served under `<base>`
 *       (D68), from its `headers.json`, on the standard output.
 *   paidia headers --cdn <url>… [--connect <source>…] [--served-frames] [--styles] [--network <origin>…]
 *       What a page that loads the elements and languages from a CDN adds to its
 *       policy (D88): `script-src` and `connect-src` for the CDN's prefixes,
 *       `frame-src 'self'` with `--served-frames` (frames copied to the site),
 *       `style-src` with `--styles` (a linked theme preset), and each `--network` origin (the
 *       page's `sandbox.network`, D105) in `connect-src` for an inline frame, which inherits
 *       the page's policy. Never `'unsafe-eval'`.
 *   paidia headers --importmap <url> [--from <dir>] [--cdn …]
 *       The import map of a page that loads the elements from a CDN (D151), `<url>` the core
 *       package's URL there: the `<script type="importmap">` line, in one spelling, then its
 *       hash in `script-src`, alone or with the rest of a CDN page's additions. Its key is the
 *       prefix of the package's `cdn/mapped/chunks.json` (or `--from`'s `mapped/`).
 *   paidia headers --trusted-types [--cdn …]
 *       The two directives of a page that enforces Trusted Types (D122):
 *       `require-trusted-types-for 'script'` and `trusted-types paidia paidia-loader`, alone or
 *       with the rest of a CDN page's additions. A page's own scripts that use a sink add their
 *       policies by hand; an inline frame cannot run under them (serve the frames).
 *   paidia frames <out-dir> [--from <dir>] [--network <origin>…]
 *       Copies the frame documents (`<policy>/<hash>.html`) of the framework's
 *       npm package (`cdn/frames/`, or `--from`) into `<out-dir>`, for a page that
 *       serves them itself: `configure({ frames: "<their URL>" })`, `frame-src 'self'`.
 *       With `--network` it also writes the frames made for that list (D105) in `network/`.
 *   paidia site <out> [--base <base>] [--precompress] [--messages <dir>]
 *                    [--frames <dir>] [--element <dir>] [--network <origin>…]
 *                    [--renderers package|<ids>] [--autorun off] [--markup text] [--modules [--json]] <package>…
 *       A playgrounds directory (D68) from built package directories and from npm
 *       language packages (a directory with `cdn/index.json`), with the framework's
 *       frame documents and elements (default: this npm package's `cdn/`). `--network` and
 *       `--renderers` are the page's `sandbox` settings (D105): the build makes frames for the
 *       list, records both in `index.json` and writes `element/sandbox.js`, which a page loads
 *       in place of `define.js` to configure the same values. `--modules` prints, for each
 *       package, the modules of the elements a playground loads and their sizes; `--json`
 *       as data (D124).
 *   paidia verify <site-dir> --base <base> [--host cloudflare|netlify|nginx|caddy|none]
 *                      [--frame-ancestors <sources>] [--x-frame-options keep|detach]
 *       Checks a built site that holds the directory at `<base>`, as its host
 *       serves it (packages/build/verify.ts).
 *   paidia serve [<dir>] [--base <base>] [--port <n>] [--html-handling none|cloudflare]
 *                     [--precompressed] [--engines <dir>… [--origin <origin>…]
 *                     [--listen <host:port>] --sandbox bubblewrap|unsafe-process [--seccomp <file>]
 *                     [--bwrap <path>] [--cgroup <dir>] [--trusted-proxy <cidr>…]
 *                     [--public-url <url>] [--limits-file <file>] [--secret-file <file>]
 *                     [--control <socket>] [--maintenance]]
 *       Serves a playgrounds directory with its headers (packages/serve).
 *       `--engines` also runs the engine server of packages/remote, over
 *       directories of engines (`paidia engines`), on the same port: the
 *       wire upgrades and `GET /info` are its, everything else is the
 *       directory's. With no `<dir>` it is the engine server alone.
 *       `--sandbox bubblewrap` is the jail (docs/remote.md): it needs `--seccomp`
 *       and a delegated cgroup, and listens wherever `--listen` says (default
 *       `127.0.0.1:<--port>`). `unsafe-process` contains nothing: loopback only,
 *       and the ticket secret is made at start and printed once as
 *       `secret <hex>`. `--secret-file` reads a secret (hex, at least 32 bytes) and makes
 *       tickets required.
 *       `--control` makes the control socket (mode 0600) that `paidia remote` talks
 *       to; `--maintenance` starts the remote refusing new sessions.
 *       packages/remote is AGPL-3.0-or-later and not in `@paidia/core`: from the npm
 *       packages, run `paidia-remote` of `@paidia/remote` and check with `--remote <url>`.
 *   paidia remote status|drain|resume [--socket <path>]
 *       Asks a running remote, over its control socket, whether it takes new
 *       sessions, or turns maintenance on (`drain`: new sessions are refused with
 *       4503, the ones that run finish) or off (`resume`). The socket is `--socket`,
 *       else `$PAIDIA_REMOTE_SOCKET`, else /run/paidia-remote/control.sock (D93).
 *   paidia theme [<preset>] [--set <token>=<value>…] [--values <file.json>] [--name <name>] [--out <file>]
 *       The CSS of a theme: a preset (default `native`; `--list` names them) with
 *       tokens set from `--set` or a JSON object of token names to values
 *       (`{"blue": "#0a7"}`; no `--pg-` prefix). It sets `--pgt-*` in the layer
 *       `paidia.themes`, for the whole page, or with `--name` behind
 *       `[data-pg-theme="<name>"]` and `.pg-theme-<name>`. A value that is not a
 *       colour, a length, a number or a font-family list is refused (docs/styling.md).
 *   paidia compose <package-dir> (--code <file> [--setup <file>] [--prelude <file>]
 *                                      | --exercise <dir> [--part template|solution]) [--json]
 *       The document a host sends the package: the hidden parts, the manifest's
 *       terminator, then the code, and the line where the code starts.
 */
import { cp, readdir, readFile, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { checkExercises, discover, type ExerciseMode } from "../conformance/exercises.ts";
import { checkPackage, type KitOptions, report } from "../conformance/kit.ts";
import { runWorld } from "../conformance/world-host.ts";
import { composeDocument } from "../data/prefix.ts";
import {
  formatIssues,
  type Manifest,
  manifestSchema,
  POLICIES,
  type Policy,
  type RemoteWorker,
  signRemoteToken,
  validate,
} from "../protocol/index.ts";
import {
  cdnAdditions,
  FORMATS,
  HOSTS,
  type Host,
  rulesFor,
  type RenderOptions,
  renderFor,
  trustedTypesAdditions,
  toJson,
  validateHeadersData,
} from "../headers/index.ts";
import { type ImportMap, importMap } from "./inline-scripts.ts";
import { network } from "../sandbox/network/validate.ts";
import { buildSwitches, FRAME_TOOLS, flagsOf, readFlags, usageOf } from "../sandbox/node.ts";
import { checkSwitches, type SwitchValues } from "../sandbox/rules.ts";
import { serveDirectory, toNodeHandler } from "../serve/index.ts";
import { customValues, PRESETS, scopedCss, themeCss } from "../themes/theme.ts";
import { writeEngine } from "./engines.ts";
import {
  DEFAULT_CONTROL_SOCKET,
  describeStatus,
  REMOTE_COMMANDS,
  type RemoteCommand,
  remoteControl,
} from "./remote-control.ts";
import { formatReport, type ModuleReport, moduleReport } from "./module-report.ts";
import { precomputeSite } from "./precompute.ts";
import { assembleSite } from "./site.ts";
import { verifySite } from "./verify.ts";

export interface Io {
  out: (text: string) => void;
  err: (text: string) => void;
}

const USAGE = `usage: paidia <command> …
  check <package-dir> [options.json] [--update <examples-dir>] [--remote <url> [--secret-file <file>] | --engines <dir>]
  engines <package-dir> <engines-dir> [--node <path>] [--cli <path>] [--closure <file>] [--native <file>]
  worker world <package-dir> <worker>
  worker exec <package-dir> <worker> --file <name> --step <name>=<json argv>… [--diagnostics <step>…] [--max-output <bytes>]
  worker lsp <package-dir> <worker> [--root <dir>] -- <server command…>
  exercises <package-dir> <dir> [--output <id>] [--mode tests|gaps]
  precompute <site-dir> <playgrounds-dir>
  headers <dir> --base <base> --for cloudflare|netlify|nginx|caddy|json [--frame-ancestors <sources>] [--x-frame-options keep|detach]
  headers --cdn <url>… [--connect <source>…] [--served-frames] [--styles] [--network <origin>…] [--trusted-types] [--importmap <url>]
  headers --importmap <url> [--from <dir>]
  headers --trusted-types
  frames <out-dir> [--from <dir>] ${usageOf(FRAME_TOOLS)}
  site <out> [--base <base>] [--precompress] [--messages <dir>] [--frames <dir>] [--element <dir>] ${usageOf()} <package>…
  verify <site-dir> --base <base> [--host cloudflare|netlify|nginx|caddy|none] [--frame-ancestors <sources>] [--x-frame-options keep|detach]
  serve [<dir>] [--base <base>] [--port <n>] [--html-handling none|cloudflare] [--precompressed]
        [--engines <dir>… [--origin <origin>…] [--listen <host:port>] --sandbox bubblewrap|unsafe-process
         [--seccomp <file>] [--bwrap <path>] [--cgroup <dir>] [--trusted-proxy <cidr>…] [--public-url <url>] [--limits-file <file>] [--secret-file <file>]
         [--control <socket>] [--maintenance]]
  remote status|drain|resume [--socket <path>]
  theme [<preset>] [--list] [--set <token>=<value>…] [--values <file.json>] [--name <name>] [--out <file>]
  compose <package-dir> (--code <file> [--setup <file>] [--prelude <file>] | --exercise <dir> [--part template|solution]) [--json]

--engines of serve runs the engine server of packages/remote beside <dir> (or alone, with no <dir>). It
is AGPL-3.0-or-later and not in @paidia/core: from the npm packages, --engines fails; run paidia-remote
of @paidia/remote instead, and check a package with --remote <url>.`;

/** What `check --engines` and `serve --engines` need of the remote package. */
interface EngineServer {
  url: string;
  ticket(): Promise<string>;
  close(): Promise<void>;
}

/** The part of `packages/remote` that the engine server of `serve` uses. */
interface Listening {
  remote: { drain(ms: number): Promise<void> };
  url: string;
  secret: Uint8Array | undefined;
  close(): Promise<void>;
}

interface RemoteModule {
  startEngineServer(options: { engines: string[] }): Promise<EngineServer>;
  listen(options: {
    engines: string[];
    origins: string[];
    sandbox: unknown;
    host: string;
    port: number;
    token?: { secret: Uint8Array; required: boolean };
    trustedProxies?: string[];
    publicUrl?: string;
    limits?: unknown;
    control?: string;
    maintenance?: boolean;
    fallback?: (request: IncomingMessage, response: ServerResponse) => void;
    log(event: unknown): void;
  }): Promise<Listening>;
  sandboxFromFlags(flags: {
    sandbox: string | undefined;
    seccomp: string | undefined;
    bwrap: string | undefined;
    cgroup: string | undefined;
  }): unknown;
  readLimits(file: string): Promise<unknown>;
  readSecretFile(file: string): Promise<Uint8Array>;
  isLoopbackHost(host: string): boolean;
}

/**
 * `packages/remote`, which is AGPL-3.0-or-later while the rest is MIT OR Apache-2.0, and so is
 * not in `@paidia/core` (it is `@paidia/remote`). The specifier is computed so that the npm build, which
 * leaves it out, does not pull it in.
 */
async function loadRemote(flag: string): Promise<RemoteModule> {
  const extension = import.meta.url.endsWith(".js") ? ".js" : ".ts";
  const specifier = new URL(`../remote/index${extension}`, import.meta.url).href;
  try {
    return (await import(specifier)) as RemoteModule;
  } catch {
    throw new Error(
      `${flag} needs packages/remote, which @paidia/core does not include (it is AGPL-3.0-or-later): run it from the repository, or run paidia-remote of @paidia/remote${flag === "--engines" ? " and use --remote" : ""}`,
    );
  }
}

/** Starts a remote on loopback over `engines`, for the kit. */
async function startRemote(engines: string): Promise<EngineServer> {
  const module = await loadRemote("--engines");
  return module.startEngineServer({ engines: [engines] });
}

async function manifestOf(dir: string): Promise<Manifest> {
  const result = validate(
    manifestSchema,
    JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")),
  );
  if (!result.ok) throw new Error(`${dir}/manifest.json:\n${formatIssues(result.issues)}`);
  return result.value;
}

/** The reports as text, or as one JSON array. */
const printModules = (reports: ModuleReport[], json: boolean): string =>
  json ? JSON.stringify(reports, null, 2) : reports.map(formatReport).join("\n\n");

const RENDER_FLAGS = {
  "frame-ancestors": { type: "string" },
  "x-frame-options": { type: "string" },
} as const;

/** A page's directives, one per line as `name sources;`. */
const directives = (additions: Record<string, string[]>): string =>
  Object.entries(additions)
    .map(([name, sources]) => `${name} ${sources.join(" ")};`)
    .join("\n");

/** `--frame-ancestors` and `--x-frame-options` as render options, or the problem as a string. */
function renderOptions(values: {
  "frame-ancestors"?: string | undefined;
  "x-frame-options"?: string | undefined;
}): Omit<RenderOptions, "base"> | string {
  const frameOptions = values["x-frame-options"];
  if (frameOptions !== undefined && frameOptions !== "keep" && frameOptions !== "detach")
    return `unknown --x-frame-options ${frameOptions}`;
  return {
    ...(values["frame-ancestors"] === undefined
      ? {}
      : { frameAncestors: values["frame-ancestors"] }),
    ...(frameOptions === undefined ? {} : { xFrameOptions: frameOptions }),
  };
}

/** The `cdn/` directory of the npm package this file is part of, as `dist/build/cli.js`. */
const frameworkCdn = () => fileURLToPath(new URL("../../cdn/", import.meta.url));

const read = (path: string | undefined) =>
  path === undefined ? Promise.resolve(undefined) : readFile(path, "utf8");

/** Runs one command; the exit status. */
export async function run(argv: readonly string[], io: Io): Promise<number> {
  const [command, ...rest] = argv;
  const usage = (message?: string) => {
    io.err(`${message ? `${message}\n` : ""}${USAGE}`);
    return 2;
  };
  try {
    switch (command) {
      case "check": {
        const { positionals, values } = parseArgs({
          args: rest,
          allowPositionals: true,
          options: {
            update: { type: "string" },
            remote: { type: "string" },
            "secret-file": { type: "string" },
            engines: { type: "string" },
            modules: { type: "boolean" },
            json: { type: "boolean" },
            element: { type: "string" },
          },
        });
        const [dir, optionsFile] = positionals;
        if (!dir) return usage("check needs a package directory");
        if (values.remote !== undefined && values.engines !== undefined)
          return usage("--remote and --engines exclude each other");
        const options = optionsFile
          ? (JSON.parse(await readFile(optionsFile, "utf8")) as KitOptions)
          : {};
        let server: EngineServer | undefined;
        try {
          let remote: KitOptions["remote"];
          if (values.remote !== undefined) {
            const url = values.remote;
            const secret = values["secret-file"]
              ? Buffer.from((await read(values["secret-file"])) as string, "hex")
              : undefined;
            remote = {
              url,
              ...(secret
                ? {
                    token: () =>
                      signRemoteToken(new Uint8Array(secret), { ttlSeconds: 60, audience: url }),
                  }
                : {}),
            };
          } else if (values.engines !== undefined) {
            server = await startRemote(values.engines);
            remote = {
              url: server.url,
              token: () => (server as EngineServer).ticket(),
              engines: values.engines,
            };
          }
          const findings = await checkPackage(dir, {
            ...options,
            ...(values.update === undefined ? {} : { update: values.update }),
            ...(remote ? { remote } : {}),
          });
          io.out(report(findings));
          if (values.modules)
            io.out(
              printModules(
                [
                  moduleReport(
                    values.element ?? join(frameworkCdn(), "element"),
                    await manifestOf(dir),
                  ),
                ],
                values.json === true,
              ),
            );
          return findings.every((f) => f.ok) ? 0 : 1;
        } finally {
          await server?.close();
        }
      }
      case "engines": {
        const { positionals, values } = parseArgs({
          args: rest,
          allowPositionals: true,
          options: {
            node: { type: "string" },
            cli: { type: "string" },
            closure: { type: "string" },
            native: { type: "string" },
          },
        });
        const [dir, engines] = positionals;
        if (!dir || !engines)
          return usage("engines needs a package directory and an engines directory");
        const made = await writeEngine(dir, engines, {
          hosted: [values.node ?? process.execPath, values.cli ?? fileURLToPath(import.meta.url)],
          ...(values.native
            ? {
                native: JSON.parse(await readFile(values.native, "utf8")) as Record<
                  string,
                  RemoteWorker
                >,
              }
            : {}),
          ...(values.closure
            ? {
                closure: (await readFile(values.closure, "utf8"))
                  .split("\n")
                  .filter((l) => l !== ""),
              }
            : {}),
        });
        io.out(`${made.dir}`);
        return 0;
      }
      case "worker": {
        const [kind, dir, worker] = rest;
        // The native workers run on a remote (D99): loaded when asked for, like the world's imports above.
        if (kind === "exec") return (await import("./native-exec.ts")).runExec(rest.slice(1));
        if (kind === "lsp") return (await import("./native-lsp.ts")).runLsp(rest.slice(1));
        if (kind !== "world") return usage(`unknown worker command ${kind ?? ""}`.trim());
        if (!dir || !worker) return usage("worker world needs a package directory and a worker");
        return runWorld(dir, worker, {
          stdin: process.stdin,
          stdout: process.stdout,
          stderr: process.stderr,
        });
      }
      case "exercises": {
        const { positionals, values } = parseArgs({
          args: rest,
          allowPositionals: true,
          options: { output: { type: "string" }, mode: { type: "string" } },
        });
        const [dir, src] = positionals;
        const mode = values.mode ?? "tests";
        if (!dir || !src) return usage("exercises needs a package directory and a directory");
        if (mode !== "tests" && mode !== "gaps") return usage(`unknown mode ${mode}`);
        const findings = await checkExercises(dir, src, {
          mode: mode satisfies ExerciseMode,
          ...(values.output ? { checkOutput: values.output } : {}),
        });
        io.out(report(findings));
        const failed = findings.filter((f) => !f.ok).length;
        io.out(
          failed === 0
            ? `\n${findings.length} checks passed (${relative(process.cwd(), src) || src})`
            : `\n${failed} of ${findings.length} checks failed`,
        );
        return failed === 0 ? 0 : 1;
      }
      case "precompute": {
        const [site, playgrounds] = rest;
        if (!site || !playgrounds)
          return usage("precompute needs a site and a playgrounds directory");
        const { pages, playgrounds: n } = await precomputeSite(site, { playgrounds });
        io.out(`precomputed ${n} playgrounds on ${pages} pages`);
        return 0;
      }
      case "headers": {
        const { positionals, values } = parseArgs({
          args: rest,
          allowPositionals: true,
          options: {
            base: { type: "string" },
            for: { type: "string" },
            cdn: { type: "string", multiple: true },
            connect: { type: "string", multiple: true },
            "served-frames": { type: "boolean" },
            styles: { type: "boolean" },
            network: { type: "string", multiple: true },
            "trusted-types": { type: "boolean" },
            importmap: { type: "string" },
            from: { type: "string" },
            ...RENDER_FLAGS,
          },
        });
        let map: ImportMap | undefined;
        if (values.importmap !== undefined) {
          const table = join(values.from ?? frameworkCdn(), "mapped", "chunks.json");
          const prefix = await readFile(table, "utf8").then(
            (text) => (JSON.parse(text) as { prefix?: unknown }).prefix,
            () => undefined,
          );
          if (typeof prefix !== "string")
            return usage(`--importmap reads the prefix of ${table}: there is none`);
          try {
            map = importMap(values.importmap, prefix);
          } catch (error) {
            return usage(error instanceof Error ? error.message : String(error));
          }
        }
        if (map !== undefined && positionals.length > 0)
          return usage("--importmap is the page's: use it alone or with --cdn");
        const trusted = values["trusted-types"] ? trustedTypesAdditions() : {};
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
            if (values.network !== undefined)
              origins = network.validate(values.network, "--network");
          } catch (error) {
            return usage(error instanceof Error ? error.message : String(error));
          }
          const additions = cdnAdditions({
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
          return usage("headers needs a directory, --base and --for");
        if (values["trusted-types"])
          return usage("--trusted-types is the page's policy: use it alone or with --cdn");
        const host = values.for as Host | "json";
        if (host === "none") return usage("none sends no headers: there is nothing to render");
        if (!(FORMATS as readonly string[]).includes(host))
          return usage(`unknown host ${values.for}`);
        const render = renderOptions(values);
        if (typeof render === "string") return usage(render);
        const data = validateHeadersData(
          JSON.parse(await readFile(join(dir, "headers.json"), "utf8")),
        );
        const rules = rulesFor(data, { base: values.base, ...render });
        io.out((host === "json" ? toJson(rules) : renderFor(host, rules)).trimEnd());
        return 0;
      }
      case "frames": {
        const { positionals, values } = parseArgs({
          args: rest,
          allowPositionals: true,
          options: { from: { type: "string" }, ...flagsOf(FRAME_TOOLS) },
        });
        const [target] = positionals;
        if (!target) return usage("frames needs an output directory");
        const from = join(values.from ?? frameworkCdn(), "frames");
        const found = await readdir(from).catch(() => undefined);
        if (found === undefined)
          return usage(
            `no frame documents in ${from}: run this from the npm package, or pass --from <cdn dir>`,
          );
        await cp(from, target, { recursive: true });
        const flags = readFlags(values, FRAME_TOOLS);
        if (Object.keys(flags).length > 0) {
          let switches: SwitchValues;
          try {
            switches = checkSwitches(flags, undefined, "--");
          } catch (error) {
            return usage(error instanceof Error ? error.message : String(error));
          }
          const frames = {} as Record<Policy, { path: string }>;
          for (const kind of POLICIES) {
            const [name] = (await readdir(join(target, kind))).filter((f) => f.endsWith(".html"));
            if (name === undefined) return usage(`${from}/${kind}/ holds no frame document`);
            frames[kind] = { path: `${kind}/${name}` };
          }
          await buildSwitches(switches, { out: target, frames, prefix: "" });
        }
        io.out(
          `copied the frame documents to ${target}: serve that directory (as text/html) and call configure({ frames: "<its URL>" }); the page's policy needs frame-src 'self'`,
        );
        return 0;
      }
      case "site": {
        const { positionals, values } = parseArgs({
          args: rest,
          allowPositionals: true,
          options: {
            base: { type: "string" },
            precompress: { type: "boolean" },
            messages: { type: "string" },
            frames: { type: "string" },
            element: { type: "string" },
            ...flagsOf(),
            modules: { type: "boolean" },
            json: { type: "boolean" },
          },
        });
        let sandbox: Record<string, unknown>;
        try {
          sandbox = readFlags(values);
        } catch (error) {
          return usage(error instanceof Error ? error.message : String(error));
        }
        const [out, ...packages] = positionals;
        if (!out || packages.length === 0)
          return usage("site needs an output directory and a package");
        const cdn = frameworkCdn();
        const frames = values.frames ?? cdn;
        const element = values.element ?? join(cdn, "element");
        const root = JSON.parse(
          await readFile(join(cdn, "..", "package.json"), "utf8").catch(() => "{}"),
        ) as { version?: string };
        await assembleSite({
          out,
          frames,
          element,
          packages,
          ...(values.base === undefined ? {} : { base: values.base }),
          ...(values.precompress ? { precompress: true } : {}),
          ...(values.messages === undefined ? {} : { messages: values.messages }),
          ...sandbox,
          ...(root.version === undefined ? {} : { version: root.version }),
        });
        io.out(`wrote ${out}`);
        if (values.modules) {
          const reports: ModuleReport[] = [];
          for (const dir of packages)
            reports.push(moduleReport(element, await manifestOf(dir).catch(() => undefined)));
          io.out(printModules(reports, values.json === true));
        }
        return 0;
      }
      case "verify": {
        const { positionals, values } = parseArgs({
          args: rest,
          allowPositionals: true,
          options: { base: { type: "string" }, host: { type: "string" }, ...RENDER_FLAGS },
        });
        const [site] = positionals;
        if (!site || !values.base) return usage("verify needs a site directory and --base");
        const host = (values.host ?? "cloudflare") as Host;
        if (!HOSTS.includes(host)) return usage(`unknown host ${host}`);
        const render = renderOptions(values);
        if (typeof render === "string") return usage(render);
        const findings = await verifySite(site, { base: values.base, host, ...render });
        io.out(report(findings));
        const failed = findings.filter((f) => !f.ok).length;
        io.out(failed === 0 ? `\n${findings.length} checks passed` : `\n${failed} checks failed`);
        return failed === 0 ? 0 : 1;
      }
      case "serve": {
        const { positionals, values } = parseArgs({
          args: rest,
          allowPositionals: true,
          options: {
            base: { type: "string" },
            port: { type: "string" },
            "html-handling": { type: "string" },
            precompressed: { type: "boolean" },
            engines: { type: "string", multiple: true },
            origin: { type: "string", multiple: true },
            listen: { type: "string" },
            sandbox: { type: "string" },
            seccomp: { type: "string" },
            bwrap: { type: "string" },
            cgroup: { type: "string" },
            "trusted-proxy": { type: "string", multiple: true },
            "limits-file": { type: "string" },
            "public-url": { type: "string" },
            "secret-file": { type: "string" },
            control: { type: "string" },
            maintenance: { type: "boolean" },
          },
        });
        const [dir] = positionals;
        const engines = values.engines ?? [];
        if (!dir && engines.length === 0) return usage("serve needs a directory or --engines");
        const handling = values["html-handling"] ?? "none";
        if (handling !== "none" && handling !== "cloudflare")
          return usage(`unknown --html-handling ${handling}`);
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
          for (const flag of [
            "origin",
            "listen",
            "sandbox",
            "seccomp",
            "bwrap",
            "cgroup",
            "trusted-proxy",
            "limits-file",
            "public-url",
            "secret-file",
            "control",
            "maintenance",
          ] as const)
            if (values[flag] !== undefined) return usage(`--${flag} needs --engines`);
          const server = createServer((request, response) => handler?.(request, response));
          const port = Number(values.port ?? 8080);
          await new Promise<void>((done) => server.listen(port, done));
          io.out(`serving ${dir} on http://localhost:${port}${values.base ?? "/"}`);
          return 0;
        }
        // The engine server (D71): `--listen` is the address of the whole server.
        if (values.sandbox !== "unsafe-process" && values.sandbox !== "bubblewrap")
          return usage(
            "--engines needs --sandbox bubblewrap (the jail, with --seccomp) or unsafe-process (a plain process, loopback only)",
          );
        if (values.listen !== undefined && values.port !== undefined)
          return usage("--listen and --port exclude each other");
        const at = (values.listen ?? `127.0.0.1:${values.port ?? 8080}`).match(/^(.*):(\d+)$/);
        if (!at) return usage("--listen takes <host>:<port>");
        const host = (at[1] as string).replace(/^\[(.*)\]$/, "$1");
        const remote = await loadRemote("--engines");
        if (values.sandbox === "unsafe-process" && !remote.isLoopbackHost(host))
          return usage(
            `--sandbox unsafe-process listens on loopback only, not on ${host}: it contains nothing`,
          );
        const secret = values["secret-file"]
          ? await remote.readSecretFile(values["secret-file"])
          : undefined;
        const listening = await remote.listen({
          engines,
          origins: values.origin ?? [],
          sandbox: remote.sandboxFromFlags({
            sandbox: values.sandbox,
            seccomp: values.seccomp,
            bwrap: values.bwrap,
            cgroup: values.cgroup,
          }),
          host,
          port: Number(at[2]),
          ...(secret ? { token: { secret, required: true } } : {}),
          ...(values["public-url"] ? { publicUrl: values["public-url"] } : {}),
          ...(values["trusted-proxy"] ? { trustedProxies: values["trusted-proxy"] } : {}),
          ...(values["limits-file"]
            ? { limits: await remote.readLimits(values["limits-file"]) }
            : {}),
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
      }
      case "remote": {
        const { positionals, values } = parseArgs({
          args: rest,
          allowPositionals: true,
          options: { socket: { type: "string" } },
        });
        const [what, ...more] = positionals;
        if (!REMOTE_COMMANDS.includes(what as RemoteCommand) || more.length > 0)
          return usage("remote takes status, drain or resume");
        const socket =
          values.socket ?? process.env["PAIDIA_REMOTE_SOCKET"] ?? DEFAULT_CONTROL_SOCKET;
        io.out(describeStatus(await remoteControl(socket, what as RemoteCommand)));
        return 0;
      }
      case "compose": {
        const { positionals, values } = parseArgs({
          args: rest,
          allowPositionals: true,
          options: {
            code: { type: "string" },
            setup: { type: "string" },
            prelude: { type: "string" },
            exercise: { type: "string" },
            part: { type: "string" },
            json: { type: "boolean" },
          },
        });
        const [dir] = positionals;
        if (!dir) return usage("compose needs a package directory");
        const manifest = await manifestOf(dir);
        let parts: { setup?: string | undefined; prelude?: string | undefined; code: string };
        if (values.exercise !== undefined) {
          const found = (await discover(values.exercise, manifest.extensions)).exercises;
          const exercise = found.find((e) => e.path === ".") ?? found[0];
          if (!exercise) return usage(`no exercise under ${values.exercise}`);
          const role = values.part ?? "template";
          if (role !== "template" && role !== "solution") return usage(`unknown part ${role}`);
          const file = (name: string | undefined) =>
            name === undefined ? undefined : join(values.exercise as string, exercise.path, name);
          const code = await read(file(exercise.files[role]));
          if (code === undefined) return usage(`the exercise has no ${role}`);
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
        } else return usage("compose needs --code or --exercise");
        const document = composeDocument(parts, manifest);
        io.out(
          values.json
            ? JSON.stringify(document)
            : `${document.text}\n-- the code starts at line ${document.firstLine} (from 0), offset ${document.codeStart}`,
        );
        return 0;
      }
      case "theme": {
        const { positionals, values } = parseArgs({
          args: rest,
          allowPositionals: true,
          options: {
            list: { type: "boolean" },
            set: { type: "string", multiple: true },
            values: { type: "string" },
            name: { type: "string" },
            out: { type: "string" },
          },
        });
        if (values.list) {
          io.out(PRESETS.map((p) => `${p.name}\t${p.doc}`).join("\n"));
          return 0;
        }
        const [preset = "native", ...more] = positionals;
        if (more.length > 0) return usage("theme takes one preset");
        const set: Record<string, string> = {};
        if (values.values) {
          const given: unknown = JSON.parse(await readFile(values.values, "utf8"));
          if (typeof given !== "object" || given === null || Array.isArray(given))
            return usage("--values is a JSON object of token names to values");
          for (const [k, v] of Object.entries(given)) {
            if (typeof v !== "string") return usage(`--values: ${k} is not a string`);
            set[k.replace(/^--pg-/, "")] = v;
          }
        }
        for (const entry of values.set ?? []) {
          const at = entry.indexOf("=");
          if (at < 1) return usage(`--set takes <token>=<value>, not ${entry}`);
          set[entry.slice(0, at).replace(/^--pg-/, "")] = entry.slice(at + 1);
        }
        if (values.name !== undefined && !/^[a-z][a-z0-9-]*$/.test(values.name))
          return usage("--name is lower-case letters, digits and hyphens");
        const theme = customValues(preset, set);
        const css = values.name ? scopedCss(values.name, theme) : themeCss(undefined, theme);
        if (values.out) await writeFile(values.out, css);
        else io.out(css.trimEnd());
        return 0;
      }
      case undefined:
      case "help":
      case "--help":
        io.out(USAGE);
        return command === undefined ? 2 : 0;
      default:
        return usage(`unknown command ${command}`);
    }
  } catch (error) {
    io.err(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (import.meta.main) {
  process.exitCode = await run(process.argv.slice(2), {
    out: (text) => console.log(text),
    err: (text) => console.error(text),
  });
}
