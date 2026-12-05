/**
 * What a page sets once (docs/plan.md D69): where its playgrounds are served.
 * A module of its own, so that setting it loads nothing else.
 */
import type { Catalogue } from "../protocol/messages.ts";
import { PlaygroundError } from "../protocol/error.ts";
import type { Policy } from "../protocol/manifest.ts";

/** Catalogues `configure` was given, until the translation module takes them. */
const pending: Catalogue[] = [];

/**
 * Hands over the catalogues `configure` collected (the translation module calls
 * this when it first needs them). This module imports no other, so the shells,
 * which read `defaultBase`, do not load the translation code with it.
 */
export function takeConfiguredMessages(): Catalogue[] {
  return pending.splice(0);
}

/**
 * Where playgrounds are served when nothing says (D69): beside the element's
 * module in a built directory (the build defines `__PAIDIA_BUILT__`), else
 * `/paidia/`; `configure({ base })` sets it for a page.
 */
declare const __PAIDIA_BUILT__: boolean | undefined;
let configured: string | undefined;

/** The frame documents a page may ask for: the worker policies, and the renderer frame (D13). */
export type FrameKind = Policy | "render";

/**
 * Where frame documents come from (docs/plan.md D88): `"auto"` (the default), `"inline"`,
 * or the URL of a directory that holds a copy of the built directory's `frame/`
 * (`paidia frames`).
 */
export type FramesOption = "auto" | "inline" | (string & {});

/** Gives an inline frame its document: the text of the frame document for a policy. */
export type FrameDocument = (kind: FrameKind) => Promise<string>;

/** A directory of language packages: where it is, and the hash its `index.json` must have. */
export interface Source {
  base: string;
  integrity?: string;
}

let sources: Source[] = [];
let framesMode: FramesOption = "auto";
let frameDocument: FrameDocument | undefined;
let indexIntegrity: string | undefined;

/**
 * Sets what a page needs once: the default base of its playgrounds, message
 * catalogues by language tag (`{ de: { run: "Ausführen" } }`, D81), and where
 * frame documents come from (D88): `frames`, with `frameDocument`, the source of
 * an inline frame's document (`embed.js` and `defineFrom` set it), and `integrity`,
 * the Subresource Integrity value `index.json` must match.
 */
export function configure(options: {
  base?: string | URL;
  messages?: Record<string, Omit<Catalogue, "$lang">>;
  /** Which language-server client new playgrounds use (D85): `client` (default) or the model's `session`. */
  lsp?: LspMode;
  /** The sandbox's settings (D105): in this wave only the default, and `consent`. */
  sandbox?: SandboxOptions;
  frames?: FramesOption;
  frameDocument?: FrameDocument;
  integrity?: string;
  /**
   * Several directories of packages (D88), the first being `base`: their indexes are merged,
   * and a package id or alias two of them have is the first one's.
   */
  sources?: (string | Source)[];
}): void {
  // The sandbox first: a refused value leaves the rest of this call undone.
  if (options.sandbox !== undefined) setSandbox(options.sandbox);
  if (options.sources !== undefined) {
    sources = options.sources.map((s) => (typeof s === "string" ? { base: s } : { ...s }));
    // The first is the page's base, unless `base` says another.
    if (options.base === undefined && sources[0]) configured = sources[0].base;
  }
  if (options.base !== undefined) configured = String(options.base);
  if (options.lsp !== undefined) lspMode = options.lsp;
  if (options.frames !== undefined) framesMode = options.frames;
  if (options.frameDocument !== undefined) frameDocument = options.frameDocument;
  if (options.integrity !== undefined) indexIntegrity = options.integrity;
  for (const [$lang, texts] of Object.entries(options.messages ?? {}))
    pending.push({ ...texts, $lang });
}

/** The language-server client a playground uses: the editor's library client, or the model's session (D85). */
export type LspMode = "client" | "session";
let lspMode: LspMode = "client";

