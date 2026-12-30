// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A language package's manifest, version 1 (docs/plan.md D2, approved by the
 * author 2026-11-30). `mkLanguage` writes it: the package's author writes
 * the source parts, the build adds every file's hash and sizes. The host
 * reads it before anything else of the package, to highlight, to label the
 * activation button with the download, and to show the outputs' tabs.
 *
 * Additive changes keep `manifest: 1`: a host ignores a key it does not know, and leaves out what
 * names a word it does not know, with only what depends on it (`readManifest`, D209).
 */
import {
  array,
  boolean,
  type Infer,
  is,
  type LeftOut,
  literal,
  number,
  object,
  oneOf,
  optional,
  packagePath,
  record,
  refine,
  type Result,
  type Schema,
  string,
  tuple,
  union,
} from "./schema.ts";
import { featureList, isLocaleTag, RUN_INPUT_LIMITS } from "./features.ts";
import { member } from "./freeze.ts";
import {
  filePath,
  isPageWord,
  outputDecl,
  outputId,
  ownKind,
  pathClash,
  VERDICTS_KIND,
} from "./outputs.ts";
import { arrangementProblem } from "./parts-check.ts";
import { MAX_NAMED, readKnown } from "./readable.ts";
import { TURNS } from "./turns.ts";

/**
 * The longest `license` of a manifest, in UTF-16 code units: room for the full SPDX expression of
 * a package that bundles many libraries.
 */
export const MAX_LICENSE_LENGTH: number = 1024;

export { packagePath };

/** A package's id, and every alias: what a code fence names. */
export const identifier = string({ pattern: /^[a-z][a-z0-9-]{0,63}$/ });

/**
 * The WebAssembly features a variant may need. Each has a probe in the core:
 * a module of a few dozen bytes that validates only where the feature is
 * (docs/plan.md D8).
 */
export const PROBES = [
  "gc",
  "exceptions",
  "exnref",
  "tail-calls",
  "jspi",
  "simd",
  "memory64",
  "multi-memory",
  "js-string",
] as const;
export type Probe = (typeof PROBES)[number];

/**
 * What a variant may need beyond WebAssembly's features (docs/plan.md D160): `threads`, workers
 * that share memory (`SharedArrayBuffer`, `Atomics.wait`), which only a cross-origin isolated
 * frame has. One list per kind of need: a WebAssembly feature is a probe, never a requirement.
 * The host judges each by feature, once, when the engine starts.
 */
export const REQUIREMENTS = ["threads"] as const;
export type Requirement = (typeof REQUIREMENTS)[number];

/** At most this many requirements a variant names (`requires`). */
export const MAX_REQUIRES = 8;

/** At most this many words a variant says it lacks (`lacks`). */
export const MAX_LACKS = 8;

/**
 * One of a variant's `lacks`: one line, drawn as text where the reader sees it. Something in it
 * is visible: not only spaces, format characters, combining marks, characters that draw nothing
 * (`Default_Ignorable_Code_Point`: U+3164 and the other fillers) or the blank Braille pattern
 * U+2800. No control character (NUL, CR, LF, U+0085), line or paragraph separator (U+2028,
 * U+2029), bidirectional embedding, override or isolate (U+202A to U+202E, U+2066 to U+2069), or
 * tag character (U+E0000 to U+E007F).
 */
const lackWord = string({
  minLength: 1,
  maxLength: 64,
  pattern: new RegExp(
    String.raw`^(?=.*[^\p{Z}\p{Cf}\p{M}\p{Default_Ignorable_Code_Point}\u2800])[^\p{Cc}\p{Zl}\p{Zp}${TURNS}\u{E0000}-\u{E007F}]+$`,
    "u",
  ),
});

/**
 * The frame policies (D6): `wasm` allows compiling WebAssembly, `eval`
 * also evaluating JavaScript (a toplevel compiled by js_of_ocaml, a
 * compiler's JavaScript output), `plain` neither (a worker of plain
 * JavaScript). A host never runs a variant whose policy it does not know.
 */
