/**
 * What a page sets once (docs/plan.md D69): where its playgrounds are served.
 * A module of its own, so that setting it loads nothing else.
 *
 * `configure` takes the keys of one closed table, `SECTIONS`, and throws for any other (D134). A
 * section reads its value once, as a copy that inherits nothing, checks that copy and keeps it
 * frozen. A call sets all of its values or, when one is refused, none.
 *
 * At the first admitted start, before the engine's code loads (`freezeSandbox`, D141), what
 * decides where code runs and what it may reach stops changing: `sandbox`, `remotes`, `sources`,
 * `base`, `frames`, `frameDocument`, `integrity` (D105) and `variants` (D160: until then each engine
 * reads it anew). A later call may repeat a value, and it may make a switch stricter, as the switch says (D119: `stricter` of its `validate.ts`; the build must have
 * been given the stricter value too, else the next engine is a `sandbox-mismatch`), and `consent`
 * along `site`, `notice`, `ask`; any other change is `sandbox-frozen`.
 */
import type { Catalogue } from "../data/messages.ts";
import { type Defaults, PAGE_DEFAULTS, wrongDefaults } from "../data/defaults.ts";
import { type VariantOption, variantOption } from "../data/variant.ts";
import { PlaygroundError } from "../protocol/error.ts";
import { freeze, own } from "../protocol/freeze.ts";
import { type L10nFile, l10nSchema } from "../protocol/l10n.ts";
import type { Manifest } from "../protocol/manifest.ts";
import type { PageLimits } from "../protocol/remote.ts";
import {
  array,
  boolean,
  formatIssues,
  type Infer,
  type InferObject,
  is,
  type Issue,
  number,
  object,
  oneOf,
  type Optional,
  optional,
  record,
  refine,
  type Schema,
  string,
  unknown,
} from "../protocol/schema.ts";
import type { FrameKind } from "../sandbox/frame/policy.ts";
import {
  checkSwitches,
  onlySwitches,
  type SwitchOptions,
  type SwitchValues,
  stricterBy,
} from "../sandbox/rules.ts";
import { startReader } from "./reader.ts";

/**
 * Where playgrounds are served when nothing says (D69): beside the element's
 * module in a built directory (the build defines `__PAIDIA_BUILT__`), else
 * what the bundler's plugin says (`@paidia/core/vite` and `@paidia/astro` define `__PAIDIA_BASE__`),
 * else `/paidia/`; `configure({ base })` sets it for a page.
 */
declare const __PAIDIA_BUILT__: boolean | undefined;
declare const __PAIDIA_BASE__: string | undefined;

/**
 * CodeMirror extensions of the site (D124): given as they are, or as a lazy import of a module
 * whose default export or whose `extensions` are them. The editor resolves them.
 */
export type EditorExtensionsSource = readonly unknown[] | (() => Promise<unknown>);

/** Where a playground's engine runs, once its connection is made: what a `placement` condition reads. */
export interface Placement {
  /** A worker of the package runs on the site's remote, or would at the next start (D93, D125). */
  readonly remote: boolean;
  /** The variant of the package's workers this browser runs: 0 is the first, the one with every feature (D94). */
  readonly variant: number;
  /** The host features the package's first variants declare that this one lacks (`lackedFeatures`, D94). */
  readonly lacks: readonly string[];
}

/** What a playground declares, for a site feature's conditions (D124, D153): plain data, deep-frozen. */
export interface FeatureDeclarations {
  /** The package id or alias the playground asks for. */
  readonly language: string;
  /** The element's attributes by name (empty for a playground made in script). */
  readonly attributes: ReadonlyMap<string, string>;
  /**
   * The playground's options, its own keys, as plain data: no `element` (its attributes are
   * `attributes`), `cells` or `editorExtensions`; `autorun` as `{ hash }`; `dependsOn` as ids
   * (`null` for a model with none).
   */
  readonly options: Readonly<Record<string, unknown>>;
}

/**
 * When a site's feature loads by itself (D153): a built-in feature's three conditions, asked at the
 * same moments with the same facts; the first that holds loads it, and one that throws is said in
 * the console and not asked again. With none, the feature loads for a playground that names it in
 * its `features` option, or when something asks for it (`feature(name)`).
 */
export interface SiteFeatureWhen {
  /** On what the playground declares, from when it is made and after each `update()`. */
  option?(declarations: FeatureDeclarations): boolean;
  /** On the package's manifest, once the connection is made. */
  manifest?(manifest: Manifest, declarations: FeatureDeclarations): boolean;
  /** On where the engine runs, once the connection is made. */
  placement?(placement: Placement, declarations: FeatureDeclarations): boolean;
}

/** A site feature as `configure({ features })` takes it. */
export interface SiteFeatureOptions {
  when?: SiteFeatureWhen;
  load(): Promise<unknown>;
}

/** A site feature as the kernel holds it, checked and frozen. */
export interface SiteFeature {
  readonly id: string;
  readonly when: Readonly<SiteFeatureWhen>;
  readonly load: SiteFeatureOptions["load"];
}

