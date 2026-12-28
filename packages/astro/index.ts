/**
 * The Astro integration (docs/plan.md §5, D68):
 *
 *   import paidia from "@paidia/astro";
 *   export default defineConfig({
 *     integrations: [paidia({ dir: process.env.PLAYGROUNDS, base: "/paidia/" })],
 *   });
 *
 * - Markdown: ```<language> playground fences become `<paidia-playground>`.
 *   The plugin joins the Markdown processor's own list: the unified
 *   processor's `remarkPlugins`, Sätteri's `mdastPlugins` (./satteri.ts); only
 *   where the processor has neither does it fall back to `markdown.remarkPlugins`.
 *   The plugin's options reach it and `<Playground>` whole, so `allow`, `defaults`, `tabGroups` and the
 *   others mean here what they mean there (D228).
 * - Build: copies the playgrounds directory (`packages.playgrounds`) into
 *   the output at `base`, writable, renders its `headers.json` for the site's
 *   own base (`url`) and appends the rules to the output's `_headers` (created
 *   if absent), or for nginx, Caddy and Apache writes their file in the copy
 *   (`host`); for `host: "none"` it writes none, and for Vercel and Firebase Hosting neither, whose rules
 *   are part of a file of the site's own that `paidia headers --into` joins them into (`hostFile`, D254). It then verifies the result as the host will serve it
 *   (packages/build/verify.ts): a failure fails the build (`verify: "warn"`
 *   only says it; `page` names the pages on which only a script makes a playground). It adds no inline script or style, so a site's CSP-hash
 *   step is unaffected, whichever runs first.
 * - CSP: with `security.csp` on, the site's policy gets the sources a page with playgrounds needs
 *   (./csp.ts), and the log says which; and the hash of each script of `inlineScripts` (the inline
 *   scripts the site's pages carry that Astro does not hash, such as the hydration script
 *   `@astrojs/solid-js` injects) joins `scriptDirective.hashes`. Nothing else of it changes. For
 *   `host: "none"` the policy's element moves, as it is, to the start of the head of each page with a
 *   playground: a meta policy governs only what follows it, and Astro writes it last (D214).
 * - The playgrounds of the built pages (D195) are finished as `paidia pages` does it
 *   (packages/build/pages.ts), on the packages' workers under Node.js, each started once:
 *   - `notes: true`, or `"notes"` in `allow` (D96): a fence's flag `notes` is read, and each
 *     `<paidia-playground notes>` gets its answers; a note with no answer or an error the notes do not
 *     expect fails the build. Off by default: notes hide code a run evaluates.
 *   - `precompute` (D41): each `<paidia-playground precompute>` (a fence with `precompute` in its
 *     meta, with `precompute: "all"` every fence that does not say `precompute=false` or `untested`,
 *     or an element written so) gets its outputs; `precompute: false` skips the step;
 *   - every playground is run, as a reader's Run would, and one that fails, or does not show what
 *     its fence says, fails the build; `runs: false` skips the step;
 *   - a fence with the word `states` gets the states of its proof, as the step `states` of
 *     `paidia pages` writes them (D199);
 *   - `execute: false` does none of it: no code of a page runs in the build (D243).
 * - Sandbox (D105): `sandbox: { network, renderers, autorun, markup, threads, canvas }` says what the site
 *   expects of the directory, which was built for the same values (`mkPlaygrounds { sandbox }`,
 *   or the flags of `paidia site`); a difference fails the setup, and so does any other key.
 *   The directory's own `element/sandbox.js` configures the page, and the fences and
 *   `<Playground>` load it in place of `define.js`, so the headers, the frames and the page's
 *   `configure` come from one set of values. A page that loads the element by its own script
 *   tag loads `sandbox.js` too.
 * - Dev server and preview (`astro dev`, `astro preview`): serve the directory at `base` with the
 *   headers `host` will send (packages/serve). In development Astro takes the site's base off an address
 *   before a handler of `astro:server:setup` sees it, so that one reads the address as it was asked. A
 *   preview runs no hook and leaves out the site's Vite plugins, but keeps its Vite options: the directory
 *   is an entry of `preview.proxy` that answers by itself (Vite 6.1 and later).
 * - Astro keeps what it rendered of a content collection, and renders all of it again once its
 *   configuration, written as JSON, is another. So the plugin stands there with its options and the hash
 *   of the directory's index: a site that sets `mistakes: "error"`, or whose playgrounds have
 *   one more language, gets no page from before.
 * - Astro's own `base` (a site served at /sub/) prefixes the URLs only: the
 *   pages load /sub/paidia/…, the copy goes to <output>/paidia/. The
 *   directory has no base of its own, so its rules name the full URL.
 * - A site whose policy is not Astro's adds the sources itself: `frame-src 'self'` and the rest of
 *   `pageAdditions()`, with `mergeCsp()` of packages/headers.
 *
 * Typed structurally, so this repository needs no `astro` package; the
 * hooks' parameters are loose enough that Astro's own contexts fit them
 * (`astro check` over tests/consumer, in `checks.consumer`).
 */
import { createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildPages,
  checkSandboxRecord,
  copyInto,
  formatFindings,
  inlineScriptHashes,
  joinUrlPath,
  type PagesStep,
  policiesFirst,
  type SandboxBuild,
  verifySite,
} from "@paidia/core/build";
import { type MarkdownOptions, onlyOptions } from "@paidia/core/fences";
import { type Host, type RenderOptions, validateHeadersData } from "@paidia/core/headers";
import { remarkPlaygrounds } from "@paidia/core/remark";
import { serveDirectory, toNodeHandler } from "@paidia/core/serve";
import { type AstroCsp, withPageSources } from "./csp.ts";
import { satteriPlaygrounds } from "./satteri.ts";

/**
 * The integration's options: those of the Markdown plugins (`dir`, `allow`, `defaults`, `precompute`,
 * `script`, `tabGroups`, `mistakes`, `otherWords`; docs/fences.md), and its own.
 */
export interface Options extends Omit<MarkdownOptions, "base"> {
  /**
   * The sandbox the site expects (D105): `network`, `renderers`, `autorun`, `markup`, `threads`
   * and `canvas`, the values the directory was built for. A directory built for others fails the setup, and so does
   * any other key. Default: none.
   */
  sandbox?: SandboxBuild;
  /** Where the site serves the playgrounds directory, which the elements in its bundle are told (default `/paidia/`, below Astro's own `base`). */
  base?: string;
  /**
   * Render the header rules for the site (default true): `_headers`, or the file of nginx, Caddy or Apache. Never for
   * `host: "none"`, and for `vercel` and `firebase` the site's own file holds them (`hostFile`).
   */
  headers?: boolean;
  /**
   * The host that serves the site (default `cloudflare`; `netlify` shares its
   * `_headers`). `none` is a host that sends no headers (GitHub Pages): no
   * header file is written, and the build verifies the `<meta>` policies instead. For `vercel` and
   * `firebase` the build writes none either, and verifies that `hostFile` holds the rules.
   */
  host?: Host;
  /**
   * With `host: "vercel"` or `"firebase"`: the site's file that holds its header rules, with those that `paidia
   * headers --into` joined into it (default `vercel.json` or `firebase.json` in the working directory).
   */
  hostFile?: string;
  /** Who may frame the frame documents (default `'self'`). */
  frameAncestors?: string;
  /** `detach` removes `X-Frame-Options` from the frames (default `keep`). */
  xFrameOptions?: "keep" | "detach";
  /** Verify the built site as `host` serves it (default true); `"warn"` reports without failing. */
  verify?: boolean | "warn";
  /**
   * Pages to verify as if they had a playground, each its file's path in the output (`play/index.html`):
   * those on which only a script makes one, as an island with `client:only` does, which their HTML does
   * not say. One that is not there fails the build.
   */
  page?: readonly string[];
  /** Short for `"notes"` in `allow` (default false; docs/fences.md "Notes", D96). */
  notes?: boolean;
  /**
   * Run every playground of the built pages, and fail the build where one ends with an error or
   * does not show what its fence says (default true; docs/fences.md "Words for the build", D195).
   */
  runs?: boolean;
  /**
   * `false` runs no code of a page when the site builds (default true; docs/building.md, D243): no
   * playground is run, none gets outputs, answers to its notes or the states of its proof, whatever its fence says.
   * Beside it, `runs: true` and a `precompute` other than `false` are a `TypeError`.
   */
  execute?: boolean;
  /**
   * The inline scripts of the site's pages that Astro's CSP does not hash, such as the hydration
   * script of `@astrojs/solid-js`: each the script's text (what is between its tags), or its
   * hash, `sha256-` and 44 characters of base64. With `security.csp` on, each script's
   * `sha256-` hash joins `scriptDirective.hashes`. Only the
   * site's configuration names them, never a page's content. Anything else is a `TypeError`.
   */
  inlineScripts?: readonly string[];
}

const OPTIONS: Readonly<Record<keyof Options, true>> = {
  dir: true,
  base: true,
  sandbox: true,
  headers: true,
  host: true,
  hostFile: true,
  frameAncestors: true,
  xFrameOptions: true,
  verify: true,
  page: true,
  script: true,
  allow: true,
  notes: true,
  defaults: true,
  tabGroups: true,
  mistakes: true,
  otherWords: true,
  words: true,
  precompute: true,
  runs: true,
  execute: true,
  inlineScripts: true,
};

