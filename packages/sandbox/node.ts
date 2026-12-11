// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The security switches with their Node sides (docs/plan.md D119, D134): what the build tools and
 * the command line do with a value, one loop each. No function names a switch. Node only: no
 * module of a page imports this.
 *
 * The list, its rows and their parts are frozen and nothing adds to it at run time. Each function
 * takes the list as its last parameter: a test gives a list with a switch more.
 */
import type { Finding } from "../protocol/finding.ts";
import { own } from "../protocol/freeze.ts";
import type { Manifest } from "../protocol/manifest.ts";
import { autorunBuild } from "./autorun/build.ts";
import { autorun } from "./autorun/validate.ts";
import { markupBuild } from "./markup/build.ts";
import { markup } from "./markup/validate.ts";
import { networkBuild } from "./network/build.ts";
import { network } from "./network/validate.ts";
import { networkVerify } from "./network/verify.ts";
import { renderersBuild } from "./renderers/build.ts";
import { renderers } from "./renderers/validate.ts";
import { type AnyRules, RULES, type SwitchValues, switchValue } from "./rules.ts";
import type { FrameTarget, SwitchBuild, SwitchRules, SwitchVerify } from "./switch.ts";

/** A switch, as the Node tools have it. */
export interface Tool<S> {
  readonly rules: SwitchRules<S>;
  readonly build: SwitchBuild<S>;
  readonly verify?: SwitchVerify;
}

const tool = <S>(rules: SwitchRules<S>, build: SwitchBuild<S>, verify?: SwitchVerify): Tool<S> =>
  Object.freeze({ rules, build, ...(verify ? { verify } : {}) });

/** Every switch of `rules.ts`, in its order, with its Node side. */
export const TOOLS = Object.freeze([
  tool(network, networkBuild, networkVerify),
  tool(renderers, renderersBuild),
  tool(autorun, autorunBuild),
  tool(markup, markupBuild),
] as const);

/** Any list of switches with their Node sides: the one above, or a test's. */
export type AnyTools = readonly Tool<unknown>[];

/** The switches that make frame documents: the flags of `paidia frames`. */
export const FRAME_TOOLS: AnyTools = Object.freeze(
  (TOOLS as AnyTools).filter((t) => t.build.frames),
);

/** The switches' flags, as `parseArgs` takes its options. */
export const flagsOf = (
  tools: AnyTools = TOOLS,
): Record<string, { type: "string"; multiple: boolean }> =>
  Object.fromEntries(
    tools.map(({ rules, build }) => [
      rules.id,
      { type: "string", multiple: build.flag.multiple === true },
    ]),
  );

/** The switches' flags, as a usage line shows them. */
export const usageOf = (tools: AnyTools = TOOLS): string =>
  tools
    .map(({ rules, build }) => {
      const { takes, multiple } = build.flag;
      return `[--${rules.id} ${takes}${multiple ? "…" : ""}]`;
    })
    .join(" ");

/**
 * The values that a command line's flags say, for `checkSwitches`: a key per flag given. Throws
 * an `Error` for a text that a flag does not take.
 */
export function readFlags(given: object, tools: AnyTools = TOOLS): Record<string, unknown> {
  const keys = own(given as Readonly<Record<string, string | string[] | undefined>>);
  const read: Record<string, unknown> = {};
  for (const { rules, build } of tools) {
    const texts = keys[rules.id];
    if (texts !== undefined) read[rules.id] = build.parse([texts].flat());
  }
  return read;
}

/** What a build records of the values, as JSON: a key per switch that is not at its default. */
export function recordOf(from: SwitchValues, tools: AnyTools = TOOLS): Record<string, unknown> {
  const record: Record<string, unknown> = {};
  for (const { rules, build } of tools) {
    const value = build.record(switchValue(from, rules));
    if (value !== undefined) record[rules.id] = value;
  }
  return record;
}

/** The frame documents made for a directory's values, and what the directory says of them. */
export interface BuiltSwitches {
  /** The `sandbox` of `index.json`: `recordOf`, with the paths of the frames; none for the default. */
  readonly record: Record<string, unknown> | undefined;
  /** The policy a host sends with each document made, by its directory under `frame/`. */
  readonly headers: Record<string, { header: string }>;
}

/** Writes the frame documents that the values ask for, beside the default's, and returns the record. */
export async function buildSwitches(
  from: SwitchValues,
  target: FrameTarget,
  tools: AnyTools = TOOLS,
): Promise<BuiltSwitches> {
  const recorded = recordOf(from, tools);
  const record: Record<string, unknown> = {};
  const headers: Record<string, { header: string }> = {};
  for (const { rules, build } of tools) {
    if (!Object.hasOwn(recorded, rules.id)) continue;
    record[rules.id] = recorded[rules.id];
    if (!build.frames) continue;
    const made = Object.entries(await build.frames(switchValue(from, rules), target));
    record["frames"] = Object.fromEntries(made.map(([policy, { path }]) => [policy, path]));
    for (const [policy, { header }] of made) headers[`${rules.id}/${policy}`] = { header };
  }
  return { record: Object.keys(record).length > 0 ? record : undefined, headers };
}

/** What the author of a site with these values should know of a package. */
export const notesOn = (
  manifest: Pick<Manifest, "id" | "renderers">,
  from: SwitchValues,
  tools: AnyTools = TOOLS,
): string[] =>
  tools.flatMap(({ rules, build }) => build.note?.(manifest, switchValue(from, rules)) ?? []);

/** What is wrong with the `sandbox` that an `index.json` records. */
export const findingsOf = (
  recorded: Readonly<Record<string, unknown>>,
  tools: AnyTools = TOOLS,
): Finding[] => tools.flatMap((t) => t.verify?.findings(recorded) ?? []);

/** Every switch with its value, in one line: of checked values, or of the `sandbox` of an `index.json`. */
export function summaryOf(from: object, rules: AnyRules = RULES): string {
  const keys = own(from as Readonly<Record<string, unknown>>);
  return rules.map((s) => `${s.id} ${s.describe(keys[s.id] ?? s.default)}`).join(", ");
}