export const POLICIES = ["wasm", "eval", "plain"] as const;
export type Policy = (typeof POLICIES)[number];

/**
 * One piece of a file too large to serve whole (docs/protocol.md §1): its own
 * file in the package, with its own hash and sizes.
 */
export const partEntry = object({
  path: packagePath,
  /** sha256 of the part's stored bytes, hex. */
  hash: string({ pattern: /^[0-9a-f]{64}$/ }),
  bytes: number({ integer: true, minimum: 0 }),
  /** Its size compressed (brotli); of an encoded file's part, its own size. */
  compressed: number({ integer: true, minimum: 0 }),
});
export type PartEntry = Infer<typeof partEntry>;

/**
 * How a file's stored bytes are encoded (docs/protocol.md §1). A host
 * compresses only some content types, so `assemble` compresses the other files and
 * the host decodes them before handing them to a worker. `brotli` is a
 * stream by RFC 7932, whose window is 16 MiB at most, and only in a variant that
 * runs WebAssembly: that is what decodes it in a browser (D19).
 */
export const ENCODINGS = ["gzip", "brotli"] as const;
export type Encoding = (typeof ENCODINGS)[number];

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export const fileEntry = refine(
  object({
    path: packagePath,
    /**
     * sha256 of the whole file as stored, hex: the host checks it before
     * decoding and handing the file over.
     */
    hash: string({ pattern: /^[0-9a-f]{64}$/ }),
    /** The stored size, in bytes. */
    bytes: number({ integer: true, minimum: 0 }),
    /**
     * Its size compressed (brotli), what the reader's browser downloads. For
     * an encoded file it is `bytes`: the stored stream is the download.
     */
    compressed: number({ integer: true, minimum: 0 }),
    /**
     * Present when the stored bytes are an encoded stream: the host decodes
     * them and hands the worker the result under `path`. Then `hash`, `bytes`
     * and the parts' are the stream's, and `decoded` is the result's size.
     */
    encoding: optional(oneOf(ENCODINGS)),
    /** The size after decoding; present exactly when `encoding` is. */
    decoded: optional(number({ integer: true, minimum: 0 })),
    /**
     * Present when the file is stored as pieces: the host fetches these, in
     * order, instead of `path`, and joins them into the file. The file's own
     * `hash`, `bytes` and `compressed` are the whole's: `bytes` is the pieces'
     * sizes added up, and so is `compressed`.
     */
    parts: optional(array(partEntry, { maxItems: 1024 })),
    /**
     * The host fetches, checks and hands the file over when the worker first
     * asks for it, not at start (an interface pack a compiler reads on
     * demand; D189). A host that does not know `lazy` loads it at start.
     */
    lazy: optional(boolean()),
  }),
  (f) => {
    if ((f.encoding === undefined) !== (f.decoded === undefined))
      return "encoding and decoded go together";
    if (f.encoding !== undefined) {
      if (f.compressed !== f.bytes) return "an encoded file's compressed size is its bytes";
      if (f.parts?.some((p) => p.compressed !== p.bytes))
        return "an encoded file's parts' compressed sizes are their bytes";
    }
    if (f.parts === undefined) return undefined;
    if (f.parts.length === 0) return "parts is empty";
    const paths = f.parts.map((p) => p.path);
    if (new Set(paths).size !== paths.length) return "two parts share a path";
    if (paths.includes(f.path)) return "a part has the file's own path";
    if (sum(f.parts.map((p) => p.bytes)) !== f.bytes)
      return "the parts' bytes do not add up to bytes";
    if (sum(f.parts.map((p) => p.compressed)) !== f.compressed)
      return "the parts' compressed sizes do not add up to compressed";
    return undefined;
  },
);
export type FileEntry = Infer<typeof fileEntry>;

