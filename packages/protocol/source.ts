// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What a language package's author writes, `source.json`: the manifest (`manifest.ts`) without what
 * the build adds, which is every hash and size. A file of a worker is a path, whose last segment may
 * hold one `*`, or `{ path, lazy }`. Made from the manifest's own schemas and rules, so that the two
 * cannot come apart. `assemble` (`packages/build`) checks a source against it before it reads any file,
 * and `schemas/source.v1.json` is the same for an editor (`$schema`). No page uses this.
 */
import {
  fileEntry,
  manifestSchema,
  projectDecl,
  remoteDecl,
  variant,
  workerDecl,
} from "./manifest.ts";
import {
  array,
  formatIssues,
  type Infer,
  is,
  isPlainObject,
  make,
  object,
  optional,
  type Optional,
  packagePath,
  record,
  refine,
  type Schema,
  string,
  validate,
} from "./schema.ts";
import { unknownKeys } from "./unknown-keys.ts";

/** The schemas of the keys of a `T`. */
type Fields<T> = {
  [K in keyof T]-?: Record<never, never> extends Pick<T, K>
    ? Optional<Exclude<T[K], undefined>>
    : Schema<T[K]>;
};

/** What an object's schema was made from. */
const fieldsOf = <T extends object>(schema: Schema<T>): Fields<T> => schema.args[0] as Fields<T>;

/** What an array's or a record's schema holds. */
const itemOf = <T>(schema: Schema<readonly T[]> | Schema<Record<string, T>>): Schema<T> =>
  schema.args[0] as Schema<T>;

/** An object's schema without the hash, which the build writes. */
function unhashed<T extends { hash?: string | undefined }>(
  schema: Schema<T>,
): Schema<Omit<T, "hash">> {
  const { hash: _, ...rest } = fieldsOf(schema);
  return object(rest) as Schema<Omit<T, "hash">>;
}

const ofManifest = fieldsOf(manifestSchema);
const editorFields = fieldsOf(ofManifest.editor);

const FILE = {
  pattern:
    /^(?!.*(?:^|\/)\.\.?(?:\/|$))(?:[A-Za-z0-9._@+-]+\/)*(?:[A-Za-z0-9._@+-]+|[A-Za-z0-9._@+-]*\*[A-Za-z0-9._@+-]*)$/,
  maxLength: 512,
};

/**
 * A file of the package, or each file that a name with one `*` in its last segment matches
 * (`app.assets/*.wasm`): for a file whose name its own build chooses. A string with a pattern, which
 * says in words what does not fit.
 */
const fitsFile = string(FILE);
const filePattern = make<string>(
  "string",
  (value, path, issues) => {
    if (is(fitsFile, value)) return true;
    issues.push({
      path,
      message: "expected a path in the package, with at most one * in its last part",
    });
    return false;
  },
  FILE,
);

/** A worker's file: `filePattern`, or `{ path, lazy }`. A union that names the one part that does not fit. */
function sourceFile<L>(lazy: Optional<L>) {
  const marked = object({ path: filePattern, lazy });
  return make<string | Infer<typeof marked>>(
    "union",
    (value, path, issues) =>
      (isPlainObject(value) ? marked : filePattern).check(value, path, issues),
    [filePattern, marked],
  );
}

/** Whether `pattern` names `path`: itself, or with its `*`. */
export function names(pattern: string, path: string): boolean {
  const star = pattern.indexOf("*");
  if (star < 0) return pattern === path;
  const [before, after] = [pattern.slice(0, star), pattern.slice(star + 1)];
  return (
    path.length >= before.length + after.length &&
    path.startsWith(before) &&
    path.endsWith(after) &&
    !path.slice(before.length).includes("/")
  );
}

const sourceVariant = refine(
  object({
    ...fieldsOf(variant),
    files: array(sourceFile(fieldsOf(fileEntry).lazy)),
  }),
  ({ entry, files }) => {
    const its = files.find((f) => names(typeof f === "string" ? f : f.path, entry));
    if (its === undefined) return `entry ${entry} is not among the variant's files`;
    return typeof its === "object" && its.lazy
      ? `entry ${entry} is lazy; a worker's script must be there at the start`
      : undefined;
  },
);

const sourceWorker = refine(
  object({
    ...fieldsOf(workerDecl),
    variants: array(sourceVariant, { maxItems: 8 }),
    /**
     * `build` may be left out: the hash of the entry the worker runs by on the remote, which
     * `assemble` takes from `native` where the entry names what no package may (D74, D99).
     */
    remote: optional(
      object({ ...fieldsOf(remoteDecl), build: optional(fieldsOf(remoteDecl).build) }),
    ),
  }),
  workerDecl.rule as (worker: unknown) => string | undefined,
);

const { manifest: _version, ...kept } = ofManifest;
const { hashes: _hashes, ...ofExample } = fieldsOf(unhashed(itemOf(ofManifest.examples)));

/** The rules over a whole manifest, none of which looks at a hash, a size or a worker's files. */
const rules: ((source: unknown) => string | undefined)[] = [];
for (let schema: Schema<unknown> | undefined = manifestSchema; schema; schema = schema.base)
  if (schema.rule) rules.unshift(schema.rule as (source: unknown) => string | undefined);

export const sourceSchema = refine(
  object({
    /** The place an editor reads this schema's address from; the manifest does not carry it. */
    $schema: optional(string()),
    ...kept,
    grammar: object({
      ...fieldsOf(unhashed(ofManifest.grammar)),
      compiled: optional(object({ path: packagePath })),
    }),
    workers: array(sourceWorker, { maxItems: 8 }),
    editor: optional(
      object({ ...editorFields, abbreviations: optional(unhashed(editorFields.abbreviations)) }),
    ),
    renderers: optional(array(unhashed(itemOf(ofManifest.renderers)))),
    examples: array(
      object({
        ...ofExample,
        stdin: optional(packagePath),
      }),
    ),
    project: optional(
      refine(
        object({
          ...fieldsOf(projectDecl),
          files: optional(array(unhashed(itemOf(fieldsOf(projectDecl).files)), { maxItems: 256 })),
        }),
        projectDecl.rule as (project: unknown) => string | undefined,
      ),
    ),
    l10n: optional(record(object({ path: packagePath }))),
  }),
  (source) => {
    for (const rule of rules) {
      const problem = rule(source);
      if (problem !== undefined) return problem;
    }
    return undefined;
  },
);

/** What the author of a language package writes: `source.json`. */
export type ManifestSource = Infer<typeof sourceSchema>;

/**
 * A source as its author wrote it, checked in full: a key that the schema does not know is a problem
 * here, named with the key it was likely meant to be (D190). Throws an `Error` that lists every problem.
 */
export function readSource(value: unknown): ManifestSource {
  const result = validate(sourceSchema, value);
  const unknown = unknownKeys(sourceSchema, value);
  // An object that is closed names such a key too, with less to say about it.
  const named = new Set(unknown.map((issue) => issue.path));
  const issues = [
    ...(result.ok ? [] : result.issues.filter((issue) => !named.has(issue.path))),
    ...unknown,
  ];
  if (!result.ok || issues.length > 0)
    throw new Error(`the package's source is not valid:\n${formatIssues(issues)}`);
  return result.value;
}