/** What a site adds besides settings (D124), checked by `configure`. */
export interface SiteSettings {
  /** The features of every `configure({ features })`, in order; no id is there twice. */
  readonly features: readonly SiteFeature[];
  /** Each `configure({ editorExtensions })` value, in order. What a list holds is CodeMirror's to check. */
  readonly editorExtensions: readonly EditorExtensionsSource[];
}
/** What the kernel's entry exports is frozen: the getters stay, nothing can be added or replaced. */
export const siteSettings: SiteSettings = Object.freeze({
  get features() {
    return now.features;
  },
  get editorExtensions() {
    return now.editorExtensions;
  },
});

/** The frame documents a page may ask for: the worker policies, and the renderer frame (D13). */
export type { Defaults, FrameKind };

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
  /**
   * What gives the page the directory's files, in place of its own `fetch` (D251): it is called with a
   * file's URL below `base`, as `fetch` is, and answers with a `Response`. For files behind a login, in
   * a cache or in the page itself. Each file is held to its hash as any other is.
   */
  fetch?: (url: URL, init?: RequestInit) => Promise<Response>;
}

/** What gives the files of a source, in place of the page's `fetch` (D251). */
export type SourceFetch = NonNullable<Source["fetch"]>;

/** What `configure` takes: each key has its row in `SECTIONS`. */
export interface ConfigureOptions {
  base?: string | URL;
  /** The site's own texts by language, a few words or a whole catalogue, over the shipped ones (D204). */
  messages?: Record<string, Omit<Catalogue, "$lang">>;
  /**
   * The site's own titles for what a language package declares (D205): by the package's id or an
   * alias, then by language, in the shape of a package's `l10n` files. They lie over the package's
   * translations and its manifest, key by key, on a page in that language or in a region of it. A
   * later call adds to them. For the site's own packages alone.
   */
  titles?: Record<string, Record<string, L10nFile>>;
  /** The sandbox's settings (D105, D109): the switches' values, and `consent`. */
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
   * What a playground does where its own attributes do not say (D118, D228): each attribute that a site
   * may say for all, by its property (`editor`, `toolbar`, `readOnly`, `runTimeoutMs`). The attribute wins
   * over this, and this over the built-in value. A playground takes it when it loads: say it at once,
   * in the script that loads the elements. It may change after the first engine: these choose what a page
   * draws, keeps and asks for early, never where code runs or what it reaches.
   */
  defaults?: Defaults;
  /**
   * `false`: what the reader chose with the `keymap` and `wrap` controls, and in the tabs of a
   * `<paidia-tabs sync>`, is neither written to `localStorage` nor read from it (D191, D196). It then
   * holds for this page alone.
   */
  rememberSettings?: boolean;
  /** `true`: below an output that Run produced stands how long its run took (D191). */
  showRunTime?: boolean;
  /**
   * Which of a language's variants run (D160), by the package's id or an alias: `"auto"` (all of
   * them, the default), `"single"` (those that need no threads), `"threads"` (those that do), or
   * indices in its manifest, in its order. It only leaves variants out: one whose requirement does
   * not hold here (threads turned off, a host that sends no headers, foreign code) stays unmet. A
   * playground's own `variant` wins. A later call adds languages. It counts until the first
   * playground of the page runs, and a change after that is `sandbox-frozen`. An index the
   * package does not have, and a choice that leaves nothing, is one console warning.
   */
  variants?: Record<string, VariantOption>;
  /**
   * The site's own features (D124, D153), by id with a dot (`acme.grader`): `when` says which
   * playgrounds load one by themselves, with a built-in feature's conditions (`option`,
   * `manifest`, `placement`), and a playground's `features` option names more. `load()` imports
   * it (a lazy `import()` of a module whose default export, or whose `feature`, is the
   * `Feature`); that import, and its integrity, are the site's. Page code like the site's
   * script: it gets the feature host (`FeatureHost`) and nothing of the kernel, and cannot change
   * the sandbox. The feature interface is stable from 1.0.0, like the rest of the API (D117).
   */
  features?: Record<string, SiteFeatureOptions>;
  /**
   * CodeMirror extensions for every editor with CodeMirror (the `basic` and `full` rungs), as an
   * array or a lazy `() => import(...)` of a module whose default export or `extensions` are
   * them. They come after the editor's own, so its keys and marks keep their precedence. Needs a
   * bundler that gives the site and the framework one copy of `@codemirror/state` and `view`.
   */
  editorExtensions?: EditorExtensionsSource;
}

/**
 * The sandbox's settings (docs/plan.md D105). Only `configure({ sandbox })` in the
 * site's own script sets them: never an attribute, `data-pg-*`, a fence, `upgrade()`,
 * `embed.js`'s `data-*`, `index.json`, a manifest, a message, the URL or storage.
 * Each switch's key is documented and checked in its directory under `packages/sandbox/` (D119).
 */
export interface SandboxOptions extends SwitchOptions {
  /**
   * How the reader agrees to send code to a remote (D93, D109 row 22, D118). `"notice"` (the
   * default): the Run the framework draws reads "Run on {host}", and a press of it sends; any
   * other press asks in a notice. `"ask"`: every press asks first. Agreed once, for the playgrounds of a
   * language: the text of each goes there once the reader runs it or goes into its editor (D249).
   * `"site"`: the page consents for the reader, and every text goes. Foreign code always asks.
   */
  consent?: Consent;
}

/** The consents from the loosest to the strictest: the site consents, a notice, every press asks (D118, D119). */
const CONSENTS = ["site", "notice", "ask"] as const;
export type Consent = (typeof CONSENTS)[number];

