/**
 * The Astro integration (docs/plan.md §5, D68):
 *
 *   import paidia from "paidia/astro";
 *   export default defineConfig({
 *     integrations: [paidia({ dir: process.env.PLAYGROUNDS, base: "/paidia/" })],
 *   });
 *
 * - Markdown: ```<language> playground fences become `<paidia-playground>`.
 *   The plugin joins the Markdown processor's own list: the unified
 *   processor's `remarkPlugins`, Sätteri's `mdastPlugins` (./satteri.ts); only
 *   where the processor has neither does it fall back to `markdown.remarkPlugins`.
 *   `script: false` reaches the plugin: no fence writes the element's script tag.
 * - Build: copies the playgrounds directory (`packages.playgrounds`) into
 *   the output at `base`, writable, renders its `headers.json` for the site's
 *   own base (`url`) and appends the rules to the output's `_headers` (created
 *   if absent), or for nginx and Caddy writes `headers/<file>` in the copy
 *   (`host`); for `host: "none"` it writes none. It then verifies the result as the host will serve it
 *   (packages/build/verify.ts): a failure fails the build (`verify: "warn"`
 *   only says it). It adds no inline script or style, so a site's CSP-hash
 *   step is unaffected, whichever runs first.
 * - CSP: with `security.csp` on, the hash of each script of `inlineScripts` (the inline
 *   scripts the site's pages carry that Astro does not hash, such as the hydration script
 *   `@astrojs/solid-js` injects) joins `scriptDirective.hashes`, and nothing else does.
 * - Outputs computed at build time (D41): after the build, each
 *   `<paidia-playground precompute>` (a fence with `precompute` in its meta,
 *   every fence with `precompute: "all"`, or an element written so) gets its
 *   outputs, run once under Node.js (packages/build/precompute.ts).
 *   `precompute: false` skips the step.
 * - Sandbox (D105): `sandbox: { network, renderers, autorun, markup }` says what the site
 *   expects of the directory, which was built for the same values (`mkPlaygrounds { sandbox }`,
 *   or the flags of `paidia site`); a difference fails the setup, and so does any other key.
 *   The directory's own `element/sandbox.js` configures the page, and the fences and
 *   `<Playground>` load it in place of `define.js`, so the headers, the frames and the page's
 *   `configure` come from one set of values. A page that loads the element by its own script
 *   tag loads `sandbox.js` too.
 * - Dev server: serves the directory at `base` with its headers (`astro dev`,
 *   packages/serve).
 * - Astro's own `base` (a site served at /sub/) prefixes the URLs only: the
 *   pages load /sub/paidia/…, the copy goes to <output>/paidia/. The
 *   directory has no base of its own, so its rules name the full URL.
 * - The site's own pages need `frame-src 'self'` and `connect-src 'self'`
 *   in their CSP: `pageAdditions()` and `mergeCsp()` from packages/headers.
 *
 * Typed structurally, so this repository needs no `astro` package; the
 * hooks' parameters are loose enough that Astro's own contexts fit them
 * (`astro check` over tests/consumer, in `checks.consumer`).
 */
import { createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";
import { copyInto, joinBase } from "../build/copy-site.ts";
import { checkSandboxRecord, type SandboxBuild } from "../build/sandbox-record.ts";
import { precomputeSite } from "../build/precompute.ts";
import { verifySite } from "../build/verify.ts";
import { report } from "../conformance/findings.ts";
import type { Host, RenderOptions } from "../headers/index.ts";
import { remarkPlaygrounds } from "../markdown/remark.ts";
import { array, formatIssues, refine, string, validate } from "../protocol/schema.ts";
import { serveDirectory, toNodeHandler } from "../serve/index.ts";
import { satteriPlaygrounds } from "./satteri.ts";

export interface Options {
  /** The built playgrounds directory (`packages.playgrounds`). */
  dir: string;
  /**
   * The sandbox the site expects (D105): `network`, `renderers`, `autorun` and `markup`, the
   * values the directory was built for. A directory built for others fails the setup, and so does
   * any other key. Default: none.
   */
  sandbox?: SandboxBuild;
  /** Where the site serves it (default `/paidia/`). */
  base?: string;
  /** Render the header rules for the site (default true): `_headers`, or nginx's and Caddy's file. Never for `host: "none"`. */
  headers?: boolean;
  /**
   * The host that serves the site (default `cloudflare`; `netlify` shares its
   * `_headers`). `none` is a host that sends no headers (GitHub Pages): no
   * header file is written, and the build verifies the `<meta>` policies instead.
   */
  host?: Host;
  /** Who may frame the frame documents (default `'self'`). */
  frameAncestors?: string;
  /** `detach` removes `X-Frame-Options` from the frames (default `keep`). */
  xFrameOptions?: "keep" | "detach";
  /** Verify the built site as `host` serves it (default true); `"warn"` reports without failing. */
  verify?: boolean | "warn";
  /**
   * Outputs computed at build time: for marked playgrounds (`true`, the
   * default), for every fence (`"all"`), or not at all (`false`).
   */
  precompute?: boolean | "all";
  /**
   * Write the element's script tag before a page's first playground fence (default true). `false`
   * for a site whose own bundle loads the elements (packages/markdown/fences.ts, docs/fences.md).
   */
  script?: boolean;
  /**
   * The inline scripts of the site's pages that Astro's CSP does not hash, such as the hydration
   * script of `@astrojs/solid-js`: each the script's text (what is between its tags), or its
   * hash, `sha256-` and 44 characters of base64. With `security.csp` on, each script's
   * `sha256-` hash joins `scriptDirective.hashes`; nothing else of the policy changes. Only the
   * site's configuration names them, never a page's content. Anything else is a `TypeError`.
   */
  inlineScripts?: readonly string[];
}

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
}
interface ServerContext {
  server: { middlewares: { use(...handler: never[]): unknown } };
}
interface BuildDoneContext {
  dir: URL;
  logger?: { info(message: string): void; warn(message: string): void };
}
type Handler = (request: IncomingMessage, response: ServerResponse, next: () => void) => void;