interface SetupContext {
  config: {
    base?: string;
    security?: { csp?: unknown };
    markdown?: {
      processor?: {
        name?: string;
        options?: { mdastPlugins?: unknown; remarkPlugins?: unknown };
      };
    };
  };
  updateConfig(config: never): unknown;
  command?: "dev" | "build" | "preview" | "sync";
  logger?: Logger;
}
interface Logger {
  info(message: string): void;
  warn(message: string): void;
}
interface ServerContext {
  server: { middlewares: { use(...handler: never[]): unknown } };
}
interface BuildDoneContext {
  dir: URL;
  logger?: Logger;
}
type Handler = (request: IncomingMessage, response: ServerResponse, next: () => void) => void;

/**
 * The Vite plugin behind `virtual:paidia`, for `<Playground>` (./Playground.astro): what the fences are
 * given, and `firstOn(request)`, true the first time a page asks, for the element's one script tag.
 */
function configModule(value: MarkdownOptions) {
  const id = "virtual:paidia";
  return {
    name: "paidia-config",
    resolveId: (source: string) => (source === id ? `\0${id}` : undefined),
    load: (loaded: string) =>
      loaded === `\0${id}`
        ? `export default ${JSON.stringify(value)};
const asked = new WeakSet();
export const firstOn = (page) => !asked.has(page) && !!asked.add(page);`
        : undefined,
  };
}

/** What the directory's `headers.json` lists for the site's pages. */
const pageOf = (dir: string) =>
  validateHeadersData(JSON.parse(readFileSync(join(dir, "headers.json"), "utf8"))).page;

/** `handle`, given the address as the browser asked it, which a server's own handlers may have shortened. */
const asked =
  (handle: Handler): Handler =>
  (request: IncomingMessage & { originalUrl?: string }, response, next) => {
    const { url } = request;
    request.url = request.originalUrl ?? url;
    handle(request, response, () => {
      request.url = url;
      next();
    });
  };

/**
 * An entry of Vite's `proxy` that answers by `handle` and asks no server. Vite waits for `bypass` from
 * 6.1 on; an earlier one asks `target` as well.
 */
const answering = (handle: Handler) => ({
  target: "http://127.0.0.1",
  bypass: async (request: IncomingMessage, response?: ServerResponse) => {
    // A web socket: nothing of the directory.
    if (response === undefined) return false;
    await new Promise<void>((done) => {
      response.once("close", done);
      handle(request, response, done);
    });
    return request.url;
  },
});

/** The integration, as Astro calls it. What Astro gives each hook is Astro's to type. */
export interface Integration {
  name: string;
  hooks: {
    "astro:config:setup"(context: unknown): Promise<void>;
    "astro:server:setup"(context: unknown): void;
    "astro:build:done"(context: unknown): Promise<void>;
  };
}

