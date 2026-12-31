/**
 * The built-in controls as data (docs/plan.md D116): the logic of the toolbar's buttons, one
 * definition each, and `CONTROLS`, the one table of them. Their names never contain a dot.
 * `run` is the one button that starts work (D191): it says Run, Refresh for an output that is
 * computed on demand alone, and Activate for a package with nothing to run, until its server runs.
 * `edit` is opt-in: no stock toolbar has it; a site adds it by name, and it is hidden while the
 * code is editable.
 */
import { freeze } from "../../protocol/freeze.ts";
import type { Model } from "../facade.ts";
import type { Translator } from "../i18n.ts";
import { prefer } from "../preferences.ts";
import { runOutputs as playgroundRuns } from "../runs.ts";
import type { Control, ControlSnapshot, ControlState } from "./control.ts";

const LOADING = ["loading", "starting"];

/**
 * The outputs the control's name stands for (D174): the output itself, that of a part, those of a
 * group; the name as it is while no package says what it is. Undefined for the playground's own.
 */
export const named = (s: Pick<ControlSnapshot, "output" | "shown">): string[] | undefined =>
  s.shown?.length
    ? s.shown.map((one) => one.output)
    : s.output === undefined
      ? undefined
      : [s.output];

/**
 * Whether a run is in progress: one of the outputs named, or any. One that follows the typing or a control
 * of the page counts once it takes a while, or the buttons would flicker at each step (D274).
 */
const running = (s: ControlSnapshot) =>
  s.state.waiting === true ||
  s.state.running.some((id) => !s.progress[id]?.quiet && (named(s)?.includes(id) ?? true));

/** The declarations of the outputs named that have the trigger. */
const triggered = (s: ControlSnapshot, trigger: "run" | "change" | "demand") =>
  (s.language?.outputs ?? []).filter(
    (o) => o.triggers.includes(trigger) && named(s)?.includes(o.id),
  );

/**
 * The outputs that make the button say Run and not Refresh (D56): the playground's `run` ones, or
 * the `demand` ones that need no place in the code where none runs (D157); of a control that stands
 * for some outputs, the `run` ones of them.
 */
const runOutputs = (s: ControlSnapshot) =>
  s.output === undefined ? playgroundRuns(s.language?.outputs ?? []) : triggered(s, "run");

/** Outputs named of which none runs, and some are computed on demand: the button says Refresh. */
const refreshable = (s: ControlSnapshot) =>
  runOutputs(s).length === 0 && triggered(s, "demand").length > 0;

/**
 * The reader's press of Run or Refresh: their event is the call's `by` (D115). No event (a test,
 * a script) is the site's own call, which a foreign document refuses. A press for a name produces
 * every output it stands for, each once (D174).
 */
const runPress = (pg: Model, event: Event | undefined, s: ControlSnapshot) =>
  // A name that stands for nothing is refused as an output's that is not there.
  pg.run(s.shown?.length ? named(s) : s.output, { by: event ?? "site" });

/**
 * Whether the playground's own Run runs: it has outputs to run (`runOutputs`, D157), or the
 * package's outputs are not known yet (a press then waits for them and runs; Run does not turn into
 * Activate and back, D106). A check-only package's button activates once its outputs say it has
 * nothing to run.
 */
const runsAnything = (s: ControlSnapshot) =>
  s.output !== undefined || s.state.package !== "loaded" || runOutputs(s).length > 0;

/** The codes of a download that did not come. */
const DOWNLOADS: readonly (string | undefined)[] = ["network", "file-not-found", "integrity"];

const hiddenState: ControlState = { label: "", hidden: true };

/**
 * What a button whose press starts the engine says of the download: its size follows the label until
 * the engine has loaded, so the button keeps its width through the press, and its full words name
 * the language. A package with nothing to download (its engine runs on the site's remote) names no
 * size.
 */
export function downloadOf(
  s: ControlSnapshot,
  t: Translator,
  label: string,
): Pick<ControlState, "detail" | "words"> {
  // A download that failed is still to come.
  const { engine, error } = s.state;
  const comes = engine === "failed" && DOWNLOADS.includes(error?.code);
  if (!s.language?.download || !(comes || ["idle", ...LOADING].includes(engine))) return {};
  const size = t.bytes(s.language.download);
  return {
    detail: t("downloadSize", { size }),
    words: t("downloadWords", { action: label, name: s.language.name, size }),
  };
}

export const run: Control = {
  name: "run",
  starts: true,
  key: "Mod-Enter",
  messages: ["run", "refresh", "activate", "runOn", "downloadSize", "downloadWords"],
  state(s, t) {
    const own = s.output !== undefined;
    const refreshes = refreshable(s);
    if (own && runOutputs(s).length === 0 && !refreshes) return hiddenState;
    const runs = own || runsAnything(s);
    // A check-only package's button goes once its server runs.
    if (!own && !runs && s.state.server === "ready") return hiddenState;
    // The framework-drawn Run names the site's remote until the reader's first Run here (D118, D249): a press
    // of it is their agreement, if they have not agreed yet (the view registers it, D115).
    const remote = s.state.remote;
    const named = !own && runs && s.notice === true && remote?.namesHost;
    // A catalogue that drops {host} would make the button say less than what it agrees to: English.
    const asked = named && remote ? t("runOn", { host: remote.host }) : undefined;
    const label =
      asked === undefined
        ? t(refreshes ? "refresh" : runs ? "run" : "activate")
        : asked.includes(remote?.host ?? "")
          ? asked
          : `Run on ${remote?.host}`;
    const busy = running(s) || s.state.awaitsEngine === true;
    return {
      label,
      disabled: busy,
      busy,
      act: runs ? "run" : "activate",
      ...(own ? {} : downloadOf(s, t, label)),
    };
  },
  async press(pg, event, s) {
    if (runsAnything(s)) await runPress(pg, event, s);
    else await pg.activate({ by: event ?? "site" });
  },
};

