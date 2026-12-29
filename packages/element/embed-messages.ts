/**
 * What the framed embed's two sides say to each other (docs/plan.md D101): the framing page's
 * client (`embed-frame.ts`) and the page `embed/index.html` of a built directory, in its frame
 * (`embed-page.ts`). One frozen table: each message's type, who sends it, its shape and, for a
 * call, the shape of its answer. Both sides read every message with `readMessage`, before
 * anything uses it; an unknown type, a message from the wrong side and a wrong shape are dropped
 * with one console warning per reason (`dropper`).
 *
 * - The page says `ready` (id 0) once it listens, with the table's `version` (`EMBED_VERSION`). A
 *   change of any message's shape is a new version; the client fails on another one.
 * - The parent calls: `run`, `setCode`, `getCode`, each with an id of its own; the page answers
 *   `result` (the call's `value`, checked by the client against the call's `result`) or `error`
 *   with the same id.
 * - The page tells `event`s (`EMBED_EVENTS`: `input`, `output`, `resize`), each with an id of its own.
 *
 * The URL's fragment is the page's first word (`fragmentOf`, `readFragment`): the language, the
 * code, the reader's language, the editor and the toolbar. A message's shape is exact; a fragment
 * may have keys this release does not know, which it leaves out. No message and no fragment names a
 * remote, a base, a sandbox setting or anything else the page would configure: the page runs at the
 * default.
 */
import { EDITORS } from "../data/attributes.ts";
import { contentValue } from "../data/fence.ts";
import { OUTPUT_STATUSES } from "../data/snapshot.ts";
import { freeze } from "../protocol/freeze.ts";
import {
  array,
  type Infer,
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
  validate,
} from "../protocol/schema.ts";

/** Who sends a message: the framing page, or the framed embed's page. */
export type Side = "parent" | "page";

/** The longest code a fragment or a message carries, in UTF-16 units. */
export const MAX_CODE = 1 << 20;

/** The version of this table, which `ready` carries: a change of a message's shape is a new one. */
export const EMBED_VERSION = 1;

/** How long a call waits for its answer by default, in milliseconds. */
export const CALL_TIMEOUT_MS = 10_000;