/**
 * The sandbox as code outside the kernel gets it (`settings()`): how the reader consents, and no
 * switch's value. What a switch changes, the kernel does.
 */
export interface Sandbox {
  readonly consent: Consent;
}

/**
 * What `sandboxSettings()` returns: every key set. The kernel's own checks read a key by name; a
 * test lists the files that do (`switch-readers.test.ts`).
 */
export type KernelSandbox = Sandbox & SwitchValues & Readonly<Required<SwitchOptions>>;

/** The switches' values and the consent as one frozen object, which inherits nothing. */
const sandboxOf = (switches: SwitchValues, consent: Consent): KernelSandbox =>
  Object.freeze(own({ ...switches, consent })) as KernelSandbox;

/**
 * A remote the site operates (D93). Its URL comes from the site's own script only, and an
 * element, a manifest or a message never names it.
 */
export interface RemoteConfig {
  /**
   * `wss://run.example.org/`, or a path of the page's own origin that begins with `/`
   * (`/remote/`). As `new WebSocket()` does, it takes `https:` as `wss:` and `http:` as `ws:`; `ws:` only to a
   * loopback host (`localhost`, `127.0.0.1`, `[::1]`). No credentials, query or fragment. The page's
   * policy needs `connect-src` for it (`paidia headers --connect`).
   */
  url: string;
  /**
   * A ticket for each connection, from the site's own endpoint (`docs/protocol.md` §8.3): a path of
   * the page's own origin (`/ticket`) that answers a GET with the ticket alone, as text, or a function that
   * gets it. A path's answer may redirect within that origin, never to another. Without `ticket` a hello
   * carries none.
   */
  ticket?: string | (() => Promise<string>);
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
  /** The URL that answers with one, on the page's own origin, or the site's function. */
  readonly ticket: string | (() => Promise<string>) | undefined;
  readonly limits: Readonly<PageLimits> | undefined;
  readonly prefer: "local" | "remote";
  /** The roles it serves (D125); undefined: all. */
  readonly roles: readonly ("outputs" | "lsp")[] | undefined;
}

/**
 * What `configure` has set, as one frozen object: a call makes the next one and puts it here whole,
 * so what a caller holds stays as it was.
 */
interface State {
  readonly sandbox: KernelSandbox;
  readonly remotes: ReadonlyMap<string, RemoteSettings>;
  readonly sources: readonly Readonly<Source>[];
  readonly base: string | undefined;
  readonly frames: FramesOption;
  readonly frameDocument: FrameDocument | undefined;
  readonly integrity: string | undefined;
  readonly defaults: Readonly<Defaults>;
  readonly rememberSettings: boolean;
  readonly showRunTime: boolean;
  /** The variants each language may run, by the name the site gave; it inherits nothing. */
  readonly variants: Readonly<Record<string, VariantOption>>;
  /** The catalogues in the order given. The translation module registers the ones it has not seen. */
  readonly messages: readonly Readonly<Catalogue>[];
  /** What each call gave as `titles`, by package and language, in order. */
  readonly titles: readonly Readonly<NonNullable<ConfigureOptions["titles"]>>[];
  readonly features: readonly SiteFeature[];
  readonly editorExtensions: readonly EditorExtensionsSource[];
}

let now: State = Object.freeze({
  sandbox: sandboxOf(checkSwitches({}), "notice"),
  remotes: new Map<string, RemoteSettings>(),
  sources: Object.freeze([]),
  base: undefined,
  frames: "auto",
  frameDocument: undefined,
  integrity: undefined,
  defaults: Object.freeze(own({})),
  rememberSettings: true,
  showRunTime: false,
  variants: Object.freeze(own({})),
  messages: Object.freeze([]),
  titles: Object.freeze([]),
  features: Object.freeze([]),
  editorExtensions: Object.freeze([]),
});
let frozen = false;

// How a value is read: copied first, then the copy is checked and kept.

/**
 * A copy of the own keys of a plain object, each getter read once, that inherits nothing. Any
 * other object throws: the settings of a class's instance may be accessors of its prototype, and a
 * copy would leave them out without a word.
 */
function plainCopy(value: object, path: string): Record<string, unknown> {
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null)
    throw new TypeError(
      `${path}: expected a plain object ({ … }) of this page, not an instance of a class or an object of another window`,
    );
  return own(value as Record<string, unknown>);
}

/** A copy of plain data to its leaves (`plainCopy`). A `URL` becomes its text; a function stays. */
function snapshot(value: unknown, path: string): unknown {
  if (typeof value !== "object" || value === null) return value;
  if (value instanceof URL) return value.href;
  if (Array.isArray(value)) return Array.from(value, (item, i) => snapshot(item, `${path}[${i}]`));
  const own = plainCopy(value, path);
  for (const key of Object.keys(own)) own[key] = snapshot(own[key], `${path}.${key}`);
  return own;
}

/** `value`, a copy, frozen to its leaves; a `TypeError` that names what does not fit `schema`. */
function checked<T>(schema: Schema<T>, value: unknown, path: string): T {
  const issues: Issue[] = [];
  if (!schema.check(value, path, issues)) throw new TypeError(formatIssues(issues));
  return freeze(value as T);
}

/** The `read` of a section whose value is plain data that fits `schema`. */
const plain =
  <T>(schema: Schema<T>) =>
  (raw: unknown, path: string): T =>
    checked(schema, snapshot(raw, path), path);

