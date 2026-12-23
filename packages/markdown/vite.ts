/**
 * A Vite plugin (`@paidia/core/vite`; docs/plan.md D86): the built
 * playgrounds directory (`packages.playgrounds`, or `paidia site`'s
 * output) in a Vite site. The dev server serves it at `base` with its
 * headers; a build copies it into the output, writable, and renders its
 * header rules for the site, as the Astro integration does.
 *
 *   // vite.config.ts
 *   import paidia from "@paidia/core/vite";
 *   export default { plugins: [paidia({ dir: "./public-playgrounds" })] };
 *
 * `sandbox: { network, renderers, autorun, markup, threads, canvas }` (D105) says what the site expects of the
 * directory, which was built for the same values (`mkPlaygrounds { sandbox }`, or the flags of
 * `paidia site`): a difference fails the build, and so does any other key. A page loads the
 * directory's `element/sandbox.js` in place of `define.js`; it configures the page with the
 * values the directory records.
 *
 * Typed structurally, so this package needs no `vite`.
 */
import { resolve } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { copyInto, joinBase } from "../build/copy-site.ts";
import { checkSandboxRecord, type SandboxBuild } from "../build/sandbox-record.ts";
import type { Host, RenderOptions } from "../headers/index.ts";
import { serveDirectory, toNodeHandler } from "../serve/index.ts";

export interface ViteOptions {
  /** The built playgrounds directory. */
  dir: string;
  /**
   * The sandbox the site expects (D105): `network`, `renderers`, `autorun`, `markup`, `threads`
   * and `canvas`, the values the directory was built for. Default: none.
   */
  sandbox?: SandboxBuild;
  /** Where the site serves it (default `/paidia/`, below Vite's own `base`). */
  base?: string;
  /** Render the header rules for the site (default true): `_headers`, or the file of nginx, Caddy or Apache. */
  headers?: boolean;
  /** The host that serves the site (default `cloudflare`). */
  host?: Host;
  /** Who may frame the frame documents (default `'self'`). */
  frameAncestors?: string;
  /** `detach` removes `X-Frame-Options` from the frames (default `keep`). */
  xFrameOptions?: "keep" | "detach";
}

type Handler = (request: IncomingMessage, response: ServerResponse, next: () => void) => void;

interface ResolvedConfig {
  base: string;
  root: string;
  build: { outDir: string };
}
interface DevServer {
  middlewares: { use(...handler: never[]): unknown };
}

export default function paidia(options: ViteOptions) {
  const own = joinBase(options.base ?? "/paidia/");
  let config: ResolvedConfig | undefined;
  /** The URL base of the directory: Vite's base, then ours. */
  const url = () => joinBase(config?.base ?? "/", own);
  return {
    name: "paidia",
    configResolved(resolved: ResolvedConfig) {
      config = resolved;
      checkSandboxRecord(options.dir, options.sandbox);
    },
    configureServer(server: DevServer) {
      const handle = toNodeHandler(serveDirectory(options.dir, { base: url() }));
      (server.middlewares.use as (handler: Handler) => unknown)(handle);
    },
    async closeBundle() {
      // Only a build has an output (the dev server never closes a bundle).
      if (!config) return;
      const out = resolve(config.root, config.build.outDir);
      const render: Partial<RenderOptions> & { host?: Host } = {
        base: url(),
        ...(options.frameAncestors === undefined ? {} : { frameAncestors: options.frameAncestors }),
        ...(options.xFrameOptions === undefined ? {} : { xFrameOptions: options.xFrameOptions }),
        host: options.host ?? "cloudflare",
      };
      await copyInto(options.dir, out, own, options.headers ?? true, render);
    },
  };
}