export const variant = refine(
  object({
    runtime: oneOf(["wasm", "js"] as const),
    /** The worker's script; one of `files`. */
    entry: packagePath,
    files: array(fileEntry, { maxItems: 4096, whole: true }),
    probes: optional(array(oneOf(PROBES), { whole: true })),
    /**
     * What the variant needs beyond its probes (D160): the host runs it only where each holds,
     * and takes the next variant elsewhere. Each requirement once, at most `MAX_REQUIRES`.
     */
    requires: optional(
      array(oneOf(REQUIREMENTS) as Schema<string>, {
        maxItems: MAX_REQUIRES,
        unique: true,
        whole: true,
      }),
    ),
    /**
     * What this variant lacks beside the ones before it, in the package's own short words ("one
     * core", "no Domain.spawn"; D160): a reader shown the variant is shown them as they are, as a
     * list. At most `MAX_LACKS`, each one line of at most 64, with something visible and no
     * control, line or paragraph separator, or bidirectional embedding, override or isolate.
     */
    lacks: optional(array(lackWord, { maxItems: MAX_LACKS })),
    policy: oneOf(POLICIES),
    /** A module worker (`type: "module"`), or classic. */
    module: optional(boolean()),
    /**
     * Features this variant uses (D84; `input`: it asks the reader for a line
     * while it runs, which a variant without it does not; `steps`, `checking`,
     * `inspect`, `viewRange`: it checks in steps, D95). The host picks
     * the variant by probes and requirements; the list says what the variant
     * does with the features the host names.
     */
    features: optional(featureList(16)),
  }),
  (v) => {
    if (!v.files.some((f) => f.path === v.entry))
      return `entry ${v.entry} is not among the variant's files`;
    const paths = v.files.flatMap((f) => [f.path, ...(f.parts ?? []).map((p) => p.path)]);
    if (new Set(paths).size !== paths.length) return "two files or parts share a path";
    if (v.files.some((f) => f.path === v.entry && f.parts))
      return `entry ${v.entry} is stored in parts; a worker's script must be whole`;
    if (v.files.some((f) => f.path === v.entry && f.encoding))
      return `entry ${v.entry} is encoded; a worker's script must be stored as it is`;
    if (
      (v.runtime !== "wasm" || v.policy === "plain") &&
      v.files.some((f) => f.encoding === "brotli")
    )
      return "a file is stored as brotli, which only a variant that runs WebAssembly may have";
    if (v.files.some((f) => f.path === v.entry && f.lazy))
      return `entry ${v.entry} is lazy; a worker's script must be there at the start`;
    return undefined;
  },
);
export type Variant = Infer<typeof variant>;

/**
 * What keeps the place of a variant this version cannot read (D209), since a site names variants by
 * their place: it has no file, and requires the words that this version does not know, the first
 * `MAX_NAMED` of them, so no host runs it. A requirement stands as it was written. Any other word
 * stands with the key it was under (`policy "wasm-gpu"`), which is a requirement in no version: a
 * later one may call a probe or a policy as this one calls a requirement. Never a variant of a
 * weaker policy.
 */
const unreadVariant = (left: readonly LeftOut[], given: unknown): Variant => {
  const features = member(given, "features");
  const requires = left.map(({ path, word }) => {
    const key = path.replace(/\[\d+\]/g, "");
    return key === "requires" ? word : `${key} ${JSON.stringify(word)}`;
  });
  return {
    runtime: "js",
    entry: "unread",
    files: [],
    policy: "plain",
    requires: [...new Set(requires)].slice(0, MAX_NAMED),
    ...(is(featureList(16), features) ? { features } : {}),
  };
};

export const SERVES = ["lsp", "outputs"] as const;

/**
 * A worker that also runs on a remote the site operates (docs/plan.md D71):
 * `build` is the sha256 (hex) of the worker's own entry in `remote.json`, the
 * file the remote holds for the package (docs/protocol.md §3.2). A package
 * without `remote` runs on a remote only if the site gives it a mode; its
 * browser variant then runs under Node, in the kit's world.
 */
