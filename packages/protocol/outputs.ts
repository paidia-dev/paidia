// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Outputs: the `playground/*` methods on a package's JSON-RPC connection,
 * beside LSP (docs/plan.md D4, approved by the author 2026-11-30).
 *
 * After rust-analyzer's extensions: methods under a prefix of their own,
 * negotiated through `experimental` capabilities at `initialize`. Not `$/`,
 * which LSP lets a receiver ignore. Items are typed by MIME-like kinds, as
 * Jupyter's `display_data` and VS Code's notebook output items are; the host
 * renders the kinds it knows and falls back to `text/plain`.
 *
 *   playground/produce   request    produce one output for a document
 *   playground/items     → host     items streamed while a produce runs
 *   playground/action    request    a button an item offers
 *   playground/input     → host     a running produce asks the reader for text
 *   playground/canvas    → host     a running produce asks for a canvas to draw on (host feature
 *                                   `canvas`, `canvas.ts`)
 *   playground/canvasState notification → host    it drew there, or stands still
 *   playground/canvasEvents notification → worker  the reader's keys and pointer, and how it is shown
 *   playground/release   notification  the host dropped items holding state or sessions
 *   playground/reset     request    forget sessions; the next run is fresh
 *   playground/step      request    move the checked text (worker feature `steps`, `steps.ts`)
 *   playground/inspect   request    the detail of a tag (worker feature `inspect`)
 *   playground/viewRange notification  → worker  the lines in view (worker feature `viewRange`)
 *   playground/documentContext notification → worker  the files beside the code, and where it starts
 *                                      and ends in its document
 *   playground/checking  notification  → host    ranges still being checked (host feature `checking`)
 *   $/cancelRequest      notification  LSP's own, on produce, action, step and inspect
 */
import { areas, type PictureArea } from "./areas.ts";
import { base64File } from "./base64-file.ts";
import { CANVAS_KIND, canvasData } from "./canvas-item.ts";
import { featureList, isLocaleTag, localeTag, MAX_FEATURES, RUN_INPUT_LIMITS } from "./features.ts";
import { freeze, member } from "./freeze.ts";
import { checkTags, GOALS_KIND, goals, tags, taggedTexts } from "./goals.ts";
import { FRAMEWORK_KIND_PREFIX, MAX_VENDOR_KIND_LENGTH, MEDIA_TYPE, VENDOR_KIND } from "./kinds.ts";
import { PART_VIEWS } from "./part-views.ts";
import { position, type Range, range } from "./range.ts";
import {
  array,
  boolean,
  formatIssues,
  type Infer,
  is,
  isPlainObject,
  type Issue,
  lazy,
  literal,
  number,
  object,
  oneOf,
  optional,
  record,
  refine,
  type Schema,
  string,
  union,
  unknown,
} from "./schema.ts";
import { SOUND_KIND, sound } from "./sound.ts";
import { STATE_KIND, state } from "./state.ts";

/** The protocol's version: a breaking change takes `playground/v2/…`. */
export const PROTOCOL_VERSION = 1;

export { position, type Range, range };

export const diagnostic = object({
  range,
  /** LSP's `DiagnosticSeverity`: 1 an error, 2 a warning, 3 information, 4 a hint. */
  severity: optional(union([literal(1), literal(2), literal(3), literal(4)])),
  /** Of any length, as `source` is: the page shows them as text, and a run's limit counts them. */
  code: optional(union([string(), number({ integer: true })])),
  /**
   * The page that describes `code`: LSP's `{ href }`, an `http(s)` URL. Whatever else it holds makes
   * no link and refuses no diagnostic (docs/plan.md D169).
   */
  codeDescription: optional(unknown()),
  source: optional(string()),
  /** LSP's `DiagnosticTag`s: 1 unnecessary, drawn faint; 2 deprecated, struck out. Any other says nothing. */
  tags: optional(array(number({ integer: true }))),
  message: string(),
});
export type Diagnostic = Infer<typeof diagnostic>;

/** What a language server says of a document: a diagnostic, and the other places that it names (D267), of which a page shows 8. */
export type ServerDiagnostic = Diagnostic & {
  relatedInformation?: { location: { uri: string; range: Range }; message: string }[];
};

/**
 * The `code` of the one diagnostic that stands for a check that failed (docs/protocol.md §4.4, D215): the
 * checker broke, and says nothing of the code. The conformance kit fails on it.
 */
export const CHECKER_FAILED = "checker-failed";

export const outputId = string({ pattern: /^[a-z][a-z0-9-]{0,63}$/ });

/** What `tabs` and `live` of a page say in place of an id: no output, part or group is called so (D174). */
const PAGE_WORDS: readonly string[] = ["all", "none", "shown"];
export const isPageWord = (id: string): boolean => PAGE_WORDS.includes(id);

/**
 * A session's name as the worker hears it (D145): the page's name, with `:foreign` appended while
 * the code is foreign, so foreign code never shares the environment the page's code built.
 */
export const sessionName = string({ pattern: /^[A-Za-z0-9][\w.:-]{0,79}$/ });

/**
 * A vendor's kind: `application/vnd.<vendor>.<name>+json`. An item or an output may name one in
 * the framework's namespace too, a kind a newer host draws.
 */
export const customKind = string({ pattern: VENDOR_KIND, maxLength: MAX_VENDOR_KIND_LENGTH });

/** A kind that a package's renderer draws: a vendor's own, never one in the framework's namespace. */
export const ownKind = refine(customKind, (kind) =>
  kind.startsWith(FRAMEWORK_KIND_PREFIX)
    ? `${kind} is in the framework's namespace, ${FRAMEWORK_KIND_PREFIX}: name a kind of your own`
    : undefined,
);

export const TRIGGERS = ["run", "change", "demand"] as const;
export type Trigger = (typeof TRIGGERS)[number];

/** The two streams of a `text/x-ansi` item. */
export const STREAMS = ["stdout", "stderr"] as const;
export type Stream = (typeof STREAMS)[number];

