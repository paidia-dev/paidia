/**
 * The page's side of the security switches (docs/plan.md D119): for the settings a page
 * has, the hooks of each switch whose value is not the default, from its `page.ts`, a chunk
 * loaded through the loader's guard at the first engine (`networkHooks` launches its frames,
 * `rendererHooks` answers for a package's renderers). A default page loads none, and a chunk
 * that fails to load fails the engine start (never a start without the switch).
 * Foreign code runs at the default and asks for none (D115). The autorun switch is the one
 * whose chunk is not loaded at the first engine: `autorunGate` loads it for the first
 * playground that carries the mark (D123), and answers nothing when the site turned it off.
 */
import { PlaygroundError } from "../protocol/error.ts";
import {
  type Autorun,
  type MarkupText,
  PAGES,
  type PageHooks,
  type PageHost,
} from "../sandbox/index.ts";
import { sandboxSettings } from "./config.ts";

const none: PageHooks = {};
const loaded = new Map<string, Promise<PageHooks>>();

/** One switch's hooks, loaded once per value; a failed load is not remembered, and is the start's error. */
function load(id: string, key: string, make: () => Promise<PageHooks>): Promise<PageHooks> {
  const known = loaded.get(`${id}:${key}`);
  if (known) return known;
  const made = make().catch((cause: unknown) => {
    loaded.delete(`${id}:${key}`);
    throw new PlaygroundError(
      "package-invalid",
      `the sandbox switch "${id}" did not load, so no engine starts: ${cause instanceof Error ? cause.message : String(cause)}`,
      {},
      { cause },
    );
  });
  loaded.set(`${id}:${key}`, made);
  return made;
}

/** The network switch's hooks when the page lists origins (D105), else none; `host` is what the registry lends it. */
export async function networkHooks(host: PageHost): Promise<PageHooks> {
  const { network } = sandboxSettings();
  return network.length === 0
    ? none
    : load("network", network.join(" "), () => PAGES.network(network, host));
}

/** The renderers switch's hooks when a package's own renderers may run, else none (loaded once per value). */
export async function rendererHooks(): Promise<PageHooks> {
  const { renderers } = sandboxSettings();
  return renderers === "built-in"
    ? none
    : load("renderers", typeof renderers === "string" ? renderers : renderers.join(","), () =>
        PAGES.renderers(renderers),
      );
}

/** Whether the page lets a site package's own renderers run. */
export async function rendererAllowed(id: string): Promise<boolean> {
  return (await rendererHooks()).renderer?.(id) === true;
}

/** The markup switch's way of showing Markdown as text, loaded once; none when the page's value is `"html"` (D122). */
export async function markupText(): Promise<MarkupText | undefined> {
  return sandboxSettings().markup === "html"
    ? undefined
    : (await load("markup", "text", () => PAGES.markup())).markup;
}

/** The autorun switch's rules, loaded once for a playground that carries the mark; none when the site's value is `"off"` (D123). */
export async function autorunGate(host: PageHost): Promise<Autorun | undefined> {
  const { autorun } = sandboxSettings();
  return autorun === "off"
    ? undefined
    : (await load("autorun", autorun, () => PAGES.autorun(autorun, host))).autorun;
}