export const remoteDecl = object({
  build: string({ pattern: /^[0-9a-f]{64}$/ }),
  /**
   * How long, in ms, a host waits for the remote's `welcome`, in place of its
   * default (30 s): an engine slow to start cold (a prover's libraries). The
   * time runs from when the host opens the socket, which it does with the ticket
   * in hand. It does not count a wait in the remote's queue, which the remote
   * ends itself. A variant in the browser has the host's own limit, which this
   * does not change. At most ten minutes, as an output's `timeoutMs`: a browser takes a timer past 2^31 ms
   * for one of none.
   */
  startMs: optional(number({ integer: true, minimum: 1000, maximum: 600_000 })),
  /**
   * The features the worker uses on the remote, as a variant's `features` (D84, D160): what a
   * worker with no browser variant declares, so that a page loads for it what a variant's list
   * loads. At most 16 names.
   */
  features: optional(featureList(16)),
});
export type RemoteDecl = Infer<typeof remoteDecl>;

export const workerDecl = refine(
  object({
    id: identifier,
    /** Which methods the router sends to this worker (D4). */
    serves: array(oneOf(SERVES), { some: true }),
    /**
     * In order of preference: the first whose requirements hold and whose probes pass is used
     * (D8, D160). Empty only with `remote`: a worker that runs nowhere but on a remote.
     */
    variants: array(variant, { maxItems: 8, standIn: unreadVariant }),
    remote: optional(remoteDecl),
  }),
  (w) =>
    w.variants.length > 0 || w.remote
      ? undefined
      : "a worker needs at least one variant or a remote",
);
export type WorkerDecl = Infer<typeof workerDecl>;

const sha256Field = string({ pattern: /^[0-9a-f]{64}$/ });

/**
 * The files of the project a reader downloads (D84): `main` names the file the
 * reader's code is saved as (default `main` and the first extension), and
 * each of `files` is a file of the package, saved under `path`.
 */
export const projectDecl = refine(
  object({
    main: optional(packagePath),
    files: optional(
      array(
        object({
          path: packagePath,
          /** A file of the package. */
          source: packagePath,
          /** sha256 of the source, hex: `assemble` writes it. */
          hash: optional(sha256Field),
        }),
        { maxItems: 256 },
      ),
    ),
  }),
  (p) => {
    const paths = (p.files ?? []).map((f) => f.path);
    return pathClash(p.main === undefined ? paths : [p.main, ...paths]);
  },
);
export type ProjectDecl = Infer<typeof projectDecl>;

/** An example's input: a file of the package. One without a hash may be written as its path alone. */
const inputFile = union([packagePath, object({ path: packagePath, hash: optional(sha256Field) })]);

/** At most this many outputs a package declares. */
const MAX_OUTPUTS = 32;

/** At most this many groups a package offers, and names one shows. */
export const MAX_GROUPS = 8;
export const MAX_SHOWS = 16;

/** What a group shows: an output, by its id, or a part of one (`tune.wave`). A later version may name more. */
const shownName = refine(
  string({ pattern: /^[a-z][a-z0-9-]{0,63}(\.[a-z][a-z0-9-]{0,63})?$/ }),
  () => undefined,
  { word: true },
);

/**
 * Outputs shown together under one name (D174), one below the other: what a page gets with one
 * element. In the playground's tabs a group stands in place of the outputs it shows whole
 * (`defaultTabs`), so a package declares one only where that is its best first view. One that shows a
 * part with a view alone is a tab for that view, before its output's. A host leaves out a group with a
 * key it does not know.
 */
export const outputGroup = object(
  {
    /** Shares the outputs' namespace: `output="<id>"` names one or the other. */
    id: outputId,
    title: string({ minLength: 1, maxLength: 64 }),
    /**
     * Ids of outputs, and names of parts with a view (`tune.wave`), which show again what is in the output, in the
     * order they are drawn.
     */
    shows: array(shownName, { maxItems: MAX_SHOWS, unique: true, whole: true }),
  },
  { strict: true },
);
export type OutputGroup = Infer<typeof outputGroup>;