/** A tree item's node; its children are nodes again. */
const treeNode = (): Schema<Tree> =>
  object({
    label: string(),
    kind: optional(string({ maxLength: 64 })),
    range: optional(range),
    children: optional(array(tree)),
  }) as Schema<Tree>;
const tree: Schema<Tree> = lazy("Tree", treeNode);
export interface Tree {
  label: string;
  kind?: string;
  range?: Range;
  children?: Tree[];
}

/**
 * The longest `base64` of an image item, in characters: 9 MiB of image. It leaves a message
 * (`MAX_MESSAGE_LENGTH`) room for the rest of the item.
 */
export const MAX_IMAGE_DATA_LENGTH: number = 12 * 1024 * 1024;

/** The longest `base64` of a file item (D194), in characters: as an image's, 9 MiB of file. */
export const MAX_FILE_DATA_LENGTH: number = MAX_IMAGE_DATA_LENGTH;

/** The longest `mathml` of a formula item (D194), in characters. */
export const MAX_FORMULA_LENGTH: number = 64 * 1024;

/** The most steps one trace item holds (D198). */
export const MAX_TRACE_STEPS: number = 1000;

/** The most items one step of a trace holds. */
export const MAX_STEP_ITEMS: number = 16;

/** The longest title of a step, in UTF-16 code units. */
export const MAX_STEP_TITLE_LENGTH: number = 100;

/** The longest trace item, as JSON of its steps, in characters: 4 Mi, of the 16 Mi of a message. */
export const MAX_TRACE_LENGTH: number = 4 * 1024 * 1024;

/** The largest `width` and `height` of an image item: its box in CSS pixels, not the file's own size. */
export const MAX_IMAGE_BOX_SIDE: number = 65_535;

const boxSide = () => optional(number({ integer: true, minimum: 1, maximum: MAX_IMAGE_BOX_SIDE }));

/**
 * An image of pixels (D168): the file, the text that stands for it and the box it is drawn in. A
 * host decodes `base64` and never uses it as an address: a page would fetch one, and a worker has no
 * network (D109).
 */
const raster = (name: string, signature: string) =>
  refine(
    object({
      base64: base64File(MAX_IMAGE_DATA_LENGTH, name, signature),
      /** What the image shows, for a reader who does not see it; empty only for decoration. */
      alt: string(),
      width: boxSide(),
      height: boxSide(),
    }),
    ({ width, height }) =>
      (width === undefined) === (height === undefined)
        ? undefined
        : "width and height go together: it has one without the other",
  );

/**
 * The kind of an item that answers tests: each by its name, whether it passed, and why not, as a
 * `message` of its author or its runtime, as the value `expected` and the one it `got`, or as both.
 * One that its author switched off is `skipped`, with the reason (D237).
 */
export const VERDICTS_KIND = "application/vnd.playground.verdicts+json";

/** The kind of an item that is the steps of a run (D198). */
export const TRACE_KIND = "application/vnd.playground.trace+json";

/** An item of a step (D198); written out, so that the type of `KINDS` does not wait for `checkItem`'s. */
export interface StepItem {
  kind: string;
  data: unknown;
  text?: string | undefined;
  lang?: string | undefined;
  source?: Range | undefined;
  areas?: PictureArea[] | undefined;
}

/** The data of a trace item (D198). */
export interface Trace {
  steps: { title?: string | undefined; range?: Range | undefined; items: StepItem[] }[];
  more?: true | undefined;
  /** The step shown first, counted from 0; none: the first. */
  start?: number | undefined;
}

/** What a step's item has besides its kind, data, text, language, source and areas: nothing that names it, changes it or answers it. */
const STEP_ITEM_REFUSES = ["id", "op", "ref", "actions", "tags"] as const;

/**
 * An item of a step (D198): a kind, its data, its text, its language, the part of the document it is about and a picture's
 * areas, held to every check the item has alone (`checkItem`). It takes no `id`, `op`, `ref`, `actions` or `tags`, which
 * belong to an output's items, and is no trace and no file (a file is saved at the reader's press, and a
 * step's items are not the output's).
 */
const stepItem: Schema<StepItem> = refine(
  object({
    kind: string({ maxLength: MAX_VENDOR_KIND_LENGTH }),
    data: unknown(),
    text: optional(string()),
    lang: optional(localeTag),
    source: optional(range),
    areas: optional(areas),
  }),
  (it) => {
    const member = STEP_ITEM_REFUSES.find((name) => Object.hasOwn(it, name));
    if (member !== undefined)
      return `a step's item has no ${member}: it is a kind, its data, its text, its language, its source and its areas`;
    if (it.kind === TRACE_KIND) return "a step holds no trace";
    if (it.kind === "application/vnd.playground.file+json")
      return "a step holds no file: a file is saved from an output's own items";
    const found = checkItem(it);
    return typeof found === "string" ? found : undefined;
  },
);

/**
 * Whether JSON data is longer than `most` characters as JSON. `JSON.stringify` calls itself for each level,
 * and a tree may be deeper than the stack (D244).
 */
function longerThan(value: unknown, most: number): boolean {
  let length = 0;
  const next = [value];
  while (next.length > 0 && length <= most) {
    const at = next.pop();
    if (typeof at !== "object" || at === null) {
      // A `bigint` is no JSON, and `JSON.stringify` throws for one.
      length += typeof at === "bigint" ? `${at}`.length : (JSON.stringify(at) ?? "null").length;
      continue;
    }
    const parts = Array.isArray(at)
      ? at.map((part) => [undefined, part] as const)
      : Object.entries(at).filter(([, part]) => part !== undefined);
    // Its brackets, a comma between two parts, and each name with its colon.
    length += 2 + Math.max(0, parts.length - 1);
    for (const [name, part] of parts) {
      if (name !== undefined) length += JSON.stringify(name).length + 1;
      next.push(part);
    }
  }
  return length > most;
}

/**
 * The steps of a run (D198): each has a title, the part of the code it is about, and the items to show
 * of it. `more` says that the run has steps beyond these, said where the steps end.
 */