// The schemas. Their errors are for the site's developer, in English.

/** An object of these keys alone: a misspelt one throws, and is not a setting lost in silence. */
const closed = <const S extends Parameters<typeof object>[0]>(
  shape: S,
  refused = (key: string) => `unknown key ${JSON.stringify(key)}`,
): Schema<InferObject<S>> =>
  refine(object(shape), (own) => {
    const other = Object.keys(own).find((key) => !Object.hasOwn(shape, key));
    return other === undefined ? undefined : refused(other);
  });

/**
 * The optional setting `name`, its error in words of its own: the name, then `words` of the value,
 * at the path of the object that holds it.
 */
const setting = <T>(
  name: string,
  schema: Schema<T>,
  words: (value: string | undefined) => string,
): Optional<T> =>
  optional({
    ...schema,
    check(value, path, issues) {
      if (is(schema, value)) return true;
      const holder = path.slice(0, -name.length - 1);
      issues.push({ path: holder, message: `${name} ${words(JSON.stringify(value))}` });
      return false;
    },
  });

const func = <F extends (...args: never[]) => unknown>(expected: string): Schema<F> =>
  refine(unknown(), (value) =>
    typeof value === "function" ? undefined : `expected ${expected}`,
  ) as Schema<F>;

const defaultsSchema = freeze(
  refine(record(unknown()), (given) => wrongDefaults(given, PAGE_DEFAULTS)) as Schema<Defaults>,
);

/** The hashes a browser checks by, with the whole digest of each and the options after it. */
const HASH = /^sha(256-[\w+/-]{43}=?|384-[\w+/-]{64}|512-[\w+/-]{86}(?:==)?)(?:\?.*)?$/i;

/**
 * The hashes of a Subresource Integrity value in the one spelling every browser checks: lower case,
 * a space between two, no options. Chromium and Firefox check nothing for `SHA384-…`, nor Firefox
 * for hashes with a form feed beside them. Undefined without a whole hash, or with a part of one:
 * a browser checks nothing for the first and refuses every file for the second. As in a browser,
 * a word of any other algorithm does not count.
 */
function hashesOf(value: string): string | undefined {
  const words = value.split(/[\t\n\f\r ]+/).filter((word) => /^sha(256|384|512)-/i.test(word));
  const hashes = words.flatMap((word) => HASH.exec(word)?.[1] ?? []);
  if (words.length === 0 || hashes.length < words.length) return undefined;
  return hashes.map((hash) => `sha${hash}`).join(" ");
}

/** A pin as the site wrote it, in that spelling; a text that is none stays, for the schema to name. */
const spelled = (value: unknown): unknown =>
  typeof value === "string" ? (hashesOf(value) ?? value) : value;

const integritySchema = freeze(
  refine(string(), (value) =>
    hashesOf(value) !== undefined
      ? undefined
      : `${JSON.stringify(value)} is no Subresource Integrity value of whole sha256, sha384 or sha512 hashes, like "sha384-…" (\`paidia site\` prints it)`,
  ),
);
const sourcesSchema = freeze(
  array(
    closed({
      base: string(),
      integrity: optional(integritySchema),
      fetch: optional(func<SourceFetch>("a function that gives a file as fetch does")),
    }),
  ),
);

/** The names a remote may have; `off` is the attribute's own word. */
const REMOTE_NAME = /^(?!off$)[a-z][a-z0-9-]{0,31}$/;
const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\]|[a-z0-9-]+\.localhost)$/;

/** A limit a page may ask for, and the least it may be. */
const limit = (name: string, least: number) =>
  setting(
    `limits.${name}`,
    number({ integer: true, minimum: least }),
    (v) => `is ${v}: a whole number, ${least} or more`,
  );

/**
 * What a setting's path is read against: the page's origin as its address says it, and never
 * `document.baseURI`, which a `<base>` in the page's markup moves. The path begins with `/`, so that the page's
 * own path, which a link to the page may choose, has no part in the result. A server that renders the page
 * has no address, and opens no remote: a name that no host has stands for it.
 */
const pageOrigin = (): string => globalThis.location?.origin ?? "https://page.invalid";

/** The address of a remote as a WebSocket takes it. Throws for what is no URL. */
function addressOf(given: string): URL {
  const url = given.startsWith("/") ? new URL(given, pageOrigin()) : new URL(given);
  url.protocol = url.protocol.replace(/^http/, "ws");
  return url;
}

/** What is wrong with the address of a remote, if anything. */
function addressProblem(address: string | undefined): string | undefined {
  let url: URL;
  try {
    url = addressOf(String(address));
  } catch {
    return `url ${JSON.stringify(address)} is not a URL, nor a path of this site that begins with "/"`;
  }
  if (url.protocol !== "wss:" && !(url.protocol === "ws:" && LOOPBACK.test(url.hostname)))
    return `url must be wss://, or ws:// to a loopback host: ${url.protocol}//${url.host}`;
  if (url.username !== "" || url.password !== "" || url.search !== "" || url.hash !== "")
    return "url holds credentials, a query or a fragment: a ticket goes in the hello, never in a URL";
  return undefined;
}