/** A hash as Astro's `scriptDirective.hashes` takes it: the only source this option writes. */
const SHA256 = /^sha256-[A-Za-z0-9+/]{43}=$/;

/**
 * `inlineScripts`: a script's text or its `sha256-` hash; never its element, a source or another
 * hash, which a policy would read as something else or not at all. A text holds no carriage return:
 * the HTML parser makes it a line feed, so the browser's hash would not be this one.
 */
const INLINE_SCRIPTS = array(
  refine(string({ minLength: 1 }), (text) => {
    if (SHA256.test(text)) return undefined;
    const first = text.trimStart().split(/\s/, 1)[0] ?? "";
    return /^sha\d+-/i.test(first)
      ? "a hash is sha256- and 44 characters of base64"
      : /^'[^'\s]*'$|^nonce-/i.test(first)
        ? "a script's text or its sha256- hash, not a source of the policy"
        : text.includes("\r")
          ? "a script's text without a carriage return: the HTML parser makes it a line feed, and the hash would not match"
          : /<\/?script\b/i.test(text)
            ? "the script's text, not its <script> element"
            : undefined;
  }),
);

/** The `sha256-` source of each of `inlineScripts`: a hash as given, a text hashed. */
function inlineScriptHashes(scripts: unknown): string[] {
  const checked = validate(INLINE_SCRIPTS, scripts);
  if (!checked.ok)
    throw new TypeError(`paidia({ inlineScripts }): ${formatIssues(checked.issues)}`);
  return checked.value.map((text) =>
    SHA256.test(text) ? text : `sha256-${createHash("sha256").update(text).digest("base64")}`,
  );
}

/** The Vite plugin behind `virtual:paidia`: the directory and its URL base. */
function configModule(value: { dir: string; base: string }) {
  const id = "virtual:paidia";
  return {
    name: "paidia-config",
    resolveId: (source: string) => (source === id ? `\0${id}` : undefined),
    load: (loaded: string) =>
      loaded === `\0${id}` ? `export default ${JSON.stringify(value)};` : undefined,
  };
}

export default function paidia(options: Options) {
  const base = joinBase(options.base ?? "/paidia/");
  const hashes =
    options.inlineScripts === undefined ? [] : inlineScriptHashes(options.inlineScripts);
  let url = base;
  return {
    name: "paidia",
    hooks: {
      "astro:config:setup": async ({ config, updateConfig }: SetupContext) => {
        url = joinBase(config.base ?? "/", base);
        // The directory and the site must hold the same sandbox, or the page would refuse its frames.
        checkSandboxRecord(options.dir, options.sandbox);
        // `<Playground>` (./Playground.astro) learns where the directory is from this module.
        updateConfig({
          vite: { plugins: [configModule({ dir: options.dir, base: url })] },
        } as never);
        const plugin = {
          dir: options.dir,
          base: url,
          precomputeAll: options.precompute === "all",
          ...(options.script === false ? { script: false } : {}),
        };
        const processor = config.markdown?.processor;
        const mdast = processor?.options?.mdastPlugins;
        const remark = processor?.options?.remarkPlugins;
        // Each processor's options are its own, for integrations to extend.
        if (processor?.name === "satteri" && Array.isArray(mdast))
          (mdast as unknown[]).push(satteriPlaygrounds(plugin));
        else if (processor?.name === "unified" && Array.isArray(remark))
          (remark as unknown[]).push([remarkPlaygrounds, plugin]);
        else
          updateConfig({
            markdown: { remarkPlugins: [[remarkPlaygrounds, plugin]] },
          } as never);
        if (config.security?.csp && hashes.length > 0)
          updateConfig({ security: { csp: { scriptDirective: { hashes } } } } as never);
      },
      "astro:server:setup": ({ server }: ServerContext) => {
        const handle = toNodeHandler(serveDirectory(options.dir, { base: url }));
        (server.middlewares.use as (handler: Handler) => unknown)(handle);
      },
      "astro:build:done": async ({ dir, logger }: BuildDoneContext) => {
        const site = fileURLToPath(dir);
        if (options.precompute !== false) {
          const done = await precomputeSite(site, {
            playgrounds: options.dir,
            ...(logger ? { warn: (m: string) => logger.warn(m) } : {}),
          });
          if (done.playgrounds > 0)
            logger?.info(`precomputed ${done.playgrounds} playgrounds on ${done.pages} pages`);
        }
        const host = options.host ?? "cloudflare";
        const render: RenderOptions = {
          base: url,
          ...(options.frameAncestors === undefined
            ? {}
            : { frameAncestors: options.frameAncestors }),
          ...(options.xFrameOptions === undefined ? {} : { xFrameOptions: options.xFrameOptions }),
        };
        await copyInto(options.dir, site, base, options.headers ?? true, { ...render, host });
        if (options.verify === false) return;
        const findings = await verifySite(site, { ...render, host, directory: base });
        const failed = findings.filter((f) => !f.ok);
        if (failed.length === 0) logger?.info(`verified for ${host}: ${findings.length} checks`);
        else if (options.verify === "warn") logger?.warn(report(failed));
        else
          throw new Error(
            `the site does not serve the playgrounds as ${host === "none" ? "a host with no headers" : host} would:\n${report(failed)}`,
          );
      },
    },
  };
}