const trace: Schema<Trace> = refine(
  object({
    steps: array(
      object({
        title: optional(string({ minLength: 1, maxLength: MAX_STEP_TITLE_LENGTH })),
        range: optional(range),
        items: array(stepItem, { maxItems: MAX_STEP_ITEMS }),
      }),
      { maxItems: MAX_TRACE_STEPS },
    ),
    more: optional(literal(true)),
    start: optional(number({ integer: true, minimum: 0 })),
  }),
  ({ steps, start = 0 }) => {
    if (steps.length === 0) return "a trace has at least one step";
    if (start >= steps.length)
      return `start is ${start}, and the steps go from 0 to ${steps.length - 1}`;
    return longerThan(steps, MAX_TRACE_LENGTH)
      ? `the steps are longer than ${MAX_TRACE_LENGTH} characters as JSON: send fewer, with \`more\``
      : undefined;
  },
);

/** Every kind a host may know, and its data's shape. */
export const KINDS = Object.freeze({
  "text/plain": string(),
  "text/x-ansi": object({ stream: oneOf(STREAMS), text: string() }),
  "application/vnd.playground.code+json": object({
    /** A package id or alias whose grammar colours it, or "text". */
    language: string({ maxLength: 64 }),
    text: string(),
    /** Output ranges and the source ranges they came from, both ways clickable. */
    mappings: optional(array(object({ from: range, to: range }))),
  }),
  "application/vnd.playground.tree+json": tree,
  "application/vnd.playground.graph+json": object({
    nodes: array(
      object({
        id: string({ maxLength: 256 }),
        label: string(),
        kind: optional(string({ maxLength: 64 })),
        range: optional(range),
        /** It stands out: a node of the path that was found, the state that a machine is in (D241). */
        strong: optional(boolean()),
      }),
    ),
    edges: array(
      object({
        from: string({ maxLength: 256 }),
        to: string({ maxLength: 256 }),
        label: optional(string()),
        /** As a node's. */
        strong: optional(boolean()),
      }),
    ),
    layout: optional(oneOf(["layered", "tree", "force"] as const)),
    /** `false`: an edge joins two nodes and leads from neither to the other, so it has no arrow (D241). */
    directed: optional(boolean()),
  }),
  "application/vnd.playground.table+json": object({
    columns: array(string()),
    rows: array(array(union([string(), number(), boolean(), literal(null)]))),
    /** The part of the document each row is about, in the rows' order; `null` for a row about none (D188). */
    ranges: optional(array(union([range, literal(null)]))),
    /** What a cell that is `null` says, in the language's own word (`NULL`); empty without it (D236). */
    null: optional(string({ maxLength: 32, pattern: /^[^\s"]([^\t\r\n"]*[^\s"])?$/ })),
  }),
  "application/vnd.playground.diagnostics+json": array(diagnostic),
  /** The goals of a proof (D95): hypotheses over a conclusion, each text with its tags (`goals.ts`). */
  [GOALS_KIND]: goals,
  [VERDICTS_KIND]: array(
    refine(
      object({
        name: string(),
        /** `false` for a skipped one too: a page that does not know the word never takes it for passed. */
        ok: boolean(),
        /** The test did not run, and why: its author's words, or none (`""`). It counts for nothing (`tallyOf`). */
        skipped: optional(string()),
        message: optional(string()),
        /** The two values of a comparison, as the language writes them: the page names them in its language. */
        expected: optional(string()),
        got: optional(string()),
      }),
      ({ ok, skipped }) =>
        ok && skipped !== undefined ? "a skipped test has not passed: its ok is false" : undefined,
    ),
  ),
  /** The state of a program (D256): named values in groups, each with what it was before (`state.ts`). */
  [STATE_KIND]: state,
  /** The steps of a run, each with the items to show of it (D198). */
  [TRACE_KIND]: trace,
  /**
   * A file the program hands the reader (D194), saved at their press alone. Its name says what it
   * is: a media type beside it could say another thing.
   */
  "application/vnd.playground.file+json": object({
    name: string({ minLength: 1, maxLength: 255 }),
    base64: base64File(MAX_FILE_DATA_LENGTH),
  }),
  /**
   * A formula (D194): `math` in MathML Core, of which a page takes the elements and attributes that lay
   * it out (docs/protocol.md §5.3), and the words that stand for it.
   */
  "application/mathml+xml": object({
    mathml: string({ minLength: 1, maxLength: MAX_FORMULA_LENGTH }),
    /** The formula in words or as its source, for a reader who does not see it, and for a copy as text. */
    alt: string({ minLength: 1 }),
  }),
  /** A canvas that a running program draws on (D203): the page makes the item. A worker's is its words alone. */
  [CANVAS_KIND]: canvasData,
  "image/svg+xml": string(),
  // The signatures in base64: PNG's eight bytes; JPEG's FF D8 FF; WebP's "RIFF", any size, "WEBP".
  "image/png": raster("PNG", "iVBORw0KGg[o-r]"),
  "image/jpeg": raster("JPEG", "/9j/"),
  "image/webp": raster("WebP", "UklGR[g-v][A-Za-z0-9+/]{4}[BFJNRVZdhlptx159]XRUJQ"),
  /** A sound with the places of the document that are heard, and what is said (D258, `sound.ts`). */
  [SOUND_KIND]: sound,
  /** Drawn only by a renderer the package declares, in a frame of its own (D13). */
  "text/html": string(),
} as const satisfies Record<string, Schema<unknown>>);

export type KnownKind = keyof typeof KINDS;
export type KindData<K extends KnownKind> = Infer<(typeof KINDS)[K]>;

/** How many tests passed, of how many that ran: a skipped one counts neither way (D237). */
export function tallyOf(verdicts: KindData<typeof VERDICTS_KIND>): {
  passed: number;
  total: number;
} {
  const ran = verdicts.filter((v) => v.skipped === undefined);
  return { passed: ran.filter((v) => v.ok).length, total: ran.length };
}

export const kind = union([oneOf(Object.keys(KINDS) as KnownKind[]), customKind]);

/**
 * The item kinds a page renders, as it lists them in `initialize` (every kind of `KINDS`): a tool
 * that stands in for a page (the conformance kit, `paidia exercises`) lists the same, so a worker
 * sends what a page would get.
 */
export const PAGE_KINDS: readonly KnownKind[] = Object.freeze(Object.keys(KINDS) as KnownKind[]);

const choiceId = string({ pattern: /^[a-z][a-z0-9-]{0,31}$/ });

/**
 * A choice the reader makes for an output (D84): `values` as radios or, where they are many, a
 * list (D91), sent as `produce.options[id]`, the default until the reader chooses.
 */
export const outputOption = refine(
  object({
    id: choiceId,
    title: string({ minLength: 1, maxLength: 64 }),
    values: array(object({ id: choiceId, title: string({ minLength: 1, maxLength: 64 }) }), {
      maxItems: 16,
    }),
    /** A value id; default: the first value. */
    default: optional(choiceId),
  }),
  (o) => {
    if (o.values.length < 2) return "an option needs at least two values";
    const ids = o.values.map((v) => v.id);
    if (new Set(ids).size !== ids.length) return "two values share an id";
    if (o.default !== undefined && !ids.includes(o.default))
      return `default ${o.default} is not one of the values`;
    return undefined;
  },
);
export type OutputOption = Infer<typeof outputOption>;

/** What a parameter's value may be, by JSON Schema's names. */
const PARAM_TYPES = ["integer", "number", "boolean", "string"] as const;
/** The value of a parameter. */
export type ParamValue = number | boolean | string;
/** The longest text of a parameter that declares no `maxLength`, and the most that one may declare. */
export const PARAM_TEXT = Object.freeze({ default: 1_024, most: 4_096 });

/** Why `value` is none of the parameter's; undefined for one that is. */
export function paramProblem(
  param: Omit<OutputParam, "default">,
  value: unknown,
): string | undefined {
  const { type, minimum, maximum, maxLength = PARAM_TEXT.default } = param;
  const number = type === "integer" || type === "number";
  if (typeof value !== (number ? "number" : type)) return `is no ${type}`;
  if (typeof value === "string")
    return value.length > maxLength ? `is longer than ${maxLength} characters` : undefined;
  if (typeof value !== "number") return undefined;
  if (!(type === "integer" ? Number.isSafeInteger(value) : Number.isFinite(value)))
    return `is no ${type === "integer" ? "whole" : "finite"} number`;
  if (minimum !== undefined && value < minimum) return `is less than ${minimum}`;
  if (maximum !== undefined && value > maximum) return `is more than ${maximum}`;
  return undefined;
}

/**
 * A parameter of an output that is no choice from a list (D255): a bound, a seed, a switch, a term. A page sets it
 * by its id in `args`, and the reader in a field where the page shows one; a run gets it in `produce.args`, the
 * default where nobody set it. The members are JSON Schema's. A host leaves out one of a type that it does not know.
 */
export const outputParam = refine(
  object({
    id: string({ pattern: /^[a-z][A-Za-z0-9_-]{0,31}$/ }),
    title: string({ minLength: 1, maxLength: 64 }),
    type: oneOf(PARAM_TYPES),
    /** What a run without the parameter does: a host that does not know `params` sends none. */
    default: union([number(), boolean(), string({ maxLength: PARAM_TEXT.most })]),
    minimum: optional(number()),
    maximum: optional(number()),
    maxLength: optional(number({ integer: true, minimum: 1, maximum: PARAM_TEXT.most })),
  }),
  (p) => {
    const number = p.type === "integer" || p.type === "number";
    if (!number && (p.minimum !== undefined || p.maximum !== undefined))
      return `minimum and maximum belong to a number, not to a ${p.type}`;
    if (p.type !== "string" && p.maxLength !== undefined)
      return `maxLength belongs to a string, not to a ${p.type}`;
    const problem = paramProblem(p, p.default);
    return problem === undefined ? undefined : `default ${problem}`;
  },
);
export type OutputParam = Infer<typeof outputParam>;

/** At most this many parts an output is cut into. */
export const MAX_PARTS = 16;

/**
 * A part of an output (D174): the items of these kinds, under a name of their own. A page shows it
 * alone as `<output>.<part>`; the program still runs once. A host leaves out a part with a key it
 * does not know, which may cut by more than kind and stream, and one with a view it does not know.
 */
export const outputPart = refine(
  object(
    {
      id: outputId,
      /** Its name where it is shown alone. */
      title: string({ minLength: 1, maxLength: 64 }),
      kinds: array(kind, { some: true }),
      /** Of the `text/x-ansi` items, only this stream's. */
      stream: optional(oneOf(STREAMS)),
      /** How they are drawn, if in another way than in the whole output. Such a part cuts nothing off: it is a second look. */
      view: optional(oneOf(PART_VIEWS)),
    },
    { strict: true },
  ),
  (part) => (part.kinds.length > 0 ? undefined : "kinds is empty: no item fills the part"),
);
export type OutputPart = Infer<typeof outputPart>;

/** What a run may take up front (D84): the reader's input text, and the program's arguments. */
export const TAKES = ["stdin", "argv"] as const;
export type Takes = (typeof TAKES)[number];

export const outputDecl = refine(
  object({
    id: outputId,
    /** The tab's label. */
    title: string({ minLength: 1, maxLength: 64 }),
    /**
     * Run: on the Run button. Change: after a pause in typing. Demand: when
     * asked. At least one (docs/protocol.md §5.1 says what each does).
     */
    triggers: array(oneOf(TRIGGERS), { some: true }),
    /** A demand output that works on the selection, or the cursor's position. */
    needs: optional(oneOf(["selection", "position"] as const)),
    /** The host's limit; then it cancels, and restarts the worker (D4). */
    timeoutMs: optional(number({ integer: true, minimum: 100, maximum: 600_000 })),
    /** The kinds its items may take. */
    kinds: array(kind, { some: true }),
    /**
     * Ids this output had before: a host that holds snapshots stored under
     * one of them maps them to this output (D67).
     */
    replaces: optional(array(outputId, { maxItems: 16 })),
    /**
     * What a run takes up front (D84): `stdin` text and `argv` strings, sent as
     * `produce.stdin` and `produce.argv` only to an output that lists them.
     */
    takes: optional(array(oneOf(TAKES), { maxItems: 2 })),
    /** The reader's choices for this output (D84), sent as `produce.options`, each with its value. */
    options: optional(array(outputOption, { maxItems: 8 })),
    /** What else a run of this output can be told (D255), sent in `produce.args`, each with its value. */
    params: optional(array(outputParam, { maxItems: 8 })),
    /**
     * `cursor` (D84, with `needs`): the host produces it again while it is live
     * and the cursor rests.
     */
    follow: optional(oneOf(["cursor"] as const)),
    /**
     * The output keeps a session (D145): a run may name one (`produce.session`), and the worker
     * keeps what it defined there for the next run of the same name.
     */
    session: optional(literal(true)),
    /**
     * The output answers the tests a page wrote for its exercise (D193): a verdict for each, from
     * `produce.tests`. A page's Check runs it, and Run leaves it out. It gives none where
     * the page wrote no tests.
     */
    tests: optional(literal(true)),
    /**
     * The output cut into parts a page can show apart (D174). A package's parts take each of `kinds`
     * once (`manifestSchema`), so that all of them together are the whole output.
     */
    parts: optional(array(outputPart, { maxItems: MAX_PARTS })),
  }),
  (o) => {
    if (o.triggers.length === 0) return "triggers is empty: an output needs at least one";
    if (o.kinds.length === 0) return "kinds is empty: an output needs at least one";
    if (o.needs !== undefined && !o.triggers.includes("demand"))
      return "needs belongs to a demand output: add demand to triggers";
    if (o.follow !== undefined && o.needs === undefined)
      return "follow belongs to an output that needs a position or selection: add needs";
    if (o.takes && new Set(o.takes).size !== o.takes.length)
      return "takes names a kind of input twice";
    for (const key of ["options", "params"] as const) {
      const ids = (o[key] ?? []).map((x) => x.id);
      if (new Set(ids).size !== ids.length) return `two ${key} share an id`;
    }
    // A page names either by its id alone (`pageSettings`).
    if (o.options?.some(({ id }) => o.params?.some((param) => param.id === id)))
      return "an option and a parameter share an id";
    return undefined;
  },
);
export type OutputDecl = Infer<typeof outputDecl>;

/**
 * The default timeouts: 5 s for a run, 2 s for a change. The declaration's own `timeoutMs` only:
 * one on `Object.prototype` is no output's limit.
 */
export const defaultTimeout = (o: OutputDecl, trigger: Trigger): number =>
  (member(o, "timeoutMs") as number | undefined) ?? (trigger === "change" ? 2_000 : 5_000);

export const action = object({
  id: string({ minLength: 1, maxLength: 64 }),
  title: string({ minLength: 1, maxLength: 100 }),
  args: optional(unknown()),
});

export const item = object({
  /** A later item with the same id replaces it (`op`). */
  id: optional(string({ maxLength: 256 })),
  op: optional(oneOf(["append", "replace", "clear"] as const)),
  /** One of `KINDS`, a vendor's, or, for an item with `text`, a kind that a later version adds. */
  kind: string({ pattern: MEDIA_TYPE, maxLength: MAX_VENDOR_KIND_LENGTH }),
  /** Fixed by the kind; checked by `checkItem`. */
  data: unknown(),
  /**
   * What stands for the item where its kind is not drawn, copied as text or stored as such (D211): on
   * a page with no renderer for it, in Copy, in a static page, on a host older than the kind. A screen
   * reader reads it beside a picture (D185).
   */
  text: optional(string()),
  /** The language of the words the item brings, its `text` and its buttons' too, where it is not the page's (D266). */
  lang: optional(localeTag),
  /** Server-side state the item stands for; released by `playground/release`. */
  ref: optional(string({ maxLength: 256 })),
  /** Buttons that send `playground/action` for this item (a prover's "apply this rule"). */
  actions: optional(array(action, { maxItems: 64 })),
  /** The part of the document it came from. */
  source: optional(range),
  /** Spans of a `text/plain` or code item's text the reader can point at (D95, `goals.ts`). */
  tags: optional(tags),
  /** Parts of a picture that show a part of the document (D268, `areas.ts`). */
  areas: optional(areas),
});
export type Item = Infer<typeof item>;

/** Why an item is refused, in one line: the first issues, and how many more there are. */
const refusal = (issues: readonly Issue[]): string =>
  formatIssues(issues, 3).replaceAll("\n", "; ");

/**
 * An item whose data fits its kind, else a sentence that says what is wrong; custom kinds pass, their renderer
 * checks them. It takes time in proportion to the item, whatever is wrong with it.
 */
export function checkItem(value: unknown): Item | string {
  const issues: Issue[] = [];
  if (!item.check(value, "", issues)) return refusal(issues);
  const it = value as Item;
  if (it.text === undefined && !is(kind, it.kind))
    return `kind: ${it.kind} is no kind this version knows, and the item has no text in its place`;
  if (it.op === "clear") return it;
  const schema = (KINDS as Record<string, Schema<unknown>>)[it.kind];
  if (schema && !schema.check(it.data, "data", issues)) return refusal(issues);
  // Tags lie inside the text they mark (D95); the goals kind's own are checked with its data.
  const texts = taggedTexts(it);
  if (it.tags !== undefined) {
    if (it.kind !== "text/plain" && it.kind !== "application/vnd.playground.code+json")
      return "tags: only a text/plain or code item has tags of its own";
    const wrong = checkTags(texts);
    if (wrong !== undefined) return wrong;
  }
  if (it.areas !== undefined && !it.kind.startsWith("image/"))
    return "areas: only a picture (SVG, PNG, JPEG or WebP) has areas";
  if ((it.id === undefined || it.id === "") && texts.some((t) => (t.tags?.length ?? 0) > 0))
    return "tags: the item needs an id, not empty, which inspect names it by";
  return it;
}

/**
 * A file's path as a worker is told it and the notes notation takes it (D96, D179): relative, at most
 * 256 characters, with no leading `/`, NUL, backslash, drive letter or `..` segment, so that a
 * worker that resolves it in its own directory stays there. The name of a directory (`.`, `a/`,
 * `a/.`) is none; `./a` and `a//b` are.
 */
export function isFilePath(name: string): boolean {
  return (
    !/(^|\/)\.?$/.test(name) &&
    name.length <= 256 &&
    !name.startsWith("/") &&
    !name.includes("\\") &&
    !name.includes("\0") &&
    !/^[A-Za-z]:/.test(name) &&
    !name.split("/").includes("..")
  );
}

/** A path as a disk and an archive hold it: `lib/a` for `./lib//a`. */
export const plainPath = (path: string): string =>
  path
    .split("/")
    .filter((part) => part !== "" && part !== ".")
    .join("/");

/**
 * Says which two of a playground's files cannot lie on one disk: they are one place there (`a` twice, or beside
 * `./a`), or one's path is the other's directory (`a` beside `a/b`, also written `./a` and `a//b`). The one rule
 * for every list of them. Each path is one that `isFilePath` takes.
 */
export function pathClash(paths: readonly string[]): string | undefined {
  const files = new Map<string, string>();
  for (const path of paths) {
    const at = plainPath(path);
    const other = files.get(at);
    if (other === path) return `${JSON.stringify(path)} is there twice`;
    if (other !== undefined)
      return `${JSON.stringify(other)} and ${JSON.stringify(path)} are the same file`;
    files.set(at, path);
  }
  for (const path of paths) {
    const parts = plainPath(path).split("/");
    for (let n = 1; n < parts.length; n++) {
      const file = files.get(parts.slice(0, n).join("/"));
      if (file !== undefined)
        return `${JSON.stringify(file)} is a file and the directory of ${JSON.stringify(path)}`;
    }
  }
  return undefined;
}

/** The files of a list that can lie on one disk: each with a file's path, and the first of two that clash. */
export function filesThatFit<F extends { readonly name: string }>(files: readonly F[]): F[] {
  const fit: F[] = [];
  for (const file of files)
    if (isFilePath(file.name) && !pathClash([...fit, file].map(({ name }) => name))) fit.push(file);
  return fit;
}

/**
 * What an admission covers of a file beside the code (D152): its path and text, so that a file
 * renamed after the reader's press needs another.
 */
export const fileKey = ({ name, text }: { name: string; text: string }): string =>
  JSON.stringify([name, text]);

/** A file's path, as a schema. */
export const filePath = refine(string({ minLength: 1, maxLength: 256 }), (name) =>
  isFilePath(name)
    ? undefined
    : "is not a relative path of a file inside the document's own directory",
);

const offset = number({ integer: true, minimum: 0 });

/**
 * What goes with a document's text (D179): the files beside the reader's code, and where that code is
 * in the text. It holds for the `didOpen` or `didChange` of the same version, which follows it, and
 * until the next one; a document that has none of it from the start is told none. Each member stays
 * true while the reader types: the text after the code is given by its length, not by where it starts.
 */
export const documentContextParams = object({
  textDocument: object({ uri: string({ maxLength: 2048 }), version: number({ integer: true }) }),
  /** The line, from 0, where the reader's code starts. */
  firstLine: offset,
  /** The offset where the reader's code starts, in UTF-16 units. */
  codeStart: offset,
  /** The length of the hidden text after the reader's code, in UTF-16 units. */
  afterLength: offset,
  /** Each a path and a text; a run of the document has them too. */
  files: refine(array(object({ name: filePath, text: string() })), (files) =>
    pathClash(files.map(({ name }) => name)),
  ),
  /**
   * What the outputs are set to now (D265), by the output's id: the options and the parameters that a run of it
   * would be sent. Only for a package that `readsSettings`, and never on a remote.
   */
  settings: optional(
    record(object({ options: optional(record(choiceId)), args: optional(unknown()) })),
  ),
});
export type DocumentContextParams = Infer<typeof documentContextParams>;
/** The same without the version it is told for: what the document has, whatever is typed. */
export type DocumentContext = Omit<DocumentContextParams, "textDocument">;
/** What a document has that nobody told one of: no file, and all of its text the reader's. */
export const NO_CONTEXT: DocumentContext = /* @__PURE__ */ freeze({
  firstLine: 0,
  codeStart: 0,
  afterLength: 0,
  files: [],
});

const utf8Bytes = (text: string) => new TextEncoder().encode(text).length;

export const produceParams = refine(
  object({
    output: outputId,
    /** What the run evaluates: the open document, or `text` in its place. */
    textDocument: object({
      uri: string({ maxLength: 2048 }),
      /**
       * The text to evaluate where it is not the open document's: without the parts that ran in the
       * run's session already (D145), and without the earlier cells of the session that the open
       * document holds for reading (D201). `range` and the positions of the items are counted in it.
       */
      text: optional(string()),
      /** With `text`: the line of it, from 0, where the reader's code starts. */
      firstLine: optional(offset),
    }),
    trigger: oneOf(TRIGGERS),
    range: optional(range),
    /** The tests a page wrote for its exercise (D193), if it has any. */
    tests: optional(string()),
    /**
     * The parameters of this run (D52, D255): an object with each that the output declares in `params`, and beside
     * them what the page gave. For an output that declares none, the page's own, any JSON.
     */
    args: optional(unknown()),
    /**
     * The reader's input text (D84), at most 1 MiB; only for an output that `takes`
     * `stdin`.
     */
    stdin: optional(string({ maxLength: RUN_INPUT_LIMITS.stdinBytes })),
    /**
     * The program's arguments (D84), at most 64 of 4 KiB each, already split; only
     * for an output that `takes` `argv`.
     */
    argv: optional(
      array(string({ maxLength: RUN_INPUT_LIMITS.argvItemBytes }), {
        maxItems: RUN_INPUT_LIMITS.argvItems,
      }),
    ),
    /**
     * The reader's choices (D84): each option of the output, by its id, with the id of one of its
     * values, the default where the reader chose none. Only for an output that declares options.
     */
    options: optional(record(choiceId)),
    /** The session the run belongs to (D145); only for an output that declares `session`. */
    session: optional(sessionName),
  }),
  (p) => {
    if (p.stdin !== undefined && utf8Bytes(p.stdin) > RUN_INPUT_LIMITS.stdinBytes)
      return `stdin is longer than ${RUN_INPUT_LIMITS.stdinBytes} bytes`;
    if (p.argv?.some((a) => utf8Bytes(a) > RUN_INPUT_LIMITS.argvItemBytes))
      return `an argument is longer than ${RUN_INPUT_LIMITS.argvItemBytes} bytes`;
    if (p.options && Object.keys(p.options).length > 8) return "more than 8 options";
    if ((p.textDocument.firstLine === undefined) !== (p.textDocument.text === undefined))
      return "textDocument.text and textDocument.firstLine go together";
    return undefined;
  },
);
export type ProduceParams = Infer<typeof produceParams>;

/** Whether an output has something to ask the reader up front (D84, D255): input, a choice or a parameter. */
export const hasFields = (o: OutputDecl): boolean =>
  Boolean(o.takes?.length || o.options?.length || o.params?.length);

/** Whether an output keeps a session (D145), by its own key: one on `Object.prototype` is none. */
export const keepsSession = (decl: OutputDecl | undefined): boolean =>
  member(decl, "session") === true;

/**
 * What the output declares against what a run sends (D84, D145, D255): `stdin` and `argv`
 * only to an output that takes them, `options` only its own ids and values, `session`
 * only to an output that keeps one, and of `args` each declared parameter with a value of its own. The host checks before it sends, and a remote what any client
 * sent: whatever the values are, this returns and does not throw.
 */
export function checkRunInputs(
  decl: OutputDecl,
  params: {
    stdin?: unknown;
    argv?: unknown;
    options?: unknown;
    args?: unknown;
    session?: unknown;
  },
): string | undefined {
  if (params.session !== undefined && !keepsSession(decl))
    return `output ${decl.id} keeps no session`;
  if (params.stdin !== undefined && !decl.takes?.includes("stdin"))
    return `output ${decl.id} does not take stdin`;
  if (params.argv !== undefined && !decl.takes?.includes("argv"))
    return `output ${decl.id} does not take argv`;
  if (params.args !== undefined && decl.params?.length) {
    if (!isPlainObject(params.args)) return `args of ${decl.id} is not an object`;
    for (const param of decl.params) {
      if (!Object.hasOwn(params.args, param.id)) continue;
      const problem = paramProblem(param, params.args[param.id]);
      if (problem !== undefined) return `parameter ${param.id} of ${decl.id} ${problem}`;
    }
  }
  if (params.options === undefined) return undefined;
  if (typeof params.options !== "object" || params.options === null)
    return "options is not an object";
  const options = params.options as Record<string, unknown>;
  for (const id of Object.keys(options)) {
    const option = decl.options?.find((o) => o.id === id);
    if (!option) return `output ${decl.id} has no option ${id}`;
    const value = options[id];
    if (typeof value !== "string") return `option ${id} of ${decl.id} is not a string`;
    if (!option.values.some((v) => v.id === value))
      return `option ${id} of ${decl.id} has no value ${value}`;
  }
  return undefined;
}

/** The output's options, by its own key: ones on `Object.prototype` are none. */
const optionsIn = (decl: OutputDecl): readonly OutputOption[] =>
  (member(decl, "options") as readonly OutputOption[] | undefined) ?? [];

/**
 * Each of the output's options with its value, as a host sends them: the one given, else its default,
 * else its first. A worker knows neither the options nor their defaults: they are the manifest's.
 */
export function optionValues(
  decl: OutputDecl,
  given: Record<string, string> = {},
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const o of optionsIn(decl))
    out[o.id] =
      (Object.hasOwn(given, o.id) ? given[o.id] : undefined) ??
      o.default ??
      (o.values[0] as { id: string }).id;
  return out;
}

/**
 * The `args` of a run of the output (D255): each of its parameters, the one given if it is a value of the
 * parameter's and else the default, in the order they are declared in, and then what else was given. Those of an output that declares none are as given.
 */
export function paramValues(decl: OutputDecl, given?: unknown): unknown {
  if (!decl.params?.length || (given !== undefined && !isPlainObject(given))) return given;
  const args: Record<string, unknown> = { ...given };
  const own = Object.fromEntries(
    decl.params.map((param) => {
      const value = Object.hasOwn(args, param.id) ? args[param.id] : undefined;
      return [param.id, paramProblem(param, value) === undefined ? value : param.default];
    }),
  );
  // In the declaration's order, whoever set which: a worker may keep its answers by the text of `args`.
  return { ...own, ...args, ...own };
}

/**
 * What a page's `args` for an output say (D264): the values of the options that they name, and the rest, which are
 * its parameters. A value that the option does not have is left out, and so is one that a declared parameter does not
 * take: the run would be refused for it. `wrongSettings` names them.
 */
export function pageSettings(
  decl: OutputDecl,
  given: unknown,
): { options?: Record<string, string>; args?: unknown } {
  const declared = optionsIn(decl);
  const { params = [] } = decl;
  if (given === undefined) return {};
  if (declared.length + params.length === 0 || !isPlainObject(given))
    return params.length > 0 ? {} : { args: given };
  const options: Record<string, string> = {};
  const args = { ...given };
  for (const param of params)
    if (paramProblem(param, args[param.id]) !== undefined) delete args[param.id];
  for (const { id, values } of declared) {
    if (!Object.hasOwn(args, id)) continue;
    const value = values.find((one) => one.id === args[id]);
    if (value) options[id] = value.id;
    delete args[id];
  }
  return {
    ...(declared.length > 0 ? { options } : {}),
    ...(Object.keys(args).length > 0 ? { args } : {}),
  };
}

/** Each value of a page's `args` for an output that its option or parameter does not take, or undefined. */
export function wrongSettings(decl: OutputDecl, given: unknown): string | undefined {
  if (!isPlainObject(given)) return checkRunInputs(decl, { args: given });
  const options = optionsIn(decl);
  const wrong = Object.entries(given).flatMap(([id, value]) => {
    const one = { [id]: value };
    const isOption = options.some((option) => option.id === id);
    return checkRunInputs(decl, isOption ? { options: one } : { args: one }) ?? [];
  });
  return wrong.length > 0 ? wrong.join("; ") : undefined;
}

/** What a host sends an output of its settings when nobody set one: each option and parameter with its default. */
export const settingsOf = (
  decl: OutputDecl,
  given: { options?: Record<string, string> | undefined; args?: unknown } = {},
): { options?: Record<string, string>; args?: unknown } => {
  const args = paramValues(decl, given.args);
  return {
    ...(member(decl, "options") ? { options: optionValues(decl, given.options) } : {}),
    ...(args === undefined ? {} : { args }),
  };
};

export const produceResult = object({
  status: oneOf(["ok", "error"] as const),
  /** Items not streamed before the response. */
  items: optional(array(item)),
});
export type ProduceResult = Infer<typeof produceResult>;

export const itemsParams = object({
  /** The id of the `produce` or `action` request these belong to. */
  request: union([number({ integer: true }), string({ maxLength: 256 })]),
  items: array(item),
});
export type ItemsParams = Infer<typeof itemsParams>;

/**
 * A step of a request begins (D57): the host's time limit then applies to
 * each step, and a timeout names the one that ran too long.
 */
export const progressParams = object({
  /** The id of the `produce` or `action` request. */
  request: union([number({ integer: true }), string({ maxLength: 256 })]),
  /** The step, as the reader would name it: "the phrase at line 3". */
  step: string({ minLength: 1, maxLength: 200 }),
});
export type ProgressParams = Infer<typeof progressParams>;

export const actionParams = object({
  output: outputId,
  textDocument: object({ uri: string({ maxLength: 2048 }) }),
  /** The id of the item that offered it. */
  item: string({ maxLength: 256 }),
  action: string({ minLength: 1, maxLength: 64 }),
  args: optional(unknown()),
});
export type ActionParams = Infer<typeof actionParams>;

/** The host no longer shows items holding these refs, and left these sessions (D145). */
export const releaseParams = object({
  refs: array(string({ maxLength: 256 })),
  sessions: optional(array(sessionName, { maxItems: 64 })),
});

/** Forget one session (D145); without `session`, every one. */
export const resetParams = object({ session: optional(sessionName) });

/** The longest text of a reader's answer to `playground/input`, in UTF-16 code units. */
export const MAX_INPUT_TEXT_LENGTH: number = 65_536;

/**
 * The longest prompt of `playground/input`, in UTF-16 code units; `serve()` sends the end of a
 * longer one.
 */
export const MAX_INPUT_PROMPT_LENGTH: number = 1000;

/**
 * A running produce asks the reader for text (D145): `request` is that produce's id, `prompt`
 * what the program printed before it asked.
 */
export const inputParams = object({
  request: union([number({ integer: true }), string({ maxLength: 256 })]),
  prompt: optional(string({ maxLength: MAX_INPUT_PROMPT_LENGTH })),
});

/** The reader's answer: a line of text, or the end of their input. */
export const inputResult = union([
  object({ text: string({ maxLength: MAX_INPUT_TEXT_LENGTH }) }),
  object({ eof: literal(true) }),
]);
export type InputResult = Infer<typeof inputResult>;

/**
 * `initialize`'s `capabilities.experimental.playground`, from the host.
 * `features` (D84) lists the additions the host understands (`HOST_FEATURES`);
 * absent means none.
 */
export const clientCapability = object({
  version: literal(PROTOCOL_VERSION),
  kinds: array(kind),
  features: optional(featureList(MAX_FEATURES)),
});
export type ClientCapability = Infer<typeof clientCapability>;

/**
 * `InitializeResult.capabilities.experimental.playground`, from the server. The outputs are the
 * manifest's alone: a worker names none here.
 * `features` (D84) lists the additions the worker understands (docs/protocol.md §4.1 reserves
 * the names); absent means none.
 */
export const serverCapability = object({
  version: literal(PROTOCOL_VERSION),
  features: optional(featureList(MAX_FEATURES)),
});
export type ServerCapability = Infer<typeof serverCapability>;

/**
 * The parts of `initialize`'s params the protocol reads (D84): the host's
 * playground capability, and LSP's own `locale`, the language the page shows
 * its interface in. Other keys are LSP's.
 */
export const initializeParams = object({
  locale: optional(localeTag),
  capabilities: optional(
    object({ experimental: optional(object({ playground: optional(clientCapability) })) }),
  ),
});

/** The features one side named in what it sent at `initialize`, unread: own members only. */
export const featuresNamed = (value: unknown): unknown =>
  member(value, "capabilities", "experimental", "playground", "features");

/**
 * The features the host named in `initialize`'s params, and its locale. A list
 * that is not valid counts as none: nothing is sent that was not named.
 */
export function hostNegotiation(params: unknown): { features: string[]; locale?: string } {
  const out: { features: string[]; locale?: string } = { features: [] };
  const locale = member(params, "locale");
  if (isLocaleTag(locale)) out.locale = locale;
  const features = featuresNamed(params);
  if (features !== undefined && is(featureList(MAX_FEATURES), features)) out.features = features;
  return out;
}

/**
 * The item kinds the host renders, from `initialize`'s params: each entry of the list that names a
 * kind this version knows or a package's own (`application/vnd.<name>+json`); a later version's
 * kind is left out, and the rest kept (version 1 adds kinds, docs/protocol.md section 7). None if
 * there is no list. Apart from `hostNegotiation`, which the kernel reads too: only a worker needs
 * the kinds.
 */
export function hostKinds(params: unknown): string[] {
  const kinds = member(params, "capabilities", "experimental", "playground", "kinds");
  return Array.isArray(kinds) ? kinds.filter((k): k is string => is(kind, k)) : [];
}

/** The features the worker named in its `initialize` result; none if the list is not valid. */
export function workerFeatures(result: unknown): string[] {
  const features = featuresNamed(result);
  return features !== undefined && is(featureList(MAX_FEATURES), features) ? features : [];
}

/** The definitions `lazy` refers to, for the JSON Schema documents. */
export const DEFS: Record<string, Schema<unknown>> = { Tree: treeNode() };
