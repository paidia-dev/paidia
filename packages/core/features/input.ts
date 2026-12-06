/**
 * The `input` feature (docs/plan.md D91): what a reader gives a run up front. An output that
 * `takes` `stdin` or `argv`, or declares `options`, gets a field for each (drawn by
 * `view/input-fields.ts`); this feature holds the values, the snapshot's `input` key, and hands
 * them to the model for every run of that output. The model sends only what the output
 * declares, and a value a call of `run()` names itself wins over the field's.
 *
 * Where each value comes from:
 * - `argv` starts as the site's `argv` option (the element's attribute, a fence's `argv`, a block's
 *   `data-pg-argv`) and is then the reader's; it is never stored and never in a share link, so
 *   no stored program or link can pass arguments the page did not write;
 * - `stdin` and the chosen options start empty and are kept with the code where `storage` and
 *   `share` are on, as the reader's input.
 *
 * The facade loads it once the package is in and an output declares input; a page with no such
 * output downloads nothing of it.
 */
import type { OutputDecl } from "../../protocol/index.ts";
import { builtin } from "../model/internals.ts";
import type { InputKeys, InputValues } from "../model/types.ts";
import type { ProgramInput } from "../storage.ts";

/** What `loadFeature("input")` gives. */
export interface InputApi {
  /** Sets fields of an output; the fields and storage follow. */
  set(output: string, values: Partial<InputValues>): void;
  /** What a program keeps beside its code: `stdin` and the chosen options, never `argv`. */
  carried(): ProgramInput | undefined;
  /** Takes what a loaded program carried (none: back to the start). */
  take(found: unknown): void;
}

declare module "../model/feature.ts" {
  interface FeatureApis {
    input: InputApi;
  }
}

/** Whether an output has something to ask the reader. */
export const asksInput = (decl: OutputDecl): boolean =>
  (decl.takes?.length ?? 0) > 0 || (decl.options?.length ?? 0) > 0;

/**
 * The arguments of a command line, as a shell without expansion reads them: words split at
 * spaces, `'…'` literal, `"…"` with `\"` and `\\`, a backslash outside quotes takes the next
 * character. The worker gets the list; it never parses a line (docs/protocol.md §5.2).
 */
export function splitArgv(line: string): string[] {
  const out: string[] = [];
  let word = "";
  // A word is begun by any character or a pair of quotes, so `""` is an empty argument.
  let begun = false;
  let quote: string | undefined;
  const end = () => {
    if (begun) out.push(word);
    word = "";
    begun = false;
  };
  for (let i = 0; i < line.length; i++) {
    const c = line.charAt(i);
    if (quote === "'") {
      if (c === "'") quote = undefined;
      else word += c;
    } else if (quote === '"') {
      const next = line.charAt(i + 1);
      if (c === '"') quote = undefined;
      else if (c === "\\" && (next === '"' || next === "\\")) word += line.charAt(++i);
      else word += c;
    } else if (c === "'" || c === '"') {
      quote = c;
      begun = true;
    } else if (c === "\\" && i + 1 < line.length) {
      word += line.charAt(++i);
      begun = true;
    } else if (/\s/.test(c)) end();
    else {
      word += c;
      begun = true;
    }
  }
  end();
  return out;
}

const INPUT_ID = /^[a-z][a-z0-9-]{0,31}$/;

/**
 * The input of a program from outside (a link), cut to what a run may carry: at most 16 outputs
 * and options of 8, ids as the protocol names them, `stdin` under 1 MiB. Anything else is dropped.
 */
export function cleanInput(raw: unknown): ProgramInput | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const out: ProgramInput = {};
  for (const [id, value] of Object.entries(raw).slice(0, 16)) {
    if (!INPUT_ID.test(id) || typeof value !== "object" || value === null) continue;
    const { stdin, options } = value as { stdin?: unknown; options?: unknown };
    const entry: ProgramInput[string] = {};
    if (typeof stdin === "string" && stdin.length <= 262_144) entry.stdin = stdin;
    if (typeof options === "object" && options !== null) {
      const kept = Object.entries(options)
        .slice(0, 8)
        .filter(
          (o): o is [string, string] =>
            INPUT_ID.test(o[0]) && typeof o[1] === "string" && INPUT_ID.test(o[1]),
        );
      if (kept.length > 0) entry.options = Object.fromEntries(kept);
    }
    if (entry.stdin !== undefined || entry.options) out[id] = entry;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export const input = /* @__PURE__ */ builtin<InputApi>("input", (host) => {
  const core = host.core;
  const model = host.model;
  const outputs = (): readonly OutputDecl[] => model.outputs.filter(asksInput);
  const initial = (): Record<string, InputValues> =>
    Object.fromEntries(
      outputs().map((o) => [
        o.id,
        {
          stdin: "",
          argv: core.options.argv ?? "",
          options: {},
        } satisfies InputValues,
      ]),
    );
  const slice = host.slice<InputKeys>({ input: initial() });

  /** Fields for an output that asks, once the package says which do: now, and when it binds. */
  const ensure = (): void => {
    const now = slice.get().input;
    const missing = outputs().filter((o) => !now[o.id]);
    if (missing.length > 0) slice.set({ input: { ...initial(), ...now } });
  };

  const set = (output: string, values: Partial<InputValues>): void => {
    ensure();
    const now = slice.get().input;
    const was = now[output];
    if (!was) return;
    slice.set({ input: { ...now, [output]: { ...was, ...values } } });
    // Storage keeps the reader's input as it keeps an edit of the code.
    model.dispatchEvent(new CustomEvent("playground-input"));
  };

  const carried = (): ProgramInput | undefined => {
    const kept: ProgramInput = {};
    for (const [id, v] of Object.entries(slice.get().input)) {
      const entry: ProgramInput[string] = {
        ...(v.stdin === "" ? {} : { stdin: v.stdin }),
        ...(Object.keys(v.options).length === 0 ? {} : { options: v.options }),
      };
      if (Object.keys(entry).length > 0) kept[id] = entry;
    }
    return Object.keys(kept).length > 0 ? kept : undefined;
  };

  const take = (raw: unknown): void => {
    ensure();
    const found = cleanInput(raw);
    const next = initial();
    for (const decl of outputs()) {
      const entry = found?.[decl.id];
      const into = next[decl.id];
      if (!entry || !into) continue;
      const options: Record<string, string> = {};
      // Only what the output declares, as the model would send it.
      for (const [id, value] of Object.entries(entry.options ?? {}))
        if (decl.options?.find((o) => o.id === id)?.values.some((x) => x.id === value))
          options[id] = value;
      next[decl.id] = {
        ...into,
        stdin: decl.takes?.includes("stdin") ? (entry.stdin ?? "") : "",
        options,
      };
    }
    slice.set({ input: next });
  };

  core.engine({
    bind: ensure,
    // What the fields hold under what the call named: stdin when not empty, argv when it has a word.
    inputs(output, given) {
      const v = slice.get().input[output];
      if (!v) return given;
      const argv = splitArgv(v.argv);
      const options = { ...v.options, ...given.options };
      return {
        ...given,
        ...(given.stdin === undefined && v.stdin !== "" ? { stdin: v.stdin } : {}),
        ...(given.argv === undefined && argv.length > 0 ? { argv } : {}),
        ...(Object.keys(options).length > 0 ? { options } : {}),
      };
    },
    // The page's text again: the page's `argv`, nothing typed.
    reset() {
      slice.set({ input: initial() });
      return undefined;
    },
  });

  return { set, carried, take };
});
