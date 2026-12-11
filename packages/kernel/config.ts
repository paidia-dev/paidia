/**
 * What a page sets once (docs/plan.md D69): where its playgrounds are served.
 * A module of its own, so that setting it loads nothing else.
 *
 * When the first engine starts (`freezeSandbox`), what decides where code runs and what it
 * may reach stops changing: `sandbox`, `remotes`, `sources`, `base`, `frames`,
 * `frameDocument` and `integrity` (D105). A later call may repeat a value, and a switch's
 * value may be made stricter (D119: `consent` along `site`, `notice`, `ask`, a shorter `network` list, fewer
 * `renderers`, `autorun` from `"marked"` to `"off"`, `markup` from `"html"` to `"text"`; the build must have been given the stricter value too, else the next engine
 * is a `sandbox-mismatch`); any other change is `sandbox-frozen`. `configure` copies its
 * argument, and the settings it hands out are frozen snapshots, never the live values.
 */
import { renderersKey } from "../protocol/renderers.ts";
import type { Catalogue } from "../data/messages.ts";
import { PlaygroundError } from "../protocol/error.ts";
import type { FrameKind } from "../sandbox/frame/policy.ts";
import { validateAutorun } from "../sandbox/autorun/validate.ts";
import { validateMarkup } from "../sandbox/markup/validate.ts";
import { validateNetwork } from "../sandbox/network/validate.ts";
import { validateRenderers } from "../sandbox/renderers/validate.ts";
import type { PageLimits } from "../protocol/remote.ts";
import { startReader } from "./reader.ts";
/**
 * What a site adds besides settings (D124), raw: `configure` only keeps what it was given, and the
 * chunks that use it (`core/site-features.ts`, `core/editor-extensions.ts`, `view/items/site.ts`)
 * check it when a page first needs it, so a page that adds nothing loads none of that code.
 */
export interface SiteSettings {
  /** Each `configure({ features })` object, in order. */
  features: unknown[];
  /** Each `configure({ editorExtensions })` value, in order. */
  editorExtensions: unknown[];
  /** Each `defineItemView` spec, in order. */
  readonly views: unknown[];
}
export const siteSettings: SiteSettings = {
  features: [],
  editorExtensions: [],
  views: [],
};

/**
 * Catalogues `configure` was given, each frozen, in order (`settings().messages`). The
 * translation module registers the ones it has not seen; the shells, which read
 * `defaultBase`, do not load the translation code with this module.
 */
const catalogues: Readonly<Catalogue>[] = [];

/**
 * Where playgrounds are served when nothing says (D69): beside the element's
 * module in a built directory (the build defines `__PAIDIA_BUILT__`), else
 * `/paidia/`; `configure({ base })` sets it for a page.
 */
declare const __PAIDIA_BUILT__: boolean | undefined;
let configured: string | undefined;

/**
 * CodeMirror extensions of the site (D124): given as they are, or as a lazy import of a module
 * whose default export or whose `extensions` are them. The editor resolves them.
 */
export type EditorExtensionsSource = readonly unknown[] | (() => Promise<unknown>);

/** What a playground declares, for a site feature's `when`: plain data, nothing live. */
export interface FeatureDeclarations {
  /** The package id or alias the playground asks for. */
  readonly language: string;
  /** The element's attributes by name (empty for a playground made in script). */
  readonly attributes: ReadonlyMap<string, string>;
}

/** A site feature as `configure({ features })` takes it. */
export interface SiteFeatureOptions {
  when(declarations: FeatureDeclarations): boolean;
  load(): Promise<unknown>;
}

/** The frame documents a page may ask for: the worker policies, and the renderer frame (D13). */
export type { FrameKind };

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

