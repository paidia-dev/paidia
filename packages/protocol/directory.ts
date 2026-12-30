// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `index.json` of a built playgrounds directory, version 2 (docs/plan.md
 * D68): all a host needs to find a package, its frame and its files. Every
 * URL in it is relative to `index.json` itself, so the build has no base.
 *
 * `remote` (the whole directory) and a package's `remote` mode are reserved
 * for engines that run on a server the site operates (D71): a validator
 * accepts and ignores them, so a directory built for that still loads here.
 *
 * `blobs`, a package's `path` and the `path` of a catalogue or of a file of titles must
 * stay inside the directory (`directoryPath`): a page resolves them against `index.json`, and an
 * absolute URL or a `..` would fetch another directory's files (D51). `frames`
 * are read only from the elements' own directory, never from a package's
 * (D68), so their shape here is a string.
 */
import {
  array,
  formatIssues,
  type Infer,
  literal,
  number,
  object,
  oneOf,
  optional,
  record,
  string,
  union,
  unknown,
  validate,
} from "./schema.ts";

/**
 * A path inside the directory of `index.json`: relative, forward slashes, no `.` or `..`
 * segment, no scheme, query or escape; a directory may end in `/`.
 */
export const directoryPath = string({
  pattern: /^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))[A-Za-z0-9._@+-]+(?:\/[A-Za-z0-9._@+-]+)*\/?$/,
  maxLength: 512,
});

/** Files by language tag, each with its sha256. */
const listedFiles = record(object({ path: directoryPath, hash: string({ minLength: 1 }) }));

export const indexPackage = object({
  id: string({ minLength: 1 }),
  name: string({ minLength: 1 }),
  aliases: array(string()),
  /** The package's directory (manifest, grammar, renderers, examples). */
  path: directoryPath,
  /** The sha256 (hex) of the package's `manifest.json`: a page that has the index checked can check the manifest. */
  hash: optional(string({ minLength: 64, maxLength: 64 })),
  // The manifest's `MAX_LICENSE_LENGTH`, written out: this module imports only `schema.ts`, so the
  // index's chunk holds no manifest code. A test holds the two equal.
  license: string({ minLength: 1, maxLength: 1024 }),
  /**
   * The package's titles in other languages with the site's own over them (D205), by language tag,
   * when `paidia site --titles` made the directory: the files that a page reads in place of the
   * manifest's `l10n`.
   */
  l10n: optional(listedFiles),
  outputs: array(
    object({
      id: string({ minLength: 1 }),
      title: string(),
      triggers: array(string()),
    }),
  ),
  /** What a reader downloads, per way the engine may run, in the order it tries them. */
  variants: array(
    object({
      runtime: oneOf(["wasm", "js"] as const),
      probes: array(string()),
      /** The compressed size of every file of the variant, a file two workers list counted once (D113). */
      bytes: number({ integer: true, minimum: 0 }),
      /** The part of it fetched before the first Run: the files not marked `lazy`. The rest comes when a program needs it (D189). */
      runBytes: number({ integer: true, minimum: 0 }),
      /**
       * What each role downloads at its start (D113), by the roles some worker serves: the
       * compressed size of the files of the workers that role needs, each once and no `lazy` one. A package whose one worker
       * serves both roles names the same number twice. An index built before D113 has none.
       */
      roles: optional(
        object({
          outputs: optional(number({ integer: true, minimum: 0 })),
          lsp: optional(number({ integer: true, minimum: 0 })),
        }),
      ),
    }),
  ),
  /** Reserved (D71): where the engine may run besides the page. */
  remote: optional(oneOf(["fallback", "prefer", "only"] as const)),
});

export const directoryIndex = object({
  paidia: literal(2),
  version: optional(string()),
  /** The directory of every worker file and part and of the catalogues, `blobs/<sha256>.<ext>`. */
  blobs: directoryPath,
  packages: array(indexPackage),
  /** The frame documents, by policy; `render` draws renderers' output. */
  frames: object({
    wasm: string({ minLength: 1 }),
    eval: string({ minLength: 1 }),
    plain: string({ minLength: 1 }),
    render: string({ minLength: 1 }),
  }),
  /**
   * The worker frames for a variant that needs threads (D160), under `frame/threads/`, when a
   * package of the directory has one and the build did not turn threads off. A host serves them with
   * `Document-Isolation-Policy`; foreign code never runs in them.
   */
  isolatedFrames: optional(
    object({
      wasm: string({ minLength: 1 }),
      eval: string({ minLength: 1 }),
      plain: string({ minLength: 1 }),
    }),
  ),
  /**
   * The frame document for a package's renderer that compiles WebAssembly (D273), under
   * `frame/renderers/`, when a package of the directory has one and the build lets it draw.
   */
  rendererFrames: optional(object({ wasm: string({ minLength: 1 }) })),
  /**
   * The message catalogues (D81), by language tag: `blobs/<sha256>.js`, each an
   * `export default` of one JSON object, with the sha256 of the file.
   */
  messages: optional(listedFiles),
  /**
   * The sandbox the build was given (D105), as data: a page compares it with its own
   * `configure({ sandbox })` and never adopts it. Absent for the default. `frames` are the
   * worker frames made for `network`, under `frame/network/`; `frames` above stay the
   * default's, which foreign code runs in.
   */
  sandbox: optional(
    object({
      network: optional(array(string({ minLength: 1 }))),
      renderers: optional(union([literal("package"), array(string({ minLength: 1 }))])),
      autorun: optional(literal("off")),
      markup: optional(literal("text")),
      threads: optional(literal("off")),
      canvas: optional(literal("on")),
      frames: optional(
        object({
          wasm: string({ minLength: 1 }),
          eval: string({ minLength: 1 }),
          plain: string({ minLength: 1 }),
        }),
      ),
    }),
  ),
  /** Present when header files were rendered for a base. */
  headers: optional(object({ base: string({ minLength: 1 }) })),
  /** Reserved (D71). */
  remote: optional(unknown()),
});

export { type Renderers, renderersKey } from "./renderers.ts";

export type IndexPackage = Infer<typeof indexPackage>;
export type DirectoryIndex = Infer<typeof directoryIndex>;

/** An `index.json`'s content, or an error saying what is wrong. */
export function validateIndex(value: unknown): DirectoryIndex {
  const result = validate(directoryIndex, value);
  if (!result.ok) throw new Error(`index.json: ${formatIssues(result.issues)}`);
  return result.value;
}