export default function paidia(options: Options): Integration {
  onlyOptions("paidia", options, OPTIONS);
  // What is not the integration's own is the fences', handed on whole: an option they gain reaches them.
  const {
    sandbox: _sandbox,
    base: _base,
    headers: _headers,
    host: _host,
    hostFile,
    frameAncestors: _frameAncestors,
    xFrameOptions: _xFrameOptions,
    verify: _verify,
    page,
    notes: _notes,
    runs: _runs,
    execute: _execute,
    inlineScripts: _inlineScripts,
    ...forFences
  } = options;
  const execute = options.execute ?? true;
  if (typeof execute !== "boolean")
    throw new TypeError(`paidia({ execute }): true or false, not ${JSON.stringify(execute)}`);
  for (const name of ["runs", "precompute"] as const)
    if (!execute && options[name])
      throw new TypeError(
        `paidia({ ${name} }) runs the code of the pages, and execute: false runs none: leave one out`,
      );
  /** A fence's notes are read, and answered in the build. */
  const notes = options.notes === true || options.allow?.includes("notes") === true;
  const base = joinUrlPath(options.base ?? "/paidia/");
  const hashes =
    options.inlineScripts === undefined
      ? []
      : inlineScriptHashes(options.inlineScripts, "paidia({ inlineScripts })");
  const host = options.host ?? "cloudflare";
  let url = base;
  const render = (): RenderOptions => ({
    base: url,
    ...(options.frameAncestors === undefined ? {} : { frameAncestors: options.frameAncestors }),
    ...(options.xFrameOptions === undefined ? {} : { xFrameOptions: options.xFrameOptions }),
  });
  /** The directory as `host` will serve it. */
  const serve = () => {
    const sent = host === "none" ? { headers: false as const } : {};
    return toNodeHandler(serveDirectory(options.dir, { ...render(), ...sent }));
  };
  return {
    name: "paidia",
    hooks: {
      "astro:config:setup": async (context: SetupContext) => {
        const { config, updateConfig, command, logger } = context;
        url = joinUrlPath(config.base ?? "/", base);
        // The directory and the site must hold the same sandbox, or the page would refuse its frames.
        checkSandboxRecord(options.dir, options.sandbox);
        const plugin: MarkdownOptions = {
          ...forFences,
          base: url,
          ...(notes ? { allow: [...new Set([...(forFences.allow ?? []), "notes" as const])] } : {}),
          ...(options.defaults === undefined ? {} : { defaults: options.defaults }),
        };
        // The elements in an island's bundle ask the directory there (packages/kernel/config.ts).
        const define = { __PAIDIA_BASE__: JSON.stringify(url) };
        updateConfig({ vite: { plugins: [configModule(plugin)], define } } as never);
        const index = createHash("sha256").update(readFileSync(join(options.dir, "index.json")));
        const rendered = { ...plugin, index: index.digest("hex") };
        const processor = config.markdown?.processor;
        const mdast = processor?.options?.mdastPlugins;
        const remark = processor?.options?.remarkPlugins;
        // Each processor's options are its own, for integrations to extend.
        if (processor?.name === "satteri" && Array.isArray(mdast))
          (mdast as unknown[]).push(
            Object.assign(satteriPlaygrounds(plugin), { toJSON: () => rendered }),
          );
        else if (processor?.name === "unified" && Array.isArray(remark))
          (remark as unknown[]).push([remarkPlaygrounds, rendered]);
        else
          updateConfig({
            markdown: { remarkPlugins: [[remarkPlaygrounds, rendered]] },
          } as never);
        // Without headers the copy in the output is served as the host will: by the preview itself.
        if (command === "preview" && host !== "none")
          updateConfig({ vite: { preview: { proxy: { [url]: answering(serve()) } } } } as never);
        const csp = config.security?.csp;
        if (csp) {
          const own: AstroCsp = typeof csp === "object" ? csp : {};
          const { directives, resources, added } = withPageSources(own, pageOf(options.dir));
          const scriptDirective = { hashes, resources };
          // Astro joins the lists of an update to the site's own, and a browser reads only the first of
          // two equal directives: the site's list is changed in its place.
          own.directives = directives;
          updateConfig({
            security: {
              csp:
                typeof csp === "object"
                  ? { scriptDirective }
                  : { algorithm: "SHA-256", directives, scriptDirective },
            },
          } as never);
          if (added.length > 0)
            logger?.info(`added to security.csp, for the playgrounds: ${added.join("; ")}`);
        }
      },
      "astro:server:setup": ({ server }: ServerContext) => {
        (server.middlewares.use as (handler: Handler) => unknown)(asked(serve()));
      },
      "astro:build:done": async ({ dir, logger }: BuildDoneContext) => {
        const site = fileURLToPath(dir);
        const only: PagesStep[] = [
          ...(notes ? ["notes" as const] : []),
          ...(options.precompute === false ? [] : ["outputs" as const]),
          ...(options.runs === false ? [] : ["runs" as const]),
          // Where a fence says `states` (D199), which every fence may: only `execute` turns it off.
          "states" as const,
        ];
        const done = await buildPages(site, {
          playgrounds: options.dir,
          ...(execute ? { only } : { only: [], execute }),
          ...(logger ? { warn: (m: string) => logger.warn(m) } : {}),
        });
        if (execute && done.pages + done.runs > 0)
          logger?.info(
            `playgrounds with notes answered: ${done.notes}, with outputs: ${done.outputs}, run: ${done.runs}`,
          );
        await copyInto(options.dir, site, base, options.headers ?? true, { ...render(), host });
        if (host === "none") {
          const { moved, notUtf8 } = await policiesFirst(site);
          if (moved.length > 0)
            logger?.info(
              `the policy is put at the start of the head: ${moved.length} ${moved.length === 1 ? "page" : "pages"}`,
            );
          if (notUtf8.length > 0)
            logger?.warn(
              `the policy stays where it is, since the page is not UTF-8: ${notUtf8.join(", ")}`,
            );
        }
        if (options.verify === false) return;
        const findings = await verifySite(site, {
          ...render(),
          host,
          ...(hostFile === undefined ? {} : { hostFile }),
          directory: base,
          ...(page === undefined ? {} : { page }),
        });
        const failed = findings.filter((f) => !f.ok);
        const warned = findings.filter((f) => f.ok && f.warning);
        if (warned.length > 0) logger?.warn(formatFindings(warned));
        if (failed.length === 0) logger?.info(`verified for ${host}: ${findings.length} checks`);
        else if (options.verify === "warn") logger?.warn(formatFindings(failed));
        else
          throw new Error(
            `the site does not serve the playgrounds as ${host === "none" ? "a host with no headers" : host} would:\n${formatFindings(failed)}`,
          );
      },
    },
  };
}