let sources: readonly Readonly<Source>[] = [];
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
export function configure(given: {
  base?: string | URL;
  messages?: Record<string, Omit<Catalogue, "$lang">>;
  /** The sandbox's settings (D105, D109): `network`, `renderers`, `autorun`, `markup` and `consent`. */
  sandbox?: SandboxOptions;
  /**
   * The remotes this site operates (D93), by name: `remote="<name>"` on an element, or
   * `remote: "<name>"` of a playground, picks one. A page, an element or a manifest never
   * names one by its URL. Set once, before the first playground runs (`sandbox-frozen`).
   */
  remotes?: Record<string, RemoteConfig>;
  /** The one remote of a site, as `remotes: { default: … }`; a playground with no `remote` uses it. */
  remote?: RemoteConfig;
  frames?: FramesOption;
  frameDocument?: FrameDocument;
  integrity?: string;
  /**
   * Several directories of packages (D88), the first being `base`: their indexes are merged,
   * and a package id or alias two of them have is the first one's.
   */
  sources?: (string | Source)[];
  /**
   * What an element does when the page does not say (D118): `editor`, the rung of a playground
   * with no `editor` attribute, and the rung the Edit control raises `none` to; `autorun`,
   * the mark of every playground (D123). Changeable after the first engine: these only
   * choose how much a page draws.
   */
  defaults?: Defaults;
  /**
   * The site's own features (D124), by id with a dot (`acme.grader`): `when(declarations)` says
   * which playgrounds use one, `load()` imports it (a lazy `import()` of a module whose default
   * export, or whose `feature`, is the `Feature`). Page code like the site's script: it gets the
   * public model and nothing of the kernel, and cannot change the sandbox. Unstable until 1.0.0.
   */
  features?: Record<string, SiteFeatureOptions>;
  /**
   * CodeMirror extensions for every editor with CodeMirror (the `basic` and `full` rungs), as an
   * array or a lazy `() => import(...)` of a module whose default export or `extensions` are
   * them. They come after the editor's own, so its keys and marks keep their precedence. Needs a
   * bundler that gives the site and the framework one copy of `@codemirror/state` and `view`.
   */
  editorExtensions?: EditorExtensionsSource;
}): void {
  startReader();
  // A copy, each getter read once: what is checked is what is set.
  const options = { ...given };
  // Everything is checked first: a refused value leaves the rest of this call undone.
  const next = options.sandbox === undefined ? undefined : checkSandbox(options.sandbox);
  const named =
    options.remotes !== undefined || options.remote !== undefined
      ? namedRemotes(options.remotes, options.remote)
      : undefined;
  const nextSources =
    options.sources === undefined
      ? undefined
      : Object.freeze(
          options.sources.map((s) => Object.freeze(typeof s === "string" ? { base: s } : { ...s })),
        );
  const nextBase =
    options.base !== undefined
      ? String(options.base)
      : options.sources !== undefined && nextSources?.[0]
        ? nextSources[0].base
        : configured;
  const integrity = options.integrity ?? indexIntegrity;
  const nextDefaults = options.defaults === undefined ? undefined : checkDefaults(options.defaults);
  if (frozen) {
    const changed = Object.entries({
      sources: nextSources !== undefined && JSON.stringify(nextSources) !== JSON.stringify(sources),
      base: nextBase !== configured,
      frames: options.frames !== undefined && options.frames !== framesMode,
      frameDocument: options.frameDocument !== undefined && options.frameDocument !== frameDocument,
      integrity: integrity !== indexIntegrity,
    }).flatMap(([key, differs]) => (differs ? [key] : []));
    if (changed.length > 0)
      throw new PlaygroundError(
        "sandbox-frozen",
        `configure({ ${changed.join(", ")} }) changed after the first engine started: set it once, before any playground runs`,
      );
  }
  checkIntegrity(nextSources ?? sources, nextBase, integrity);
  if (named !== undefined) setRemotes(named);
  if (next !== undefined)
    sandbox = Object.freeze({ ...next, network: Object.freeze(next.network) });
  if (nextSources !== undefined) sources = nextSources;
  if (nextDefaults !== undefined) defaults = nextDefaults;
  configured = nextBase;
  if (options.frames !== undefined) framesMode = options.frames;
  if (options.frameDocument !== undefined) frameDocument = options.frameDocument;
  if (options.integrity !== undefined) indexIntegrity = options.integrity;
  for (const [$lang, texts] of Object.entries(options.messages ?? {}))
    catalogues.push(Object.freeze({ ...texts, $lang }));
  for (const key of ["features", "editorExtensions"] as const)
    if (options[key] !== undefined) siteSettings[key].push(options[key]);
}

/**
 * The sandbox's settings (docs/plan.md D105). Only `configure({ sandbox })` in the
 * site's own script sets them: never an attribute, `data-pg-*`, a fence, `upgrade()`,
 * `embed.js`'s `data-*`, `index.json`, a manifest, a message, the URL or storage.
 * Each switch's value is checked by its directory's
 * `validate.ts` under `packages/sandbox/` (D119).
 */