const bracketPair = tuple([string({ maxLength: 8 }), string({ maxLength: 8 })]);

/** How the language is typed: what the editor's keys go by. All of it is plain text, and never a pattern. */
export const editorSyntax = object({
  comments: optional(
    object({ line: optional(string({ maxLength: 8 })), block: optional(bracketPair) }),
  ),
  /** What opens and what closes; absent, `()`, `[]` and `{}`. */
  brackets: optional(array(bracketPair)),
  /** The characters that close what they open; absent, `"`. */
  quotes: optional(array(string({ pattern: /^[^\sA-Za-z0-9_]$/ }), { maxItems: 8, unique: true })),
  /** The ends of a line after which the next is one unit further in, as after a bracket left open. */
  indentAfter: optional(
    array(string({ maxLength: 16, pattern: /^\S(.*\S)?$/ }), { maxItems: 32, unique: true }),
  ),
  indentUnit: optional(string({ pattern: /^( {1,8}|\t)$/ })),
  /**
   * Characters that belong to a word besides letters, digits and `_`
   * (Koka's `-'?`, OCaml's `'`): the word at the cursor, which
   * completion filters by, and word motions.
   */
  wordChars: optional(string({ maxLength: 16, pattern: /^[^\sA-Za-z0-9_]+$/ })),
  /** `false` for a text that nobody reads by its lines, or that has numbers of its own (D259); absent, `true`. */
  lineNumbers: optional(boolean()),
  /** `true` for a text of long lines, such as prose: they wrap unless the page or the reader says otherwise (D259). */
  wrap: optional(boolean()),
  /** The symbols that a reader types by a name (D260): `path` is a JSON file of the package (`abbreviationsFile`). */
  abbreviations: optional(
    object({
      path: packagePath,
      /** sha256 of the file, hex: `assemble` writes it, and the host checks it before use (D51). */
      hash: optional(sha256Field),
      /** What begins a name; absent, `\\`. */
      leader: optional(string({ pattern: /^[^\sA-Za-z0-9]$/ })),
    }),
  ),
});

/** What only an author hears of `editor`: a pair that is no bracket, and the field that is gone (D9). */
function editorProblem({ editor }: Manifest): string | undefined {
  if (!editor) return undefined;
  if ("module" in editor)
    return "editor.module is gone: the grammar colours, and brackets, quotes and indentAfter say how the language is typed";
  const quote = editor.brackets?.find(([open, close]) => open === close)?.[0];
  return quote === undefined
    ? undefined
    : `editor.brackets: ${quote} closes itself, so it is no bracket: list it in editor.quotes`;
}