export const stop: Control = {
  name: "stop",
  messages: ["stop"],
  state: (s, t) => (running(s) ? { label: t("stop") } : hiddenState),
  press(pg, _event, s) {
    // The run that waits for the package, whichever outputs it is of: none is known yet.
    if (s.state.waiting) pg.stop();
    else for (const output of named(s) ?? [undefined]) pg.stop(output);
  },
};

export const reset: Control = {
  name: "reset",
  messages: ["reset"],
  state: (_s, t) => ({ label: t("reset") }),
  async press(pg, event) {
    await pg.reset({ by: event ?? "site" });
  },
};

export const keymap: Control = {
  name: "keymap",
  messages: ["vimKeys"],
  state: (s, t) => ({ label: t("vimKeys"), pressed: s.keymap === "vim" }),
  // The reader's choice, for every playground of the page and kept (D191).
  press: (_pg, _event, s) => prefer({ keymap: s.keymap === "vim" ? "default" : "vim" }),
};

export const examples: Control = {
  name: "examples",
  messages: ["examples"],
  // A menu: the view draws the choice and replaces the code; there is no press.
  state: (s, t) => ((s.examples ?? 0) > 0 ? { label: t("examples") } : hiddenState),
};

export const edit: Control = {
  name: "edit",
  messages: ["edit"],
  state: (s, t) => (s.readOnly ? { label: t("edit") } : hiddenState),
  press(pg) {
    pg.edit();
  },
};

/**
 * A built-in control that loads when first needed (D91, D130): its name, its key if it has one,
 * and its chunk. A page that draws none pays for the row only; the definition is the chunk's,
 * and takes the row's key when it loads.
 */
export interface LazyControl {
  readonly name: string;
  /** The key that presses it (`Control.key`): known before its chunk is, so a keymap loads none. */
  readonly key?: string;
  /** Whether its key presses it in this playground; absent: in every one. Else the key is the editor's. */
  readonly keyWhen?: (pg: Model) => boolean;
  readonly load: () => Promise<Control>;
}

/** Whether the playground's package steps (D95): its manifest says so, before the feature is in. */
const steps = (pg: Model) => pg.snapshot.language?.steps === true;

/** A row of the table: the definition itself, or a lazy control's row. */
export type ControlRow = Control | LazyControl;

/** Every built-in control, one row each, in the order of their names; frozen. */
export const CONTROLS: readonly ControlRow[] = freeze([
  { name: "check", load: () => import("./check.ts").then((m) => m.check) },
  { name: "code-actions", load: () => import("./server.ts").then((m) => m.codeActions) },
  { name: "copy", load: () => import("./copy.ts").then((m) => m.copy) },
  { name: "download", load: () => import("./download.ts").then((m) => m.download) },
  edit,
  examples,
  { name: "expand", load: () => import("./expand.ts").then((m) => m.expand) },
  { name: "format", load: () => import("./server.ts").then((m) => m.format) },
  { name: "hint", load: () => import("./exercise.ts").then((m) => m.hint) },
  keymap,
  { name: "mark", load: () => import("./mark.ts").then((m) => m.mark) },
  { name: "pin", load: () => import("./pin.ts").then((m) => m.pin) },
  { name: "redo", load: () => import("./undo-redo.ts").then((m) => m.redo) },
  { name: "rename", load: () => import("./server.ts").then((m) => m.rename) },
  { name: "rerun-session", load: () => import("./session-reset.ts").then((m) => m.rerunSession) },
  reset,
  { name: "reset-session", load: () => import("./session-reset.ts").then((m) => m.resetSession) },
  run,
  { name: "share", load: () => import("./share-link.ts").then((m) => m.share) },
  { name: "solution", load: () => import("./exercise.ts").then((m) => m.solution) },
  // Their keys only where the package steps (D95).
  {
    name: "step",
    key: "Alt-n",
    keyWhen: steps,
    load: () => import("./stepping.ts").then((m) => m.step),
  },
  {
    name: "step-back",
    key: "Alt-p",
    keyWhen: steps,
    load: () => import("./stepping.ts").then((m) => m.stepBack),
  },
  {
    name: "step-to",
    key: "Alt-Enter",
    keyWhen: steps,
    load: () => import("./stepping.ts").then((m) => m.stepTo),
  },
  stop,
  { name: "undo", load: () => import("./undo-redo.ts").then((m) => m.undo) },
  { name: "undo-reset", load: () => import("./undo-reset.ts").then((m) => m.undoReset) },
  { name: "wrap", load: () => import("./wrap.ts").then((m) => m.wrap) },
]);