export interface SandboxOptions {
  /**
   * Origins programs may reach, exact (`https://api.example.org`, `wss://…`; `http://localhost`
   * for development); none by default. A listed origin can send what programs send it and can
   * supply code: list only hosts you trust to serve code. The build must be given the same
   * list (`paidia site --network`), or the page refuses its frames (`sandbox-mismatch`).
   */
  network?: readonly string[];
  /**
   * Whose own renderers run (D109 row 12). The default `"built-in"`: none; their outputs show
   * the text that says so. `"package"`: every site package's; or a list of package ids. A foreign
   * package's never run. The build must be given the same value (`--renderers`).
   */
  renderers?: "built-in" | "package" | readonly string[];
  /**
   * Whether a playground that carries the mark runs when it comes near (D109 row 4, D123).
   * `"marked"` (the default): the page's own text runs, only where the page says `autorun`;
   * `"off"`: every mark is refused, for a site that takes markup from strangers. The build must
   * be given the same value (`--autorun off`).
   */
  autorun?: "marked" | "off";
  /**
   * How a server's Markdown is shown (D109 rows 13 and 29, D122). `"html"` (the default): made
   * into nodes by the one sanitiser, with a link showing its host. `"text"`: the Markdown as
   * text for every package, and the Markdown renderer never loads; for a site that would
   * rather show no formatting at all. The build must be given the same value (`--markup text`).
   */
  markup?: "html" | "text";
  /**
   * How the reader agrees to send code to a remote (D93, D109 row 22, D118). `"notice"` (the
   * default): the Run the framework draws reads "Run on {host}", and a press of it sends; any
   * other press asks in a notice. `"ask"`: every press asks first. `"site"`: the page consents
   * for the reader. Foreign code always asks.
   */
  consent?: "notice" | "ask" | "site";
}

/** What `sandboxSettings()` returns: every key set. */
export interface Sandbox {
  /** Sorted, without repeats. */
  network: readonly string[];
  renderers: "built-in" | "package" | readonly string[];
  autorun: "marked" | "off";
  markup: "html" | "text";
  consent: "notice" | "ask" | "site";
}

/** The settings, replaced (never changed in place) by `configure`: what callers hold stays as it was. */
let sandbox: Readonly<Sandbox> = Object.freeze({
  network: Object.freeze([]),
  renderers: "built-in",
  autorun: "marked",
  markup: "html",
  consent: "notice",
});
let frozen = false;

/** The consent order from the loosest to the strictest: the site consents, a notice, every press asks (D118, D119). */
const consentRank = (c: Sandbox["consent"]): number => (c === "site" ? 0 : c === "notice" ? 1 : 2);

/**
 * Whether `next` is at least as strict as `current` for every switch (D119): what a call may
 * still do after the freeze. `network` may only lose origins, `renderers` narrow
 * (`"package"`, then a list, then `"built-in"`), `consent` move along `site`, `notice`, `ask`, `autorun` go from `"marked"` to `"off"`, `markup` from `"html"` to `"text"`.
 */
function stricter(next: Sandbox, current: Sandbox): boolean {
  const rank = (r: Sandbox["renderers"]): number =>
    r === "built-in" ? 0 : r === "package" ? 2 : 1;
  const subset = (a: readonly string[], b: readonly string[]) => a.every((x) => b.includes(x));
  return (
    subset(next.network, current.network) &&
    consentRank(next.consent) >= consentRank(current.consent) &&
    (next.autorun === current.autorun || next.autorun === "off") &&
    (next.markup === current.markup || next.markup === "text") &&
    (renderersKey(next.renderers) === renderersKey(current.renderers) ||
      rank(next.renderers) < rank(current.renderers) ||
      (typeof next.renderers !== "string" &&
        typeof current.renderers !== "string" &&
        subset(next.renderers, current.renderers)))
  );
}