const strict = { strict: true } as const;
const id = number({ integer: true, minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const code = string({ maxLength: MAX_CODE });
/** A language package's name or alias, as the `language` attribute takes it. */
const language = string({ minLength: 1, maxLength: 64, pattern: /^[A-Za-z0-9][\w.+#-]*$/ });
/** A BCP 47 language tag, for the texts the reader meets. */
const lang = string({
  minLength: 2,
  maxLength: 35,
  pattern: /^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$/,
});
/** The `editor` and the `toolbar` attribute, each by the check that a page's content passes (D139). */
const editor = oneOf(EDITORS);
const toolbar = refine(string({ maxLength: 1000 }), (value) =>
  contentValue("toolbar", value) === undefined ? "not a list of controls' names" : undefined,
);
/** An output's id, as a manifest names it. */
const outputId = string({ pattern: /^[a-z][a-z0-9-]{0,63}$/ });
const failure = object(
  { code: string({ minLength: 1, maxLength: 64 }), message: string({ maxLength: 4000 }) },
  strict,
);

/** What a run comes to, by output: its status, and its error when it failed. */
const runResult = object(
  { outputs: record(object({ status: oneOf(OUTPUT_STATUSES), error: optional(failure) }, strict)) },
  strict,
);

/** The events the page tells, by name: each detail's shape. */
export const EMBED_EVENTS = freeze({
  /** The reader edited the code: its text, as the element's `input` event. */
  input: object({ value: code }, strict),
  /** An output's run ended: its status. */
  output: object({ output: outputId, status: oneOf(OUTPUT_STATUSES) }, strict),
  /**
   * What the page shows became another height, in CSS pixels: never 0, which would hide the frame,
   * and a hidden frame's page is not laid out again.
   */
  resize: object({ height: number({ integer: true, minimum: 1, maximum: 1 << 24 }) }, strict),
});

export type EmbedEventName = keyof typeof EMBED_EVENTS;
export type EmbedEventDetail<N extends EmbedEventName> = Infer<(typeof EMBED_EVENTS)[N]>;

/** An event message of each name, as one schema. */
const event = union(
  (Object.keys(EMBED_EVENTS) as EmbedEventName[]).map((name) =>
    object({ type: literal("event"), id, name: literal(name), detail: EMBED_EVENTS[name] }, strict),
  ),
) as Schema<
  {
    [N in EmbedEventName]: { type: "event"; id: number; name: N; detail: EmbedEventDetail<N> };
  }[EmbedEventName]
>;

interface Row {
  readonly from: Side;
  readonly message: Schema<{ type: string; id: number }>;
  /** A call's answer: what `value` of its `result` must be. */
  readonly result?: Schema<unknown>;
}

/** Every message, by type. */
export const EMBED_MESSAGES = freeze({
  ready: {
    from: "page",
    // Any version reads, so that the client can name a mismatch rather than drop it.
    message: object(
      { type: literal("ready"), id: literal(0), version: number({ integer: true, minimum: 1 }) },
      strict,
    ),
  },
  run: {
    from: "parent",
    // As the element's `run(output)`: one output, or several.
    message: object(
      {
        type: literal("run"),
        id,
        output: optional(union([outputId, array(outputId, { maxItems: 64 })])),
      },
      strict,
    ),
    result: runResult,
  },
  setCode: {
    from: "parent",
    message: object({ type: literal("setCode"), id, code }, strict),
    result: literal(null),
  },
  getCode: {
    from: "parent",
    message: object({ type: literal("getCode"), id }, strict),
    result: code,
  },
  event: { from: "page", message: event },
  result: {
    from: "page",
    message: object({ type: literal("result"), id, value: unknown() }, strict),
  },
  error: {
    from: "page",
    message: object(
      {
        type: literal("error"),
        id,
        code: string({ minLength: 1, maxLength: 64 }),
        message: string({ maxLength: 4000 }),
      },
      strict,
    ),
  },
} as const satisfies Record<string, Row>);

type Table = typeof EMBED_MESSAGES;
export type EmbedType = keyof Table;
/** A message of one of `types`, as its row's schema gives it. */
export type EmbedMessage<T extends EmbedType = EmbedType> = {
  [K in T]: Infer<Table[K]["message"]>;
}[T];
/** The types a call has: those with a `result`. */
export type CallType = {
  [K in EmbedType]: Table[K] extends { result: Schema<unknown> } ? K : never;
}[EmbedType];
/** What a call's answer holds. */
export type CallResult<T extends CallType> = Infer<Table[T]["result"]>;
/** The types `from` sends. */
export type SentBy<S extends Side> = {
  [K in EmbedType]: Table[K]["from"] extends S ? K : never;
}[EmbedType];

export type Reading<S extends Side> =
  | { ok: true; message: EmbedMessage<SentBy<S>> }
  | { ok: false; reason: string };

/**
 * `data` as a message `from` sends, or why it is none: its type is no row's (an own `type`
 * only), the other side sends that type, or it has the wrong shape. The message is returned as
 * it came, typed, never copied: `postMessage` made it a copy already.
 */
export function readMessage<S extends Side>(from: S, data: unknown): Reading<S> {
  const type =
    typeof data === "object" && data !== null && Object.hasOwn(data, "type")
      ? (data as { type: unknown }).type
      : undefined;
  if (typeof type !== "string" || !Object.hasOwn(EMBED_MESSAGES, type))
    return { ok: false, reason: "a message of no known type" };
  const row: Row = EMBED_MESSAGES[type as EmbedType];
  if (row.from !== from)
    return { ok: false, reason: `a message of type ${type} from the wrong side` };
  if (!validate(row.message, data).ok)
    return { ok: false, reason: `a message of type ${type} of the wrong shape` };
  return { ok: true, message: data as EmbedMessage<SentBy<S>> };
}

/** Whether `value` is what a call of `type` answers. */
export function isAnswer<T extends CallType>(type: T, value: unknown): value is CallResult<T> {
  return validate(EMBED_MESSAGES[type].result as Schema<unknown>, value).ok;
}

/**
 * A warning for each reason a message was dropped, once: a page that floods the channel fills
 * no console.
 */
export function dropper(who: string): (reason: string) => void {
  const told = new Set<string>();
  return (reason) => {
    if (told.has(reason)) return;
    told.add(reason);
    console.warn(`${who}: dropped ${reason}`);
  };
}

/** Whether `value` is a language tag the fragment takes as `lang`. */
export function isLang(value: string): boolean {
  return validate(lang, value).ok;
}

/** What the page reads from its URL's fragment, by key: a key more is a row more. */
const FRAGMENT = {
  language,
  code: optional(code),
  lang: optional(lang),
  editor: optional(editor),
  toolbar: optional(toolbar),
  /** As CSS's property, for a page that is always light or always dark, and cannot give its `<iframe>` that. */
  "color-scheme": optional(oneOf(["light", "dark"])),
} as const;
const fragment = object(FRAGMENT, strict);
export type EmbedFragment = Infer<typeof fragment>;
export type EmbedKey = keyof EmbedFragment;

/** The fragment of the page's URL for `value`: `#language=…&code=…`, URL-encoded. */
export function fragmentOf(value: { [K in EmbedKey]?: EmbedFragment[K] | undefined }): string {
  const params = new URLSearchParams();
  for (const key of Object.keys(FRAGMENT) as EmbedKey[]) {
    const given = value[key];
    if (given !== undefined) params.set(key, given);
  }
  return `#${params}`;
}

/** A fragment read, with the keys left out of it; or the key that keeps it from being read, and why. */
export type FragmentReading =
  | { ok: true; value: EmbedFragment; unknown: string[] }
  | { ok: false; key: EmbedKey; problem: "missing" | "twice" | "value" };

/**
 * The page's fragment, read: each key of `FRAGMENT` at most once and of its shape. A key it does
 * not have is left out, however often it is there: an address stays for years in the pages that
 * hold it, and one written for a newer release shows on an older one what that one knows.
 */
export function readFragment(hash: string): FragmentReading {
  const entries = [...new URLSearchParams(hash.replace(/^#/, ""))];
  const known = entries.filter(([key]) => Object.hasOwn(FRAGMENT, key));
  const value = Object.fromEntries(known);
  for (const key of Object.keys(FRAGMENT) as EmbedKey[]) {
    const times = known.filter(([name]) => name === key).length;
    if (times > 1) return { ok: false, key, problem: "twice" };
    if (times === 0 && !("optional" in FRAGMENT[key]))
      return { ok: false, key, problem: "missing" };
    if (times === 1 && !validate<unknown>(FRAGMENT[key], value[key]).ok)
      return { ok: false, key, problem: "value" };
  }
  const unknown = entries.map(([key]) => key).filter((key) => !Object.hasOwn(FRAGMENT, key));
  return { ok: true, value: value as EmbedFragment, unknown: [...new Set(unknown)] };
}