/** A manifest without what only its author is told (`manifestSchema`): what a host reads one by. */
const written = refine(
  object({
    manifest: literal(1),
    id: identifier,
    name: string({ minLength: 1, maxLength: 64 }),
    version: string({ minLength: 1, maxLength: 64 }),
    description: optional(string({ maxLength: 500 })),
    /**
     * What `didOpen` says, and what the package's own code items may name;
     * default `id`. A package under another id stays the same language to its
     * server.
     */
    languageId: optional(identifier),
    /** More names in code fences; absent, none. */
    aliases: optional(array(identifier)),
    /** The endings of its files, with the dot. One ends a document's URI as it is, so it has only characters that a URI takes. */
    extensions: array(string({ pattern: /^\.[A-Za-z0-9_.+-]{1,16}$/ })),
    /** A TextMate grammar (D9), fetched by the page itself, before activation. */
    grammar: object({
      scopeName: string({ pattern: /^[A-Za-z0-9._-]+$/ }),
      path: packagePath,
      /** sha256 of the file, hex: the host checks it before use (D51). */
      hash: optional(string({ pattern: /^[0-9a-f]{64}$/ })),
      /**
       * The grammar with its patterns compiled to JavaScript regular expressions at build
       * time (`CompiledGrammar`, D121): a page reads the grammar from this file in place of
       * `path`, and needs no translator. `assemble` writes it where it gives the same tokens;
       * the host checks `hash` as for the grammar, and falls back to `path` and the translator
       * if the file is invalid. `grammar.hash` stays the hash of `path`, which the form names.
       */
      compiled: optional(
        object({
          path: packagePath,
          hash: optional(string({ pattern: /^[0-9a-f]{64}$/ })),
        }),
      ),
    }),
    editor: optional(editorSyntax),
    /** How the host builds the document the package sees (docs/protocol.md §4.2). */
    document: optional(
      object({
        /**
         * Text the host puts on a line of its own after a non-empty setup and
         * after a non-empty prelude (OCaml: `;;`), so the hidden parts are
         * closed phrases for the run and the language server alike.
         */
        terminator: optional(string({ minLength: 1, maxLength: 16, pattern: /^[^\r\n]+$/ })),
      }),
    ),
    /**
     * The runs and the language server read the files beside the code (docs/protocol.md §4.2,
     * D237). Absent, the language works on one file, and a page that gives it others says so to its author.
     */
    readsFiles: optional(boolean()),
    /**
     * The language server looks at what the outputs' options and parameters are set to (D265): a page tells it with
     * the document, and the document again when one changes. Absent, it is told none.
     */
    readsSettings: optional(boolean()),
    workers: array(workerDecl, { maxItems: 8 }),
    outputs: array(outputDecl, { maxItems: MAX_OUTPUTS }),
    /** Outputs that one name shows together (D174). */
    groups: optional(array(outputGroup, { maxItems: MAX_GROUPS })),
    examples: array(
      object({
        name: string({ minLength: 1, maxLength: 100 }),
        path: packagePath,
        /** sha256 of the code, hex: `assemble` writes it, and the host checks it before use (D51). */
        hash: optional(sha256Field),
        /**
         * What it prints, as `itemsToText` prints it (docs/protocol.md §5.3): one file for all that
         * Run gives, or a file for each output named, whatever its triggers. The kit compares.
         */
        expected: optional(union([packagePath, record(packagePath)])),
        /**
         * The status `run` answers with: `ok` unless the example shows an error (default `ok`).
         * The kit compares it whether or not the example names an expected text.
         */
        status: optional(oneOf(["ok", "error"] as const)),
        /**
         * The outputs of Run that end with `error` where the rest end with `ok`: a program that compiles and then
         * fails. A key beside `status`: an older host refuses a package whose `status` is no word.
         */
        fails: optional(array(string({ maxLength: 64 }), { maxItems: MAX_OUTPUTS })),
        /** Hidden parts for this example, as a playground gives its own: the kit composes them. */
        setup: optional(packagePath),
        prelude: optional(packagePath),
        tests: optional(packagePath),
        /** The files beside this example's code (D179): `path` as the code names it, `source` a file of the package. */
        files: optional(
          refine(array(object({ path: filePath, source: packagePath })), (files) =>
            pathClash(files.map((f) => f.path)),
          ),
        ),
        /**
         * The input and the arguments the example runs with, as a reader would give them: a file
         * of the package, and strings. The kit sends each to the outputs that take it. `assemble`
         * writes the input as `{ path, hash }` (`inputOf` reads both forms).
         */
        stdin: optional(inputFile),
        argv: optional(
          array(string({ maxLength: RUN_INPUT_LIMITS.argvItemBytes }), {
            maxItems: RUN_INPUT_LIMITS.argvItems,
          }),
        ),
        /**
         * sha256, hex, of the files that `setup`, `prelude`, `tests` and `files` name, by their path in the package:
         * `assemble` writes them. A page offers an example with such parts only if each has one (D263).
         */
        hashes: optional(record(sha256Field)),
      }),
    ),
    /** Output ids that are gone: a host drops snapshots stored under them. */
    retired: optional(array(string({ pattern: /^[a-z][a-z0-9-]{0,63}$/ }), { maxItems: 64 })),
    /** Custom renderers (D13): an item kind of the package's own, and the module that draws it. */
    renderers: optional(
      array(
        object({
          kind: ownKind,
          module: packagePath,
          /** `"wasm"`: the module compiles WebAssembly, so it is drawn in a frame that allows it (D273). */
          policy: optional(literal("wasm")),
          /** sha256 of the module, hex: the host checks it before use (D51). */
          hash: optional(string({ pattern: /^[0-9a-f]{64}$/ })),
        }),
      ),
    ),
    /** What a reader downloads as the project (D84). */
    project: optional(projectDecl),
    /**
     * Translated names and titles by locale (D84): `path` is a JSON file of
     * the package (`l10nFile`), which a page in that language fetches (D205).
     */
    l10n: optional(record(object({ path: packagePath, hash: optional(sha256Field) }))),
    /** SPDX expression for the package's contents; the frame credits it. */
    license: string({ minLength: 1, maxLength: MAX_LICENSE_LENGTH }),
  }),
  (m) => {
    const ids = m.workers.map((w) => w.id);
    if (new Set(ids).size !== ids.length) return "two workers share an id";
    if (m.workers.length === 0) return "a package needs at least one worker";
    if (m.workers.filter((w) => w.serves.includes("lsp")).length > 1)
      return "at most one worker serves lsp";
    if (m.outputs.length > 0 && !m.workers.some((w) => w.serves.includes("outputs")))
      return "outputs are declared, but no worker serves them";
    const outputs = m.outputs.map((o) => o.id);
    if (new Set(outputs).size !== outputs.length) return "two outputs share an id";
    const known = new Set(outputs);
    for (const gone of m.retired ?? [])
      if (known.has(gone)) return `output ${gone} is retired, but still declared`;
    for (const o of m.outputs)
      for (const old of o.replaces ?? [])
        if (known.has(old)) return `output ${o.id} replaces ${old}, which is still declared`;
    const locales = Object.keys(m.l10n ?? {});
    if (locales.length > 64) return "more than 64 l10n locales";
    const bad = locales.find((l) => !isLocaleTag(l));
    if (bad !== undefined) return `l10n: ${JSON.stringify(bad)} is not a language tag`;
    return undefined;
  },
);