/** The settings a `configure({ sandbox })` value makes, or a `TypeError`; nothing is changed. */
function checkSandbox(given: unknown): Sandbox {
  const bad = (what: string): never => {
    throw new TypeError(`configure({ sandbox }): ${what}`);
  };
  if (typeof given !== "object" || given === null || Array.isArray(given))
    bad(`expected an object, got ${JSON.stringify(given)}`);
  const next: Sandbox = { ...sandbox };
  for (const [key, value] of Object.entries(given as Record<string, unknown>)) {
    if (value === undefined) continue;
    try {
      if (key === "network") next.network = validateNetwork(value);
      else if (key === "renderers") next.renderers = validateRenderers(value);
      else if (key === "autorun") next.autorun = validateAutorun(value);
      else if (key === "markup") next.markup = validateMarkup(value);
      else if (key === "consent") {
        if (value !== "notice" && value !== "ask" && value !== "site")
          bad(`consent ${JSON.stringify(value)} must be "notice", "ask" or "site"`);
        next.consent = value as Sandbox["consent"];
      } else bad(`unknown key ${JSON.stringify(key)}`);
    } catch (error) {
      if (error instanceof TypeError && error.message.startsWith("configure({ sandbox })"))
        throw error;
      bad(error instanceof Error ? error.message : String(error));
    }
  }
  if (frozen && !stricter(next, sandbox))
    throw new PlaygroundError(
      "sandbox-frozen",
      "configure({ sandbox }) widened or changed a setting after the first engine started: set it once, before any playground runs (a later call may only make a switch stricter)",
    );
  return next;
}

/** What an element does when the page does not say (`configure({ defaults })`, D118). */
export interface Defaults {
  /** The editor rung of a playground with no `editor` attribute (D114); `"full"` where unset. */
  editor?: "none" | "plain" | "basic" | "full";
  /** Mark every playground to run when it comes near (D123): the page's own text only, refused by `sandbox.autorun: "off"`. */
  autorun?: boolean;
}

let defaults: Readonly<Defaults> = Object.freeze({});

/** The defaults `configure` was given, as a new frozen object; a `TypeError` for anything else. */
function checkDefaults(given: unknown): Readonly<Defaults> {
  const bad = (what: string): never => {
    throw new TypeError(`configure({ defaults }): ${what}`);
  };
  if (typeof given !== "object" || given === null || Array.isArray(given))
    bad(`expected an object, got ${JSON.stringify(given)}`);
  const next: Defaults = { ...defaults };
  for (const [key, value] of Object.entries(given as Record<string, unknown>)) {
    if (value === undefined) continue;
    if (key === "editor") {
      if (value !== "none" && value !== "plain" && value !== "basic" && value !== "full")
        bad(`editor ${JSON.stringify(value)} must be "none", "plain", "basic" or "full"`);
      next.editor = value as NonNullable<Defaults["editor"]>;
    } else if (key === "autorun") {
      if (typeof value !== "boolean") bad(`autorun ${JSON.stringify(value)} must be true or false`);
      next.autorun = value as boolean;
    } else bad(`unknown key ${JSON.stringify(key)}`);
  }
  return Object.freeze(next);
}

/**
 * A package source on another origin than the page needs an `integrity` pin (D109 row 19, D115):
 * a swapped package shows false output, reads its engine's other documents and, with `network`,
 * sends them. The page's own origin needs none, and a loopback source needs none when the page
 * itself is on a loopback host (development). `paidia site` prints the hash.
 */
function checkIntegrity(
  list: readonly Source[],
  base: string | undefined,
  pinned: string | undefined,
): void {
  const here = globalThis.location?.href;
  if (here === undefined) return;
  const page = new URL(here);
  const all: Source[] =
    list.length > 0
      ? [...list]
      : base === undefined
        ? []
        : [{ base, ...(pinned ? { integrity: pinned } : {}) }];
  for (const source of all) {
    if (source.integrity !== undefined) continue;
    let url: URL;
    try {
      url = new URL(source.base, here);
    } catch {
      continue;
    }
    if (url.origin === page.origin) continue;
    if (LOOPBACK.test(url.hostname) && LOOPBACK.test(page.hostname)) continue;
    throw new PlaygroundError(
      "integrity-required",
      `the package source ${source.base} is on another origin and has no integrity pin: its index.json is not checked against a hash. Give the source an integrity (\`paidia site\` prints it)`,
    );
  }
}

/**
 * A remote the site operates (D93). Its URL comes from the site's own script only, and an
 * element, a manifest or a message never names it.
 */
export interface RemoteConfig {
  /**
   * `wss://run.example.org/`; `ws://` only to a loopback host (`localhost`, `127.0.0.1`,
   * `[::1]`). No credentials, query or fragment. The page's policy needs `connect-src` for it
   * (`paidia headers --connect`).
   */
  url: string;
  /**
   * A ticket for each connection, from the site's own endpoint (`docs/protocol.md` §8.3).
   * Without it a hello carries none.
   */
  ticket?: () => Promise<string>;
  /** Lower limits than the engine's own, never higher (wire `.2`, D93); the remote's floors apply. */
  limits?: PageLimits;
  /**
   * `"local"` (default): a browser variant where one fits and the remote where none does
   * (a worker with no variant, or no variant this browser runs); `"remote"`: the remote
   * first, a browser variant if the remote refuses.
   */
  prefer?: "local" | "remote";
  /**
   * The roles of a package's workers this remote serves (D125): `["lsp"]` places the language
   * server there and leaves Run's worker in the browser. The roles then go to the remote first
   * (`prefer` defaults to `"remote"`); a worker that serves a role not listed stays where it was.
   * Absent: every role, as `prefer` says.
   */
  roles?: ("outputs" | "lsp")[];
}

