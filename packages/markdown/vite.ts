/**
 * A Vite plugin (`@paidia/core/vite`; docs/plan.md D86): the built
 * playgrounds directory (`packages.playgrounds`, or `paidia site`'s
 * output) in a Vite site. The dev server and `vite preview` serve it at
 * `base` with the headers `host` will send; a build copies it into the output for
 * browsers (none of a server's part), writable, and renders its header rules
 * for the site, as the Astro integration does. For Vercel and Firebase Hosting it writes no rules: the build
 * fails where the site's own file does not hold them (`hostFile`, D254).
 *
 *   // vite.config.ts
 *   import paidia from "@paidia/core/vite";
 *   export default { plugins: [paidia({ dir: "./public-playgrounds" })] };
 *
 * The elements in the site's bundle ask the directory where the site serves it, below Vite's own `base`:
 * the plugin gives them the address as the constant `__PAIDIA_BASE__` (packages/kernel/config.ts). A
 * page's `configure({ base })` wins.
 *
 * `sandbox: { network, renderers, autorun, markup, threads, canvas }` (D105) says what the site expects of the
 * directory, which was built for the same values (`mkPlaygrounds { sandbox }`, or the flags of
 * `paidia site`): a difference fails the build, and so does any other key. A page loads the
 * directory's `element/sandbox.js` in place of `define.js`; it configures the page with the
 * values the directory records.
 *
 * Typed structurally, so this package needs no `vite`.
 */
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { copyInto, joinBase } from "../build/copy-site.ts";
import { checkSandboxRecord, type SandboxBuild } from "../build/sandbox-record.ts";
import { readSiteFile, siteFileFindings } from "../build/site-file.ts";
import {
  hasSiteFile,
  type Host,
  type RenderOptions,
  validateHeadersData,
} from "../headers/index.ts";
import { serveDirectory, toNodeHandler } from "../serve/index.ts";
import { onlyOptions } from "./option-names.ts";

export interface ViteOptions {
  /** The built playgrounds directory. */
  dir: string;
  /**
   * The sandbox the site expects (D105): `network`, `renderers`, `autorun`, `markup`, `threads`
   * and `canvas`, the values the directory was built for. Default: none.
   */
  sandbox?: SandboxBuild;
  /** Where the site serves it, which the elements in its bundle are told (default `/paidia/`, below Vite's own `base`). */
  base?: string;
  /**
   * Render the header rules for the site (default true): `_headers`, or the file of nginx, Caddy or Apache. For
   * `vercel` and `firebase`, fail the build where `hostFile` does not hold them.
   */
  headers?: boolean;
  /** The host that serves the site (default `cloudflare`). */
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
}

const OPTIONS: Readonly<Record<keyof ViteOptions, true>> = {
  dir: true,
  sandbox: true,
  base: true,
  headers: true,
  host: true,
  hostFile: true,
  frameAncestors: true,
  xFrameOptions: true,
};

/**
 * The path that a built site with Vite's `base` is at. A relative one, or one on another origin, which
 * is for the assets, says none: the origin's root.
 */
const siteAt = (base = "/") => (/^(?:$|\.|\/\/|[a-z][a-z\d+.-]*:)/i.test(base) ? "/" : base);

/** The path that Vite's dev server has the site at: of an address, its path. */
const developedAt = (base = "/") =>
  base.startsWith(".") ? "/" : new URL(base, "http://localhost").pathname;

type Handler = (request: IncomingMessage, response: ServerResponse, next: () => void) => void;

interface ResolvedConfig {
  command: "build" | "serve";
  root: string;
}
/** One of a build's environments: `client` for browsers, `ssr` and others for a server. */
interface Environment {
  config: { consumer: "client" | "server"; build: { outDir: string } };
}
interface Server {
  middlewares: { use(...handler: never[]): unknown };
}

/** The plugin, as Vite calls it. What Vite gives each hook is Vite's to type. */
export interface VitePlugin {
  name: string;
  config: {
    order: "post";
    handler(config: unknown, env: unknown): { define: Record<string, string> };
  };
  configResolved(config: unknown): void;
  configureServer(server: unknown): void;
  configurePreviewServer(server: unknown): void;
  closeBundle(this: unknown): Promise<void>;
}

export default function paidia(options: ViteOptions): VitePlugin {
  onlyOptions("paidia", options, OPTIONS);
  const own = joinBase(options.base ?? "/paidia/");
  const host = options.host ?? "cloudflare";
  if (options.hostFile !== undefined && !hasSiteFile(host))
    throw new TypeError("paidia({ hostFile }) goes with the host vercel or firebase");
  let config: ResolvedConfig | undefined;
  /** The URL base of the directory, Vite's base and then ours: what the elements are told, and where it is served. */
  let url = own;
  const render = (): RenderOptions => ({
    base: url,
    ...(options.frameAncestors === undefined ? {} : { frameAncestors: options.frameAncestors }),
    ...(options.xFrameOptions === undefined ? {} : { xFrameOptions: options.xFrameOptions }),
  });
  const serve = ({ middlewares }: Server) => {
    const sent = host === "none" ? { headers: false as const } : {};
    const handle = toNodeHandler(serveDirectory(options.dir, { ...render(), ...sent }));
    (middlewares.use as (handler: Handler) => unknown)(handle);
  };
  return {
    name: "paidia",
    config: {
      // After the plugins that set a base of their own.
      order: "post",
      handler: ({ base }: { base?: string }, env: { command: string; isPreview?: boolean }) => {
        // A preview shows a built bundle, which was told the built site's.
        const developed = env.command === "serve" && !env.isPreview;
        url = joinBase(developed ? developedAt(base) : siteAt(base), own);
        return { define: { __PAIDIA_BASE__: JSON.stringify(url) } };
      },
    },
    configResolved(resolved: ResolvedConfig) {
      config = resolved;
      checkSandboxRecord(options.dir, options.sandbox);
    },
    configureServer: serve,
    configurePreviewServer: serve,
    async closeBundle(this: { environment: Environment }) {
      // The dev server closes its bundles too, and a build with a server's part closes one for each.
      if (config?.command !== "build" || this.environment.config.consumer !== "client") return;
      const out = resolve(config.root, this.environment.config.build.outDir);
      const headers = options.headers ?? true;
      await copyInto(options.dir, out, own, headers, { ...render(), host });
      if (!headers || !hasSiteFile(host)) return;
      const text = await readFile(join(options.dir, "headers.json"), "utf8");
      const data = validateHeadersData(JSON.parse(text));
      const { hostFile: file } = options;
      const read = await readSiteFile({ host, file, dir: join(out, own), data, render: render() });
      const failed = siteFileFindings(read).filter(({ ok }) => !ok);
      if (failed.length > 0)
        throw new Error(failed.map(({ check, message }) => `${check}: ${message}`).join("\n"));
    },
  };
}