export type Manifest = Infer<typeof written>;

/** The file an example's input is in, if it has one. */
export const inputOf = ({
  stdin,
}: Manifest["examples"][number]): { path: string; hash?: string } | undefined =>
  typeof stdin === "string" ? { path: stdin } : stdin;

/** The files of an example that a page fetches for what it has beside its code and its input (D263). */
export const partsOf = ({
  setup,
  prelude,
  tests,
  files = [],
}: Pick<Manifest["examples"][number], "setup" | "prelude" | "tests" | "files">): string[] =>
  [setup, prelude, tests, ...files.map(({ source }) => source)].filter(
    (path) => path !== undefined,
  );

/** The files a page itself fetches of a package that the manifest gives a hash (D51, D84). */
export function hashedFiles(manifest: Manifest): { path: string; hash: string }[] {
  const { grammar, editor, renderers = [], examples, project, l10n = {} } = manifest;
  return [
    grammar,
    ...(grammar.compiled ? [grammar.compiled] : []),
    ...(editor?.abbreviations ? [editor.abbreviations] : []),
    ...renderers.map(({ module, hash }) => ({ path: module, hash })),
    ...examples.flatMap((example) => [
      example,
      ...[inputOf(example) ?? []].flat(),
      ...Object.entries(example.hashes ?? {}).map(([path, hash]) => ({ path, hash })),
    ]),
    ...(project?.files ?? []).map(({ source, hash }) => ({ path: source, hash })),
    ...Object.values(l10n),
  ].flatMap(({ path, hash }) => (hash === undefined ? [] : [{ path, hash }]));
}