/** The mode `configure({ lsp })` set, `client` by default. Only `configure` sets it (D105). */
export function defaultLsp(): LspMode {
  return lspMode;
}

/**
 * The sandbox's settings (docs/plan.md D105). Only `configure({ sandbox })` in the
 * site's own script sets them: never an attribute, `data-pg-*`, a fence, `upgrade()`,
 * `embed.js`'s `data-*`, `index.json`, a manifest, a message, the URL or storage.
 * Wave 1 accepts the default and `consent`; the other levels and switches are planned.
 */
export interface SandboxOptions {
  /** Where programs run; `"frame"` (the default) is the only level so far. */
  level?: "frame";
  /** Origins programs may reach; none so far. */
  network?: readonly never[];
  /** Whether the page's own code may run without the reader; never so far. */
  autorun?: false;
  /** Whether code goes to a remote on the reader's action (`"ask"`, default) or on the site's say (`"site"`, D93). */
  consent?: "ask" | "site";
}

/** What `sandboxSettings()` returns: every key set. */
export interface Sandbox {
  level: "frame";
  network: readonly never[];
  autorun: false;
  consent: "ask" | "site";
}

const sandbox: Sandbox = { level: "frame", network: [], autorun: false, consent: "ask" };
let frozen = false;

function setSandbox(given: unknown): void {
  const bad = (what: string): never => {
    throw new TypeError(`configure({ sandbox }): ${what}`);
  };
  if (typeof given !== "object" || given === null || Array.isArray(given))
    bad(`expected an object, got ${JSON.stringify(given)}`);
  let consent = sandbox.consent;
  for (const [key, value] of Object.entries(given as Record<string, unknown>)) {
    if (value === undefined) continue;
    if (key === "level" && value !== "frame")
      bad(
        `level ${JSON.stringify(value)} is not available: only "frame" (the default); "cross-site" and "page-origin" are planned`,
      );
    else if (key === "network" && !(Array.isArray(value) && value.length === 0))
      bad(`network ${JSON.stringify(value)} is not available: only [] so far`);
    else if (key === "autorun" && value !== false)
      bad(`autorun ${JSON.stringify(value)} is not available: only false so far`);
    else if (key === "consent") {
      if (value !== "ask" && value !== "site")
        bad(`consent ${JSON.stringify(value)} must be "ask" or "site"`);
      consent = value as "ask" | "site";
    } else if (key !== "level" && key !== "network" && key !== "autorun")
      bad(`unknown key ${JSON.stringify(key)}`);
  }
  if (frozen && consent !== sandbox.consent)
    throw new PlaygroundError(
      "sandbox-frozen",
      "configure({ sandbox }) changed after the first engine started: set it once, before any playground runs",
    );
  sandbox.consent = consent;
}

/** The page's sandbox settings (D105). */
export function sandboxSettings(): Readonly<Sandbox> {
  return sandbox;
}

/** Called when the first engine starts: the sandbox settings no longer change. */
export function freezeSandbox(): void {
  frozen = true;
}

/** What `configure` set about frames and the index's integrity (D88). */
export function frameSettings(): {
  frames: FramesOption;
  frameDocument: FrameDocument | undefined;
  integrity: string | undefined;
  sources: readonly Source[];
} {
  return { frames: framesMode, frameDocument, integrity: indexIntegrity, sources };
}

/** The default base: configured, else beside the built element, else `/paidia/`. */
export function defaultBase(): string {
  if (configured !== undefined) return configured;
  if (typeof __PAIDIA_BUILT__ !== "undefined" && __PAIDIA_BUILT__) return builtBase();
  return "/paidia/";
}

/**
 * The directory above this module, as a URL. Written with `import.meta.url` in a
 * variable, not as `new URL("../", import.meta.url)`: a bundler reads that literal
 * form as a reference to an asset at build time, and warns that the "file" does
 * not exist. This one is resolved at runtime, as intended.
 */
function builtBase(): string {
  const here = import.meta.url;
  return new URL("../", here).href;
}