/** A remote as the core holds it, validated. */
export interface RemoteSettings {
  /** Its name in `configure({ remotes })`. */
  readonly name: string;
  readonly url: string;
  /** What the notice names: the URL's host (and port). */
  readonly host: string;
  readonly ticket: (() => Promise<string>) | undefined;
  readonly limits: Readonly<PageLimits> | undefined;
  readonly prefer: "local" | "remote";
  /** The roles it serves (D125); undefined: all. */
  readonly roles: readonly ("outputs" | "lsp")[] | undefined;
}

const remotes = new Map<string, RemoteSettings>();

/** The names a remote may have; `off` is the attribute's own word. */
const REMOTE_NAME = /^(?!off$)[a-z][a-z0-9-]{0,31}$/;
const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\]|[a-z0-9-]+\.localhost)$/;
const LIMIT_MINIMUM = { memoryMiB: 16, cpuSeconds: 1, wallSeconds: 1, idleSeconds: 1 } as const;

/** One remote, checked; throws a `TypeError` naming what is wrong. */
function checkedRemote(name: string, value: unknown): RemoteSettings {
  const bad = (what: string): never => {
    throw new TypeError(`configure({ remotes }): ${name}: ${what}`);
  };
  if (!REMOTE_NAME.test(name))
    bad(
      `a remote's name is lowercase letters, digits and hyphens, from a letter, 32 at most, and not "off"`,
    );
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return bad(`expected an object, got ${JSON.stringify(value)}`);
  for (const key of Object.keys(value))
    if (!["url", "ticket", "limits", "prefer", "roles"].includes(key))
      bad(`unknown key ${JSON.stringify(key)}`);
  // Each setting is read once, also from a prototype: what is checked below is what is kept.
  const {
    url: address,
    ticket,
    limits: lower,
    prefer: first,
    roles: listed,
  } = value as Record<string, unknown>;
  let url: URL;
  try {
    url = new URL(String(address));
  } catch {
    return bad(`url ${JSON.stringify(address)} is not a URL`);
  }
  if (url.protocol !== "wss:" && !(url.protocol === "ws:" && LOOPBACK.test(url.hostname)))
    bad(`url must be wss://, or ws:// to a loopback host: ${url.protocol}//${url.host}`);
  if (url.username !== "" || url.password !== "" || url.search !== "" || url.hash !== "")
    bad("url holds credentials, a query or a fragment: a ticket goes in the hello, never in a URL");
  if (ticket !== undefined && typeof ticket !== "function")
    bad("ticket is a function that returns the ticket");
  // The site keeps its own list: this copy is what is checked and kept.
  const roles = Array.isArray(listed) ? Object.freeze([...listed]) : listed;
  if (
    roles !== undefined &&
    !(
      Array.isArray(roles) &&
      roles.length > 0 &&
      new Set(roles).size === roles.length &&
      roles.every((r) => r === "outputs" || r === "lsp")
    )
  )
    bad(`roles ${JSON.stringify(roles)} must be a list of "outputs" and "lsp", each once`);
  const prefer = first ?? (roles === undefined ? "local" : "remote");
  if (prefer !== "local" && prefer !== "remote")
    bad(`prefer ${JSON.stringify(prefer)} must be "local" or "remote"`);
  let limits: PageLimits | undefined;
  if (lower !== undefined) {
    if (typeof lower !== "object" || lower === null || Array.isArray(lower))
      return bad("limits is an object");
    limits = {};
    for (const [key, amount] of Object.entries(lower as Record<string, unknown>)) {
      const least = (LIMIT_MINIMUM as Record<string, number>)[key];
      if (least === undefined) bad(`limits.${key} is not a limit a page may ask for`);
      if (!Number.isInteger(amount) || (amount as number) < (least as number))
        bad(`limits.${key} is ${JSON.stringify(amount)}: a whole number, ${least} or more`);
      (limits as Record<string, number>)[key] = amount as number;
    }
  }
  return {
    name,
    url: url.href,
    host: url.host,
    ticket: ticket as (() => Promise<string>) | undefined,
    limits: limits === undefined ? undefined : Object.freeze(limits),
    prefer: prefer as "local" | "remote",
    roles: roles as readonly ("outputs" | "lsp")[] | undefined,
  };
}