/**
 * A manifest as a host reads it (D209): what every page and remote reads before using a package. It
 * may be older than the package, so what names a word it does not know is left out with only what
 * depends on it (`readKnown`), as is an output, a part or a group with a page's word for its id
 * (`isPageWord`), and the rest is held to the schema. A group keeps the outputs and parts that are left, and an
 * output its name: a group of the same id is none (D174). A manifest of which nothing is left, or of a
 * later version, needs a newer Paidia, and the issue says so.
 */
export function readManifest(value: unknown): Result<Manifest> {
  const read = readKnown(written, value);
  if (!read.ok) return read;
  const named = <T extends { id: string }>(those: readonly T[]) =>
    those.filter(({ id }) => !isPageWord(id));
  const outputs = named(read.value.outputs).map((o) =>
    o.parts ? { ...o, parts: named(o.parts) } : o,
  );
  const names = new Set(
    outputs.flatMap(({ id, parts = [] }) => [id, ...parts.map((part) => `${id}.${part.id}`)]),
  );
  const groups =
    read.value.groups &&
    named(read.value.groups)
      .map((g) => ({ ...g, shows: g.shows.filter((name) => names.has(name)) }))
      .filter((g) => g.shows.length > 0 && !names.has(g.id));
  return { ok: true, value: { ...read.value, outputs, ...(groups && { groups }) } };
}

/**
 * Why the outputs that answer a page's tests (`tests`, D193) cannot: one that Check does not start, or
 * that gives no verdict. The first output is what a page shows first, so it is not one of them where
 * there is another.
 */
function testsProblem({ outputs }: Manifest): string | undefined {
  const tests = outputs.filter((o) => o.tests);
  for (const o of tests) {
    if (!o.triggers.includes("run"))
      return `output ${o.id} answers tests, which a press starts: add run to its triggers`;
    if (!o.kinds.includes(VERDICTS_KIND))
      return `output ${o.id} answers tests, but its kinds do not list ${VERDICTS_KIND}`;
  }
  return outputs[0]?.tests && tests.length < outputs.length
    ? `output ${outputs[0].id} answers a page's tests and is the first: a page shows the first output of a package first, with tests or without, so list another before it`
    : undefined;
}

/** An example with files beside its code, in a package that does not say it reads them (D237). */
function filesProblem({ examples, readsFiles }: Manifest): string | undefined {
  const example = readsFiles ? undefined : examples.find((e) => (e.files ?? []).length > 0);
  return (
    example &&
    `example ${example.name} has files beside its code: say \`readsFiles: true\` if the runs read them and the language server marks no code as wrong for using one`
  );
}

/** Two examples of one name where a page opens one of them by it: those with more than their code (D263). */
function namesProblem({ examples }: Manifest): string | undefined {
  const twice = examples.find(
    (example, i) =>
      (example.stdin !== undefined || example.argv?.length || partsOf(example).length > 0) &&
      examples.some(({ name }, j) => i !== j && name === example.name),
  );
  return (
    twice &&
    `two examples are named ${twice.name}: a page, its store and its links know one with files, hidden parts, tests, arguments or input by its name, so give each its own`
  );
}

/**
 * A manifest as a package must be written (D2): every word one that this version knows, and the
 * parts, groups and tests such that they hold together (`arrangementProblem`, D174, D193), files only
 * where they are read (D237), a name of its own for each example that is opened by it (D263), and `editor` without what is no part of it (D9).
 * `assemble`, the conformance kit and the build tools refuse a package against it, so that its author
 * hears of a misspelt word. Marked pure: no page checks a package so, and none downloads it.
 */
export const manifestSchema: Schema<Manifest> = /* @__PURE__ */ refine(
  written,
  (m) =>
    editorProblem(m) ??
    testsProblem(m) ??
    filesProblem(m) ??
    namesProblem(m) ??
    arrangementProblem(m),
);

/** What the reader would download for a variant, compressed. */
export const downloadSize = (v: Variant): number =>
  v.files.reduce((sum, f) => sum + f.compressed, 0);
