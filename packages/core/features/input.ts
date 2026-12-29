/**
 * The `input` feature (docs/plan.md D91, D255): what a reader gives a run up front. An output that
 * `takes` `stdin` or `argv`, or declares `options` or `params`, gets a field for each (drawn by
 * `view/input-fields.ts`); this feature makes the values, the snapshot's `input` key, and hands
 * them to the model for every run of that output. The model sends only what the output
 * declares, and a value a call of `run()` names itself wins over the field's.
 *
 * A field the reader left alone has the page's value as it is now, so `update()` reaches it; one they
 * typed in or chose from has theirs, while `inputs` asks for its kind (D220). It is a derived slice: the
 * feature keeps only what the reader gave. Where each value comes from:
 * - `argv` is the site's `argv` option (the element's attribute, a fence's `argv`, a block's
 *   `data-pg-argv`) until the reader types; theirs is never stored and never in a share link, so
 *   no stored program or link can pass arguments the page did not write;
 * - `stdin` is the site's `stdin` option (a part fence's `<template data-stdin>`, D152), the
 *   chosen options empty; the reader's are kept with the code where `storage` and `share` are on;
 * - a parameter is what the page's `args` give the output, else the default; its field comes with those of
 *   the options, and the reader's are kept as theirs are. The model weighs them with the page's
 *   (`CorePort.params`).
 *
 * The fields are the site's choice: the table loads it only for a playground with the `inputs`
 * option (the element's `inputs` attribute, a fence's `inputs`) once the package is in and an
 * output declares input. Without it nothing is drawn, nothing stored or shared is applied, and a
 * run sends only the page's own `argv`.
 */
import {
  hasFields,
  type Manifest,
  type OutputDecl,
  paramProblem,
  type ParamValue,
  paramValues,
} from "../../protocol/index.ts";
import { variantsAt } from "../../protocol/roles.ts";
import { type CorePort, coreFeature } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";
import type { InputKeys, InputKind, InputValues } from "../model/types.ts";
import type { ProgramInput } from "../storage.ts";
import { splitArgv } from "../argv.ts";

/** What a reader can give an output. */
type Field = InputKind | "params";

/** What `feature("input")` gives. */
export interface InputApi {
  /**
   * Sets fields of an output as the reader does; the fields and storage follow. `undefined` gives a
   * field the page's own value again. Of `params` only those named change, each to a value that the
   * output declares.
   */
  set(output: string, values: { [K in InputKind | "params"]?: InputValues[K] | undefined }): void;
  /** What a program keeps beside its code: the `stdin`, options and parameters the reader gave, never `argv`. */
  carried(): ProgramInput | undefined;
  /** Takes what a loaded program carried (none: the page's values again). */
  take(found: unknown): void;
}

declare module "../model/feature.ts" {
  interface FeatureApis {
    input: InputApi;
  }
}

const INPUT_ID = /^[a-z][a-z0-9-]{0,31}$/;
const PARAM_ID = /^[a-z][A-Za-z0-9_-]{0,31}$/;

/** `record[key]` if it is the record's own: nothing on `Object.prototype` is a value. */
const ownValue = <T extends object, K extends keyof T & string>(
  record: T,
  key: K,
): T[K] | undefined => (Object.hasOwn(record, key) ? record[key] : undefined);

/**
 * The input of a program from outside (a link), cut to what a run may carry: at most 16 outputs
 * and options and parameters of 8 each, ids as the protocol names them, `stdin` under 1 MiB. Anything else is
 * dropped. Only own keys are read, so a key on `Object.prototype` is no output, `stdin` or option.
 */