/** `remotes` and the short `remote` as one validated map. */
function namedRemotes(
  many: Record<string, RemoteConfig> | undefined,
  one: RemoteConfig | undefined,
): Map<string, RemoteSettings> {
  if (many !== undefined && (typeof many !== "object" || many === null || Array.isArray(many)))
    throw new TypeError("configure({ remotes }): expected an object of name to remote");
  const found = new Map<string, RemoteSettings>();
  for (const [name, value] of Object.entries(many ?? {}))
    found.set(name, checkedRemote(name, value));
  if (one !== undefined) {
    if (found.has("default"))
      throw new TypeError(
        'configure({ remote }): "default" is also in remotes: use one of the two forms',
      );
    found.set("default", checkedRemote("default", one));
  }
  return found;
}

const sameRemote = (a: RemoteSettings, b: RemoteSettings): boolean =>
  a.url === b.url &&
  a.prefer === b.prefer &&
  JSON.stringify(a.roles) === JSON.stringify(b.roles) &&
  a.ticket === b.ticket &&
  JSON.stringify(a.limits) === JSON.stringify(b.limits);

function setRemotes(next: Map<string, RemoteSettings>): void {
  // Naming where code may go is as fixed as the sandbox: a change after an engine started is refused.
  if (
    frozen &&
    (next.size !== remotes.size ||
      [...next].some(([name, remote]) => {
        const had = remotes.get(name);
        return had === undefined || !sameRemote(had, remote);
      }))
  )
    throw new PlaygroundError(
      "sandbox-frozen",
      "configure({ remotes }) changed after the first engine started: name the site's remotes once, before any playground runs",
    );
  remotes.clear();
  for (const [name, remote] of next) remotes.set(name, remote);
}

/** Which remote a playground uses (D93): the page's choice, by name. */
export type RemoteChoice =
  | { kind: "none" }
  | { kind: "use"; remote: RemoteSettings }
  /** The attribute names no remote of the site: an error state (`remote-unknown`), a URL included. */
  | { kind: "unknown"; name: string };

/**
 * The remote for `remote="<name>"`: `"off"` is none; absent is the one named `default`
 * (`configure({ remote })`), if the site has one; any other name is a key of
 * `configure({ remotes })`, else `unknown`.
 */
export function chooseRemote(name: string | undefined): RemoteChoice {
  if (name === "off") return { kind: "none" };
  const found = remotes.get(name ?? "default");
  if (found) return { kind: "use", remote: found };
  return name === undefined ? { kind: "none" } : { kind: "unknown", name };
}

/** What the page set (D105, D111): a frozen snapshot, never the live values. */
export interface Settings {
  /** The default base of its playgrounds. */
  readonly base: string;
  readonly sandbox: Readonly<Sandbox>;
  /** The names of the site's remotes (D93); what they point at stays in the kernel. */
  readonly remotes: readonly string[];
  /** The message catalogues `configure({ messages })` gave, in order (D81). */
  readonly messages: readonly Readonly<Catalogue>[];
  /** What an element does when the page does not say (D118). */
  readonly defaults: Readonly<Defaults>;
}

/** What the page set, as a frozen snapshot: a later `configure` changes the next one, not this. */
export function settings(): Settings {
  return Object.freeze({
    base: defaultBase(),
    sandbox,
    remotes: Object.freeze([...remotes.keys()]),
    messages: Object.freeze([...catalogues]),
    defaults,
  });
}

/** The page's sandbox settings (D105): a frozen snapshot. */
export function sandboxSettings(): Readonly<Sandbox> {
  return sandbox;
}

/** Called when the first engine starts: the sandbox, the remotes and where packages and frames come from no longer change. */
export function freezeSandbox(): void {
  frozen = true;
}

/** What `configure` set about frames and the index's integrity (D88): a frozen snapshot. */
export function frameSettings(): Readonly<{
  frames: FramesOption;
  frameDocument: FrameDocument | undefined;
  integrity: string | undefined;
  sources: readonly Readonly<Source>[];
}> {
  return Object.freeze({ frames: framesMode, frameDocument, integrity: indexIntegrity, sources });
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
