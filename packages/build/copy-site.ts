/**
 * Copying a built playgrounds directory into a site's output, with the
 * header rules for the site (docs/plan.md D68, D86): what the Astro
 * integration and the Vite plugin both do at the end of a build.
 */
import { appendFile, chmod, cp, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  hasSiteFile,
  type Host,
  type RenderOptions,
  renderFor,
  SERVER_FILES,
  validateHeadersData,
} from "../headers/index.ts";

/**
 * `/a/` and `/b/` as `/a/b/`, with one slash at each end: always a path on the page's own origin. A
 * backslash is a slash, as a browser reads it, which would take two at the start for another host.
 */
export function joinBase(...parts: string[]): string {
  const inner = parts
    .map((p) => p.replaceAll("\\", "/").replace(/^[/\s]+|[/\s]+$/g, ""))
    .filter(Boolean);
  return inner.length ? `/${inner.join("/")}/` : "/";
}

/**
 * Copies the playgrounds into a built site at `base`, and renders their
 * headers for the site: `render.base` is the URL base (Astro's own base
 * included), by default `base`. For Vercel and Firebase Hosting it writes none: their rules are part of
 * a file of the site's own, which a build does not change (./site-file.ts).
 */
export async function copyInto(
  from: string,
  site: string,
  base: string,
  headers: boolean,
  render: Partial<RenderOptions> & { host?: Host } = {},
): Promise<void> {
  const target = join(site, base);
  await cp(from, target, { recursive: true, dereference: true });
  // The store's files are read-only; a later build must be able to empty the output.
  await chmod(target, 0o755);
  for (const entry of await readdir(target, { recursive: true, withFileTypes: true }))
    await chmod(join(entry.parentPath, entry.name), entry.isDirectory() ? 0o755 : 0o644);
  const { host = "cloudflare", ...options } = render;
  if (!headers || host === "none" || hasSiteFile(host)) return;
  const data = validateHeadersData(JSON.parse(await readFile(join(from, "headers.json"), "utf8")));
  const text = renderFor(host, data, { ...options, base: options.base ?? base });
  const own = SERVER_FILES[host];
  if (own !== undefined) {
    await mkdir(dirname(join(target, own)), { recursive: true });
    await writeFile(join(target, own), text);
    return;
  }
  const file = join(site, "_headers");
  const exists = await stat(file).catch(() => undefined);
  const separator = exists ? "\n# Paidia (packages/headers)\n" : "# Paidia (packages/headers)\n";
  await appendFile(file, separator + text);
}
