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
import { canvasBuild } from "./canvas/build.ts";
import { canvas } from "./canvas/validate.ts";
import { markupBuild } from "./markup/build.ts";
import { markup } from "./markup/validate.ts";
import { networkBuild } from "./network/build.ts";
import { network } from "./network/validate.ts";
import { networkVerify } from "./network/verify.ts";
import { renderersBuild } from "./renderers/build.ts";
import { renderers } from "./renderers/validate.ts";
import { type AnyRules, RULES, type SwitchValues, switchValue } from "./rules.ts";
import type {
  BuiltFrame,
  FrameTarget,
  NeedsFrames,
  PackageFrames,
  SwitchBuild,
  SwitchRules,
  SwitchVerify,
} from "./switch.ts";
import { threadsBuild } from "./threads/build.ts";
import { threads } from "./threads/validate.ts";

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
  tool(threads, threadsBuild),
  tool(canvas, canvasBuild),
] as const);

/** Any list of switches with their Node sides: the one above, or a test's. */
export type AnyTools = readonly Tool<unknown>[];

/** The switches that make frame documents: the flags of `paidia frames`. */
export const FRAME_TOOLS: AnyTools = Object.freeze(
  (TOOLS as AnyTools).filter((t) => t.build.frames),
);

/** A switch's flag as an option of a command (`packages/build/cli-table.ts`), but for its description. */
export interface Flag {
  readonly type: "string";
  readonly multiple: boolean;
  readonly value?: string;
  readonly choices?: readonly [string, ...string[]];
  /** The word of the default, which a flag of `choices` does not take. */
  readonly unset?: string;
}

/** The switches' flags. */
export const flagsOf = (tools: AnyTools = TOOLS): Record<string, Flag> =>
  Object.fromEntries(
    tools.map(({ rules, build: { flag } }) => [
      rules.id,
      {
        type: "string",
        multiple: flag.multiple === true,
        ...("choices" in flag
          ? { choices: flag.choices, unset: String(rules.default) }
          : { value: flag.value }),
      },
    ]),
  );

/**
 * The values that a command line's flags say, for `checkSwitches`: a key per flag given. Throws
 * an `Error` for a text that a flag does not take.
 */
export function readFlags(given: object, tools: AnyTools = TOOLS): Record<string, unknown> {
  const keys = own(given as Readonly<Record<string, string | string[] | undefined>>);
  const read: Record<string, unknown> = {};
  for (const { rules, build } of tools) {
    const texts = keys[rules.id];
    if (texts === undefined) continue;
    const given = [texts].flat();
    read[rules.id] = build.parse ? build.parse(given) : build.flag.multiple ? given : given.at(-1);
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
  readonly headers: FrameHeaders;
}

/** What a host sends with each frame document made, by its directory under `frame/`. */
export type FrameHeaders = Record<string, Pick<BuiltFrame, "header" | "headers">>;

const addHeaders = (to: FrameHeaders, id: string, frames: Record<string, BuiltFrame>): void => {
  for (const [policy, { path: _, ...sent }] of Object.entries(frames)) to[`${id}/${policy}`] = sent;
};

const pathsOf = (frames: Record<string, BuiltFrame>): Record<string, string> =>
  Object.fromEntries(Object.entries(frames).map(([policy, { path }]) => [policy, path]));

/** Writes the frame documents that the values ask for, beside the default's, and returns the record. */
export async function buildSwitches(
  from: SwitchValues,
  target: FrameTarget,
  tools: AnyTools = TOOLS,
): Promise<BuiltSwitches> {
  const recorded = recordOf(from, tools);
  const record: Record<string, unknown> = {};
  const headers: FrameHeaders = {};
  for (const { rules, build } of tools) {
    if (!Object.hasOwn(recorded, rules.id)) continue;
    record[rules.id] = recorded[rules.id];
    if (!build.frames) continue;
    const made = await build.frames(switchValue(from, rules), target);
    record["frames"] = pathsOf(made);
    addHeaders(headers, rules.id, made);
  }
  return { record: Object.keys(record).length > 0 ? record : undefined, headers };
}

/** The frame documents made because a package of the directory needs them: what `index.json` lists of them, and their headers. */
export interface BuiltForPackages {
  readonly listed: {
    [K in PackageFrames["listed"]]?: Record<
      keyof Extract<PackageFrames, { listed: K }>["frames"],
      string
    >;
  };
  readonly headers: FrameHeaders;
}

/** Writes the frame documents that the directory's packages need at these values, beside the default's (D160, D273). */
export async function buildForPackages(
  from: SwitchValues,
  packages: readonly NeedsFrames[],
  target: FrameTarget,
  tools: AnyTools = TOOLS,
): Promise<BuiltForPackages> {
  const listed: Record<string, Record<string, string>> = {};
  const headers: FrameHeaders = {};
  // A page opens no other worker frame beside a switch's own (`isolationRefused`).
  const workersElsewhere = tools.some(
    ({ rules, build }) => build.frames && rules.loads(switchValue(from, rules)),
  );
  for (const { rules, build } of tools) {
    const at = { ...target, workersElsewhere };
    const made = await build.packageFrames?.(switchValue(from, rules), packages, at);
    if (!made) continue;
    listed[made.listed] = pathsOf(made.frames);
    addHeaders(headers, rules.id, made.frames);
  }
  return { listed: listed as BuiltForPackages["listed"], headers };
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