export function cleanInput(raw: unknown): ProgramInput | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const out: ProgramInput = {};
  for (const [id, value] of Object.entries(raw).slice(0, 16)) {
    if (!INPUT_ID.test(id) || typeof value !== "object" || value === null) continue;
    const stdin = ownValue(value as Record<string, unknown>, "stdin");
    const options = ownValue(value as Record<string, unknown>, "options");
    const params = ownValue(value as Record<string, unknown>, "params");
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
    if (typeof params === "object" && params !== null) {
      const kept = Object.entries(params)
        .slice(0, 8)
        .filter(
          (p): p is [string, ParamValue] =>
            PARAM_ID.test(p[0]) &&
            (typeof p[1] === "string"
              ? p[1].length <= 4096
              : typeof p[1] === "number" || typeof p[1] === "boolean"),
        );
      if (kept.length > 0) entry.params = Object.fromEntries(kept);
    }
    if (Object.keys(entry).length > 0) out[id] = entry;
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

/** What the reader gave an output; a field they left alone is not there, nor a parameter. */
type Given = Partial<Pick<InputValues, Field>>;

const KINDS = ["stdin", "argv", "options"] as const satisfies readonly InputKind[];

/** Of `values` those that are a value of a parameter that the output declares. */
const paramsOf = (decl: OutputDecl, values: unknown): Record<string, ParamValue> =>
  Object.fromEntries(
    (decl.params ?? []).flatMap((param) => {
      const value = ownValue(Object(values) as Record<string, unknown>, param.id);
      return paramProblem(param, value) === undefined ? [[param.id, value as ParamValue]] : [];
    }),
  );

export const input = coreFeature({
  name: "input",
  install: (host: FeatureHost, core: CorePort): InputApi => {
    const model = host.model;
    /** What the reader typed and chose, by output. */
    let given: ReadonlyMap<string, Given> = new Map();

    /** The fields that the page shows. */
    const shown = (): readonly InputKind[] => {
      const { inputs } = host.options();
      return inputs === true ? KINDS : inputs || [];
    };
    // What a run is told and a result weighed by: the reader's, while the page shows the fields.
    core.params((output) => (shown().includes("options") ? given.get(output)?.params : undefined));

    /** Each output's fields: the page's values as the options are now, and what the reader gave over them. */
    const fields = (): Record<string, InputValues> => {
      const page = host.options();
      const kinds = shown();
      const pkg = host.package();
      const { remote } = model.state;
      // While the reader is asked, a Run that goes there names the host.
      const away =
        remote !== undefined &&
        remote.status !== "unused" &&
        (remote.status !== "consent" || remote.namesHost === true);
      const asks = pkg !== undefined && canAsk(pkg.manifest, pkg.variant, away);
      return Object.fromEntries(
        model.outputs.filter(hasFields).map((decl) => {
          const reader = given.get(decl.id) ?? {};
          /** The reader's, while the page shows the field. */
          const typed = <K extends Field>(field: K): InputValues[K] | undefined =>
            kinds.includes(field === "params" ? "options" : field)
              ? ownValue(reader, field)
              : undefined;
          return [
            decl.id,
            {
              kinds,
              stdin: decl.takes?.includes("stdin") ? (typed("stdin") ?? page.stdin ?? "") : "",
              argv: typed("argv") ?? page.argv ?? "",
              options: typed("options") ?? {},
              params: paramsOf(
                decl,
                paramValues(decl, {
                  ...paramsOf(decl, page.args && ownValue(page.args, decl.id)),
                  ...typed("params"),
                }),
              ),
              asks,
            } satisfies InputValues,
          ];
        }),
      );
    };
    const slice = host.slice<InputKeys>({ input: {} }, () => ({ input: fields() }));
    /** What each output's run is sent of the fields but the parameters, which the model weighs: one text to compare. */
    const sent = (): Map<string, string> =>
      new Map(
        Object.entries(fields()).map(([id, { stdin, argv, options }]) => [
          id,
          JSON.stringify([stdin, argv, options]),
        ]),
      );
    const give = (next: ReadonlyMap<string, Given>, reset = false): void => {
      const before = sent();
      core.changeParams(() => {
        given = next;
      });
      slice.set({});
      for (const [id, now] of sent()) if (before.get(id) !== now) core.renew(id, reset);
    };

    const set: InputApi["set"] = (output, values) => {
      const decl = model.outputs.find((o) => o.id === output);
      if (!decl || !hasFields(decl)) return;
      const was = given.get(output) ?? {};
      const now: Given = { ...was };
      for (const field of [...KINDS, "params"] as const) {
        if (!Object.hasOwn(values, field)) continue;
        // One parameter at a time: the others still follow the page.
        const value =
          field === "params" && values.params
            ? { ...was.params, ...paramsOf(decl, values.params) }
            : values[field];
        if (value === undefined) delete now[field];
        else Object.assign(now, { [field]: value });
      }
      give(new Map(given).set(output, now));
      // Storage keeps the reader's input as it keeps an edit of the code.
      host.emit("playground-input", { output });
    };

    const carried = (): ProgramInput | undefined => {
      const { stdin: page = "" } = host.options();
      const kept: ProgramInput = {};
      for (const [id, entered] of given) {
        const stdin = ownValue(entered, "stdin");
        const options = ownValue(entered, "options");
        const params = ownValue(entered, "params");
        const some = <T extends object>(held: T | undefined): held is T =>
          held !== undefined && Object.keys(held).length > 0;
        const entry: ProgramInput[string] = {
          // A field that says what the page's does follows the page.
          ...(stdin === undefined || stdin === page ? {} : { stdin }),
          ...(some(options) ? { options } : {}),
          ...(some(params) ? { params } : {}),
        };
        if (Object.keys(entry).length > 0) kept[id] = entry;
      }
      return Object.keys(kept).length > 0 ? kept : undefined;
    };

    const take = (raw: unknown): void => {
      const found = cleanInput(raw);
      const next = new Map<string, Given>();
      for (const decl of model.outputs.filter(hasFields)) {
        const entry = found && ownValue(found, decl.id);
        if (!entry) continue;
        const stdin = decl.takes?.includes("stdin") ? ownValue(entry, "stdin") : undefined;
        const options: Record<string, string> = {};
        // Only what the output declares, as the model would send it.
        for (const [id, value] of Object.entries(ownValue(entry, "options") ?? {}))
          if (decl.options?.find((o) => o.id === id)?.values.some((x) => x.id === value))
            options[id] = value;
        const params = paramsOf(decl, ownValue(entry, "params"));
        next.set(decl.id, { ...(stdin === undefined ? {} : { stdin }), options, params });
      }
      give(next);
    };

    // What the fields hold under what the call named: stdin when not empty, argv when it has a word.
    host.run.inputs((output, call) => {
      const v = ownValue(fields(), output);
      if (!v) return call;
      const argv = splitArgv(v.argv);
      const options = { ...v.options, ...call.options };
      return {
        ...call,
        ...(call.stdin === undefined && v.stdin !== "" ? { stdin: v.stdin } : {}),
        ...(call.argv === undefined && argv.length > 0 ? { argv } : {}),
        ...(Object.keys(options).length > 0 ? { options } : {}),
      };
    });
    // The page's text again: the page's `argv` and `stdin`, nothing typed. What was typed comes
    // back with `undoReset()` (D171), in the fields as they are asked for then.
    host.onReset(() => {
      const was = given;
      const before = JSON.stringify(fields());
      give(new Map(), true);
      if (JSON.stringify(fields()) === before) return;
      return () => give(new Map([...given, ...was]));
    });

    return { set, carried, take };
  },
});