/** Whether `path` is one of the page's own origin: `//host/` begins with `/` too, and is of another. */
function isOwnPath(path: string): boolean {
  if (!path.startsWith("/") || !URL.canParse(path, pageOrigin())) return false;
  return new URL(path, pageOrigin()).origin === pageOrigin();
}

const ticketSchema = refine(unknown(), (value) =>
  typeof value === "function" || (typeof value === "string" && isOwnPath(value))
    ? undefined
    : "expected a path or a function",
) as Schema<string | (() => Promise<string>)>;

const remoteSchema = freeze(
  refine(
    closed({
      url: setting("url", string(), (v) => `${v} is not a URL`),
      ticket: setting(
        "ticket",
        ticketSchema,
        // Not the value: it may be a ticket.
        () =>
          'is a path of this site that answers with the ticket, like "/ticket", or a function that returns the ticket',
      ),
      limits: optional(
        closed(
          {
            memoryMiB: limit("memoryMiB", 16),
            cpuSeconds: limit("cpuSeconds", 1),
            wallSeconds: limit("wallSeconds", 1),
            idleSeconds: limit("idleSeconds", 1),
          },
          (key) => `limits.${key} is not a limit a page may ask for`,
        ),
      ),
      prefer: setting(
        "prefer",
        oneOf(["local", "remote"]),
        (v) => `${v} must be "local" or "remote"`,
      ),
      roles: setting(
        "roles",
        refine(array(oneOf(["outputs", "lsp"])), (roles) =>
          roles.length > 0 && new Set(roles).size === roles.length ? undefined : "each once",
        ),
        (v) => `${v} must be a list of "outputs" and "lsp", each once`,
      ),
    }),
    (remote) => addressProblem(remote.url),
  ),
);
const remotesSchema = freeze(
  refine(record(remoteSchema), (remotes) => {
    const bad = Object.keys(remotes).find((name) => !REMOTE_NAME.test(name));
    return bad === undefined
      ? undefined
      : `${bad}: a remote's name is lowercase letters, digits and hyphens, from a letter, 32 at most, and not "off"`;
  }),
);

/** A checked remote as the kernel holds it. */
function remoteOf(name: string, given: Infer<typeof remoteSchema>): RemoteSettings {
  const { ticket } = given;
  const url = addressOf(String(given.url));
  return Object.freeze({
    name,
    url: url.href,
    host: url.host,
    ticket: typeof ticket === "string" ? new URL(ticket, pageOrigin()).href : ticket,
    limits: given.limits,
    prefer: given.prefer ?? (given.roles === undefined ? "local" : "remote"),
    roles: given.roles,
  });
}

const baseSchema = freeze(string());
const framesSchema = freeze(string());
const frameDocumentSchema = freeze(
  func<FrameDocument>("a function that gives the text of a frame document"),
);
const messagesSchema = freeze(record(record(string())));
const titlesSchema = freeze(record(record(l10nSchema(true))));
const variantsSchema = freeze(record(variantOption));

