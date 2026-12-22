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
 * - `stdin` starts as the site's `stdin` option (a part fence's `<template data-stdin>`, D152), the
 *   chosen options empty; both are then the reader's, kept with the code where `storage` and
 *   `share` are on, as the reader's input.
 *
 * The fields are the site's choice: the table loads it only for a playground with the `inputs`
 * option (the element's `inputs` attribute, a fence's `inputs`) once the package is in and an
 * output declares input. Without it nothing is drawn, nothing stored or shared is applied, and a
 * run sends only the page's own `argv`.
 */
import type { Manifest, OutputDecl } from "../../protocol/index.ts";
import { variantsAt } from "../../protocol/roles.ts";
import { coreFeature } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";
import type { InputKeys, InputKind, InputValues } from "../model/types.ts";
import type { ProgramInput } from "../storage.ts";
import { splitArgv } from "../argv.ts";

/** What `feature("input")` gives. */
export interface InputApi {
  /** Sets fields of an output; the fields and storage follow. */
  set(output: string, values: Partial<Omit<InputValues, "asks">>): void;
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

const INPUT_ID = /^[a-z][a-z0-9-]{0,31}$/;

/** `record[key]` if it is the record's own: nothing on `Object.prototype` is a value. */
const ownValue = <T extends object, K extends keyof T & string>(
  record: T,
  key: K,
): T[K] | undefined => (Object.hasOwn(record, key) ? record[key] : undefined);

/**
 * The input of a program from outside (a link), cut to what a run may carry: at most 16 outputs
 * and options of 8, ids as the protocol names them, `stdin` under 1 MiB. Anything else is dropped.
 * Only own keys are read, so a key on `Object.prototype` is no output, `stdin` or option.
 */
export function cleanInput(raw: unknown): ProgramInput | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const out: ProgramInput = {};
  for (const [id, value] of Object.entries(raw).slice(0, 16)) {
    if (!INPUT_ID.test(id) || typeof value !== "object" || value === null) continue;
    const stdin = ownValue(value as Record<string, unknown>, "stdin");
    const options = ownValue(value as Record<string, unknown>, "options");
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

/**
 * Whether a program can ask the reader while it runs (D97): the worker that runs the outputs
 * declares `input`, in the variant at `variant` or, with `remote`, for the remote it runs on.
 */
export const canAsk = (
  { workers }: Pick<Manifest, "workers">,
  variant: number,
  remote: boolean,
): boolean => {
  const variants = variantsAt({ workers }, variant);
  return workers.some(
    (w, i) =>
      w.serves.includes("outputs") &&
      (remote && w.remote ? w.remote : variants[i])?.features?.includes("input") === true,
  );
};

export const input = coreFeature({
  name: "input",
  install: (host: FeatureHost): InputApi => {
    const model = host.model;
    const outputs = (): readonly OutputDecl[] => model.outputs.filter(asksInput);
    /** The kinds of field the page asked for: `inputs` is `true` for all, or a list. */
    const kinds = (): readonly InputKind[] => {
      const inputs = host.options().inputs;
      return inputs === true ? ["stdin", "argv", "options"] : inputs || [];
    };
    const asks = (): boolean => {
      const pkg = host.package();
      const remote = model.state.remote;
      const away = remote !== undefined && remote.status !== "unused" && !remote.check;
      return pkg !== undefined && canAsk(pkg.manifest, pkg.variant, away);
    };
    const initial = (): Record<string, InputValues> =>
      Object.fromEntries(
        outputs().map((o) => [
          o.id,
          {
            kinds: kinds(),
            stdin: o.takes?.includes("stdin") ? (host.options().stdin ?? "") : "",
            argv: host.options().argv ?? "",
            options: {},
            asks: asks(),
          } satisfies InputValues,
        ]),
      );
    const slice = host.slice<InputKeys>({ input: initial() });

    /** Fields for an output that asks, once the package says which do: now, and when it is loaded. */
    const ensure = (): void => {
      const now = slice.get().input;
      const missing = outputs().filter((o) => !ownValue(now, o.id));
      if (missing.length > 0) slice.set({ input: { ...initial(), ...now } });
    };

    const set: InputApi["set"] = (output, values) => {
      ensure();
      const now = slice.get().input;
      const was = ownValue(now, output);
      if (!was) return;
      slice.set({ input: { ...now, [output]: { ...was, ...values } } });
      // Storage keeps the reader's input as it keeps an edit of the code.
      host.emit("playground-input", { output });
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
        const entry = found && ownValue(found, decl.id);
        const into = ownValue(next, decl.id);
        if (!entry || !into) continue;
        const options: Record<string, string> = {};
        // Only what the output declares, as the model would send it.
        for (const [id, value] of Object.entries(ownValue(entry, "options") ?? {}))
          if (decl.options?.find((o) => o.id === id)?.values.some((x) => x.id === value))
            options[id] = value;
        next[decl.id] = {
          ...into,
          stdin: decl.takes?.includes("stdin") ? (ownValue(entry, "stdin") ?? into.stdin) : "",
          options,
        };
      }
      slice.set({ input: next });
    };

    // Installed before the package is in (`use()`), the fields come with it.
    void model.ready.then(ensure, () => {});
    // The engine may start another variant than the one first chosen.
    host.engine.onReady(() => {
      const now = Object.entries(slice.get().input);
      const next = asks();
      if (now.some(([, v]) => v.asks !== next))
        slice.set({ input: Object.fromEntries(now.map(([id, v]) => [id, { ...v, asks: next }])) });
    });
    // What the fields hold under what the call named: stdin when not empty, argv when it has a word.
    host.run.inputs((output, given) => {
      const v = ownValue(slice.get().input, output);
      if (!v) return given;
      const argv = splitArgv(v.argv);
      const options = { ...v.options, ...given.options };
      return {
        ...given,
        ...(given.stdin === undefined && v.stdin !== "" ? { stdin: v.stdin } : {}),
        ...(given.argv === undefined && argv.length > 0 ? { argv } : {}),
        ...(Object.keys(options).length > 0 ? { options } : {}),
      };
    });
    // The page's text again: the page's `argv` and `stdin`, nothing typed. What was typed comes
    // back with `undoReset()` (D171), in the fields as they are asked for then.
    host.onReset(() => {
      const was = slice.get().input;
      const page = initial();
      slice.set({ input: page });
      const values = ({ stdin, argv, options }: InputValues) => ({ stdin, argv, options });
      const typed = Object.entries(was).some(([id, v]) => {
        const p = ownValue(page, id);
        return !p || JSON.stringify(values(v)) !== JSON.stringify(values(p));
      });
      if (!typed) return;
      return () => {
        const back = Object.entries(slice.get().input).map(([id, v]) => {
          const own = ownValue(was, id);
          return [id, own ? { ...v, ...values(own) } : v];
        });
        slice.set({ input: Object.fromEntries(back) });
      };
    });

    return { set, carried, take };
  },
});