/** An id with a dot, so no built-in's is taken; `paidia.` is the framework's. */
const FEATURE_ID = /^(?!paidia\.)[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/;
/** A site feature with no `when`: it loads when it is named or asked for. */
const NO_CONDITIONS: Readonly<SiteFeatureWhen> = Object.freeze(own({}));
const condition = <F extends (...args: never[]) => unknown>(name: string) =>
  optional(func<F>(`a function: ${name}, true or false`));
const featuresSchema = freeze(
  refine(
    record(
      closed({
        when: optional(
          closed({
            option: condition<NonNullable<SiteFeatureWhen["option"]>>("option(declarations)"),
            manifest: condition<NonNullable<SiteFeatureWhen["manifest"]>>(
              "manifest(manifest, declarations)",
            ),
            placement: condition<NonNullable<SiteFeatureWhen["placement"]>>(
              "placement(placement, declarations)",
            ),
          }),
        ),
        load: func<SiteFeatureOptions["load"]>("a function: a lazy import of the feature"),
      }),
    ),
    (features) => {
      const bad = Object.keys(features).find((id) => !FEATURE_ID.test(id));
      return bad === undefined
        ? undefined
        : `${JSON.stringify(bad)} needs a dot, like "acme.grader": built-in names have none`;
    },
  ),
);
const editorExtensionsSchema = freeze(
  func<() => Promise<unknown>>(
    "an array of CodeMirror extensions, or a function that imports a module of them",
  ),
);

/** One key of `configure`. */
interface Section<T> {
  /**
   * What the site gave, read once, checked and frozen, or a `TypeError`. `path` names the value in
   * the error; `before` is what earlier calls set.
   */
  read(raw: unknown, path: string, before: State): T;
  /** What the value changes in `next`, which has the changes of the rows above it. */
  apply(value: T, next: State, before: State): Partial<State>;
}
const section = <T>(read: Section<T>["read"], apply: Section<T>["apply"]): Section<T> =>
  Object.freeze({ read, apply });

/**
 * The keys of `configure`, all of them: any other throws. The table is complete as written, and
 * nothing adds to it at run time, so no code can take or widen a key (D134). The rows apply in
 * this order.
 */
export const SECTIONS: Readonly<Record<keyof ConfigureOptions, Section<unknown>>> = Object.freeze({
  sandbox: section(
    (raw, path, before) => {
      const call = `${path}: `;
      const own = onlySwitches(snapshot(raw, path), call, "consent");
      const { consent = before.sandbox.consent } = own;
      if (!CONSENTS.includes(consent as Consent))
        throw new TypeError(
          `${call}consent ${JSON.stringify(consent)} must be "notice", "ask" or "site"`,
        );
      return sandboxOf(checkSwitches(own, before.sandbox, call), consent as Consent);
    },
    (sandbox) => ({ sandbox }),
  ),
  remotes: section(
    (raw, path) =>
      new Map(
        Object.entries(plain(remotesSchema)(raw, path)).map(([name, r]) => [
          name,
          remoteOf(name, r),
        ]),
      ),
    (remotes) => ({ remotes }),
  ),
  remote: section(
    (raw, path) => remoteOf("default", plain(remoteSchema)(raw, path)),
    (remote, next, before) => {
      // Beside `remotes` of the same call it is one more of them; alone it is the site's only one.
      const others = next.remotes === before.remotes ? [] : next.remotes;
      const remotes = new Map(others);
      if (remotes.has("default"))
        throw new TypeError(
          'configure({ remote }): "default" is also in remotes: use one of the two forms',
        );
      return { remotes: remotes.set("default", remote) };
    },
  ),
  sources: section(
    (raw, path) => {
      const given = snapshot(raw, path);
      const source = (item: unknown): unknown => {
        if (typeof item === "string") return own({ base: item });
        if (typeof item !== "object" || item === null || !("integrity" in item)) return item;
        return own({ ...item, integrity: spelled(item.integrity) });
      };
      return checked(sourcesSchema, Array.isArray(given) ? given.map(source) : given, path);
    },
    (sources) => {
      // Not `sources[0]`: of an empty list that is what another script put on `Object.prototype`.
      const [first] = sources;
      return { sources, ...(first ? { base: first.base } : {}) };
    },
  ),
  // After `sources`, whose first is the base of a call that gives none.
  base: section(plain(baseSchema), (base) => ({ base })),
  frames: section(plain(framesSchema), (frames) => ({ frames })),
  frameDocument: section(plain(frameDocumentSchema), (frameDocument) => ({ frameDocument })),
  integrity: section(
    (raw, path) => checked(integritySchema, spelled(raw), path),
    (integrity) => ({ integrity }),
  ),
  defaults: section(plain(defaultsSchema), (given, next) => {
    const set = Object.entries(given).filter(([, value]) => value !== undefined);
    return {
      defaults: Object.freeze(own({ ...next.defaults, ...Object.fromEntries(set) })),
    };
  }),
  rememberSettings: section(plain(boolean()), (rememberSettings) => ({ rememberSettings })),
  showRunTime: section(plain(boolean()), (showRunTime) => ({ showRunTime })),
  variants: section(plain(variantsSchema), (given, next) => ({
    variants: Object.freeze(own({ ...next.variants, ...given })),
  })),
  messages: section(plain(messagesSchema), (given, next) => {
    const catalogues = Object.entries(given).map(([$lang, texts]) =>
      Object.freeze(own({ ...texts, $lang })),
    );
    return { messages: Object.freeze([...next.messages, ...catalogues]) };
  }),
  titles: section(plain(titlesSchema), (given, next) => ({
    titles: Object.freeze([...next.titles, given]),
  })),
  features: section(
    (raw, path, before) =>
      Object.entries(plain(featuresSchema)(raw, path)).flatMap(([id, given]) => {
        const when: Readonly<SiteFeatureWhen> = given.when ?? NO_CONDITIONS;
        const known = before.features.find((feature) => feature.id === id);
        if (known === undefined) return [Object.freeze({ id, when, load: given.load })];
        // The same functions are a repeat, as of any other setting.
        const same =
          known.load === given.load &&
          known.when.option === when.option &&
          known.when.manifest === when.manifest &&
          known.when.placement === when.placement;
        if (same) return [];
        throw new TypeError(
          `${path}: ${JSON.stringify(id)} is registered already, with other functions (a module that runs twice makes new ones)`,
        );
      }),
    (features, next) => ({ features: Object.freeze([...next.features, ...features]) }),
  ),
  editorExtensions: section(
    (raw, path) => {
      // Only the list is copied and frozen: what it holds is CodeMirror's own.
      if (Array.isArray(raw)) return Object.freeze(Array.from<unknown>(raw));
      return checked(editorExtensionsSchema, raw, path);
    },
    (given, next) => ({ editorExtensions: Object.freeze([...next.editorExtensions, given]) }),
  ),
});

/**
 * Sets what a page needs once: the default base of its playgrounds, message
 * catalogues by language tag (`{ de: { run: "Ausführen" } }`, D81), and where
 * frame documents come from (D88): `frames`, with `frameDocument`, the source of
 * an inline frame's document (`embed.js` and `defineFrom` set it), and `integrity`,
 * the Subresource Integrity value `index.json` must match.
 *
 * Throws, and sets nothing, for a wrong value and for a key that is not in `SECTIONS`.
 */
export function configure(given: ConfigureOptions): void {
  startReader();
  if (typeof given !== "object" || given === null || Array.isArray(given))
    throw new TypeError("configure(): expected a plain object ({ … }) of settings");
  const own = plainCopy(given, "configure()");
  for (const key of Object.keys(own))
    if (!Object.hasOwn(SECTIONS, key))
      throw new TypeError(
        `configure(): unknown key ${JSON.stringify(key)}: the keys are ${Object.keys(SECTIONS).join(", ")}`,
      );
  const values = Object.entries(SECTIONS).flatMap(([key, row]) =>
    own[key] === undefined
      ? []
      : [{ row, value: row.read(own[key], `configure({ ${key} })`, now) }],
  );
  let next = now;
  for (const { row, value } of values) next = { ...next, ...row.apply(value, next, now) };
  if (frozen) checkFrozen(next, now);
  checkIntegrity(next);
  now = Object.freeze(next);
  for (const listener of [...listeners])
    try {
      listener();
    } catch (error) {
      globalThis.reportError?.(error);
    }
}

/** Who hears of each `configure()`. */
const listeners = new Set<() => void>();

/**
 * Calls `listener` after each `configure()` that did not throw, until the function it returns is
 * called: what a playground shows by the page's settings (the size Run names, D160) follows them.
 */
export function onConfigure(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

const sameRemote = (a: RemoteSettings, b: RemoteSettings | undefined): boolean =>
  b !== undefined &&
  a.url === b.url &&
  a.prefer === b.prefer &&
  JSON.stringify(a.roles) === JSON.stringify(b.roles) &&
  a.ticket === b.ticket &&
  JSON.stringify(a.limits) === JSON.stringify(b.limits);

/** Whether `next` is `current` or stricter, in every switch and in `consent`. */
export const asStrict = (next: KernelSandbox, current: KernelSandbox): boolean =>
  stricterBy(next, current) && CONSENTS.indexOf(next.consent) >= CONSENTS.indexOf(current.consent);

/** After the first engine: where code runs and what it reaches is the same or stricter, else `sandbox-frozen`. */
function checkFrozen(next: State, before: State): void {
  const refuse = (what: string): never => {
    throw new PlaygroundError("sandbox-frozen", what);
  };
  if (!asStrict(next.sandbox, before.sandbox))
    refuse(
      "configure({ sandbox }) widened or changed a setting after the first engine started: set it once, before any playground runs (a later call may only make a switch stricter)",
    );
  const changed = Object.entries({
    sources:
      JSON.stringify(next.sources) !== JSON.stringify(before.sources) ||
      next.sources.some((source, i) => source.fetch !== before.sources[i]?.fetch),
    base: next.base !== before.base,
    frames: next.frames !== before.frames,
    frameDocument: next.frameDocument !== before.frameDocument,
    integrity: next.integrity !== before.integrity,
    variants: JSON.stringify(next.variants) !== JSON.stringify(before.variants),
  }).flatMap(([key, differs]) => (differs ? [key] : []));
  if (changed.length > 0)
    refuse(
      `configure({ ${changed.join(", ")} }) changed after the first engine started: set it once, before any playground runs`,
    );
  if (
    next.remotes.size !== before.remotes.size ||
    [...next.remotes].some(([name, remote]) => !sameRemote(remote, before.remotes.get(name)))
  )
    refuse(
      "configure({ remotes }) changed after the first engine started: name the site's remotes once, before any playground runs",
    );
}

/** The directories that the console was told of. */
const told = new Set<string>();

/**
 * A directory on another loopback host needs no pin while the page is on one itself. Said once, in the
 * words a page on another host fails with: it works here, and would not start there.
 */
function passesHere(url: URL, page: URL, refusal: string): boolean {
  if (!LOOPBACK.test(url.hostname) || !LOOPBACK.test(page.hostname)) return false;
  if (!told.has(refusal)) {
    told.add(refusal);
    console.warn(
      `paidia: this works only because the page and the directory are on this machine; on any other host the page fails with "integrity-required": ${refusal}`,
    );
  }
  return true;
}

/**
 * A package source on another origin than the page needs an `integrity` pin (D109 row 19, D115):
 * a swapped package shows false output, reads its engine's other documents and, with `network`,
 * sends them. The page's own origin needs none, and a loopback source needs none when the page
 * itself is on a loopback host (development). `paidia site` prints the hash.
 */
function checkIntegrity({ sources, base, integrity }: State): void {
  const here = globalThis.location?.href;
  if (here === undefined) return;
  const page = new URL(here);
  const isListed = (directory: string) =>
    sources.some((source) => directoryOf(source.base) === directory);
  // A `base` beside the sources is one more directory, unless it is one of them.
  const all =
    base === undefined || isListed(directoryOf(base)) ? sources : [...sources, { base, integrity }];
  for (const source of all) {
    if (source.integrity !== undefined) continue;
    let url: URL;
    try {
      url = new URL(source.base, here);
    } catch {
      continue;
    }
    if (url.origin === page.origin) continue;
    const refusal = `the package source ${source.base} is on another origin and has no integrity pin: its index.json is not checked against a hash. Give the source an integrity (\`paidia site\` prints it)`;
    if (!passesHere(url, page, refusal)) throw new PlaygroundError("integrity-required", refusal);
  }
}

/**
 * Why the default base is read for nothing, if it is (D109 row 19): under the loader (`embed.js`,
 * `defineFrom()`, which give `frameDocument`), with neither `base` nor `sources`, it is the
 * elements' own directory; on another origin than the page its `index.json` has no pin unless
 * `configure({ integrity })` gives one, though the elements had one. Without the loader that
 * origin supplies the page's code already.
 */
export function unpinnedDefault(): string | undefined {
  const here = globalThis.location?.href;
  const { base, integrity, frameDocument } = now;
  if (base !== undefined || integrity !== undefined || frameDocument === undefined || !here) return;
  const page = new URL(here);
  const url = new URL(defaultBase(), here);
  if (url.origin === page.origin) return;
  const refusal = `the elements' own directory ${directoryOf(url)} is on another origin and has no integrity pin, so the page reads no packages from it: name the languages' directories with data-sources or configure({ sources }), each with its integrity, or pin this one with configure({ integrity })`;
  return passesHere(url, page, refusal) ? undefined : refusal;
}

/** The directory `base` names, as the URL its `index.json` is resolved against. */
export function directoryOf(base: string | URL): string {
  try {
    return new URL(".", new URL("index.json", new URL(base, globalThis.location?.href))).href;
  } catch {
    return String(base);
  }
}

/**
 * What the `index.json` of a directory is fetched with: the pin of the source that names the
 * directory, else `configure({ integrity })`. That one is the default base's, so another
 * directory that `sources` lists without a pin has none.
 */
export function pinOf(base: string | URL): string | undefined {
  const directory = directoryOf(base);
  const listed = now.sources.filter((source) => directoryOf(source.base) === directory);
  const own = listed.find((source) => source.integrity !== undefined);
  if (own !== undefined) return own.integrity;
  return listed.length === 0 || directory === directoryOf(defaultBase())
    ? now.integrity
    : undefined;
}

/** What gives the files of the directory (D251): the function of the source that names it, else none. */
export function fetchOf(base: string | URL): SourceFetch | undefined {
  const directory = directoryOf(base);
  return now.sources.find(
    (source) => source.fetch !== undefined && directoryOf(source.base) === directory,
  )?.fetch;
}

/** How a file of the directory is asked for (`Asked` in `fetched.ts`): what gives it, and whether it needs a hash. */
export const askedOf = (
  base: string | URL,
): { readonly pinned: boolean; readonly get: SourceFetch | undefined } => ({
  pinned: pinOf(base) !== undefined,
  get: fetchOf(base),
});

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
  const found = now.remotes.get(name ?? "default");
  if (found) return { kind: "use", remote: found };
  return name === undefined ? { kind: "none" } : { kind: "unknown", name };
}

/** A playground's own `variant` (D160), checked: a `TypeError`. */
export const checkVariant = (given: unknown): VariantOption =>
  plain(variantOption)(given, "variant");

/**
 * What `configure({ variants })` says of a package now, by its id, else by an alias, and the name
 * it was given by (D160). It may change until the first admitted start.
 */
export function siteVariants({
  id,
  aliases = [],
}: Pick<Manifest, "id" | "aliases">): { name: string; option: VariantOption } | undefined {
  for (const name of [id, ...aliases]) {
    const option = now.variants[name];
    if (option !== undefined) return { name, option };
  }
  return undefined;
}

/** What `configure({ titles })` says of a package, by its id or an alias (D205): the later call first. */
export const siteTitles = ({
  id,
  aliases = [],
}: Pick<Manifest, "id" | "aliases">): (readonly [lang: string, titles: L10nFile])[] =>
  [...now.titles]
    .reverse()
    .flatMap((given) => [id, ...aliases].flatMap((name) => Object.entries(given[name] ?? {})));

/** What the page set (D105, D111): a frozen snapshot, never the live values. */
export interface Settings {
  /** The default base of its playgrounds. */
  readonly base: string;
  readonly sandbox: Sandbox;
  /** The names of the site's remotes (D93); what they point at stays in the kernel. */
  readonly remotes: readonly string[];
  /** The message catalogues `configure({ messages })` gave, in order (D81). */
  readonly messages: readonly Readonly<Catalogue>[];
  /** What an element does when the page does not say (D118). */
  readonly defaults: Readonly<Defaults>;
  /** The reader's settings are kept in `localStorage` (D191). */
  readonly rememberSettings: boolean;
  /** How long a run took stands below its output (D191). */
  readonly showRunTime: boolean;
}

/** What the page set, as a frozen snapshot: a later `configure` changes the next one, not this. */
export function settings(): Settings {
  return Object.freeze({
    base: defaultBase(),
    sandbox: Object.freeze({ consent: now.sandbox.consent }),
    remotes: Object.freeze([...now.remotes.keys()]),
    messages: now.messages,
    defaults: now.defaults,
    rememberSettings: now.rememberSettings,
    showRunTime: now.showRunTime,
  });
}

/** The page's sandbox settings (D105), for the kernel alone: a frozen snapshot. */
export function sandboxSettings(): KernelSandbox {
  return now.sandbox;
}

/** Called at the first admitted start, before the engine's code loads: the sandbox, the remotes and where packages and frames come from no longer change. */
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
  const { frames, frameDocument, integrity, sources } = now;
  return Object.freeze({ frames, frameDocument, integrity, sources });
}

/** The default base: configured, else beside the built element, else the bundler's plugin's, else `/paidia/`. */
export function defaultBase(): string {
  if (now.base !== undefined) return now.base;
  if (typeof __PAIDIA_BUILT__ !== "undefined" && __PAIDIA_BUILT__) return builtBase();
  // A page's element with this id would be the global of that name, and is no string.
  if (typeof __PAIDIA_BASE__ === "string") return __PAIDIA_BASE__;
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
