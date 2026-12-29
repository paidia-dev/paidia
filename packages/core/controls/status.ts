/**
 * The words a playground shows about itself (docs/plan.md D69, D81): the
 * status line's text, and the sizes in the Run button. Plain functions of the
 * model's state, so a page's own UI may use them too. Each takes the
 * translator to speak with; without one, the page's language.
 */
import { createTranslator, resolveLanguage, type Translator } from "../i18n.ts";
import type { PlaygroundModel } from "../facade.ts";
import { failedPress } from "./failed-press.ts";
import { storageOff } from "../preferences.ts";
import { runOutputs } from "../runs.ts";

const pageLanguage = () => createTranslator(resolveLanguage());

/** Bytes as the reader reads them: "840 kB", "2.8 MB". */
export function formatBytes(bytes: number, t: Translator = pageLanguage()): string {
  return t.bytes(bytes);
}

/** Milliseconds as a short phrase: "12 s", "1 min 5 s". */
export function formatSeconds(ms: number, t: Translator = pageLanguage()): string {
  return t.duration(ms);
}

/** The codes whose message is the package's or the author's own words, which no catalogue has. */
const OWN_WORDS: readonly (string | undefined)[] = [
  undefined,
  "worker-failed",
  "dependency-cycle",
  "dependency-language",
  "dependency-missing",
];

/**
 * What the reader can do about an error, where they can do something. Of the others the console has the
 * text, which is the developer's (D226).
 */
function helpFor(code: string | undefined, t: Translator, kept: boolean): string | undefined {
  if (code === "no-variant") return t("noVariant");
  if (code === "no-webassembly") return t("noWebAssembly");
  if (code === "browser-too-old") return t("browserTooOld");
  if (code === "code-too-long") return t("codeTooLong");
  if (code === "dependency-failed") return t("needsResult");
  if (code === "network") return t("networkFailed");
  // The server answered, and the file is not there or is another one: a new version of the page, most often.
  if (code === "file-not-found" || code === "integrity")
    return t(kept ? "pageUpdated" : "pageUpdatedCopy");
  // Not where the site's own headers refuse the frame (`frame-policy`, `frame-headers`): that is no reader's to mend.
  if (code === "frame-blocked" || code === "frame-silent") return t("frameBlocked");
  if (code === "remote-refused" || code === "remote-failed") return t("remoteFailed");
  return undefined;
}

/** Whether what the reader typed is there again when they load the page again. */
export const isKept = (pg: PlaygroundModel): boolean =>
  pg.installed("storage")?.key !== undefined && !storageOff() && !pg.state.notKept;

/**
 * Whether the language server starts, or wakes on the remote, where its marks stay shown (D240). A run that
 * waits for the same worker says so itself.
 */
export const serverStarts = ({ state }: PlaygroundModel): boolean =>
  state.engine === "ready" &&
  (state.server === "starting" ||
    (state.server === "ready" &&
      state.remote?.status === "connecting" &&
      state.running.length === 0));

/**
 * The words for what the playground is doing or why it cannot: why the package
 * did not load, the download (the engine's, a language server's that comes later, or an example's files), starting the
 * engine, the language server, why the engine failed, that checking the code was stopped (D208), why the
 * editor did not load (D247). Empty when all is well. The toolbar's indicator takes them as
 * its name (`playgroundActivity`); a failure is also written below the code.
 */
export function playgroundStatus(pg: PlaygroundModel, t: Translator = pageLanguage()): string {
  const state = pg.state;
  // Before the package names its language, whole sentences of their own (D103).
  const name = pg.language?.name;
  // A press waits for the package, whose name is not known yet.
  if (state.package === "loading" && state.waiting) return t("downloadingUnnamed");
  if (state.package === "failed")
    return helpFor(state.error?.code, t, isKept(pg)) ?? t("packageNotLoaded");
  // Another playground started the engine they share: nothing goes on in this one (D12).
  const { engine, remote } = state;
  if ((engine === "loading" || engine === "starting") && !state.awaitsEngine) return "";
  if (remote?.status === "queued")
    return t("remoteQueued", { host: remote.host, place: t.number(remote.queued ?? 1) });
  // Not when all it refused is a server that another playground of the engine wants.
  const failed = state.engine === "failed" || state.server === "failed";
  if (failed && remote?.status === "refused" && remote.again !== undefined)
    return t("remoteAgain", { host: remote.host, seconds: t.number(remote.again) });
  if (failed && remote?.status === "refused" && remote.retrySeconds !== undefined)
    return t("remoteMaintenance", { host: remote.host, seconds: t.number(remote.retrySeconds) });
  // The engine's files, those of a language server that joins it (D178), or a lazy one (D189).
  const { download } = state;
  if (state.engine === "loading" || download) {
    if (!download || download.total <= 0)
      return name ? t("downloading", { name }) : t("downloadingUnnamed");
    const percent = t.number(
      Math.min(1, Math.round((100 * download.loaded) / download.total) / 100),
      { style: "percent" },
    );
    return name
      ? t("downloadingPercent", { name, percent })
      : t("downloadingPercentUnnamed", { percent });
  }
  if (state.exampleLoading !== undefined) return t("downloading", { name: state.exampleLoading });
  switch (state.engine) {
    case "starting":
      return name ? t("starting", { name }) : t("startingUnnamed");
    case "restarting":
      return name ? t("restarting", { name }) : t("restartingUnnamed");
    case "failed":
      return helpFor(state.error?.code, t, isKept(pg)) ?? t("engineFailed");
  }
  if (serverStarts(pg)) return t("serverStarting");
  if (state.server === "failed")
    return helpFor(state.error?.code, t, isKept(pg)) ?? t("serverFailed");
  if (state.stuck) return t("checkingStopped");
  return state.editorError ? (helpFor(state.editorError.code, t, isKept(pg)) ?? "") : "";
}

/** What an output's status line says while it runs: the step, and after 5 s the time passed. */
export function runningStatus(
  pg: PlaygroundModel,
  output: string,
  now: number,
  t: Translator = pageLanguage(),
): string {
  const { step, since } = pg.progressOf(output);
  const passed = since === undefined ? 0 : now - since;
  const what = step ?? t("running");
  return passed >= 5000
    ? t("progressTime", { what, time: t.duration(passed) })
    : t("progress", { what });
}

/**
 * An output's failure as words for the reader: a sentence of the catalogue, and with it the message of an error
 * that the package or the page's author words. `kept`: the reader's code is there again when the page is
 * loaded again, so a sentence that asks for that need not tell them to copy it first.
 */
export function failureText(
  snapshot: {
    status: string;
    error?: { code?: string; message: string; step?: string; ms?: number };
  },
  t: Translator = pageLanguage(),
  kept = false,
): string | undefined {
  const help = helpFor(snapshot.error?.code, t, kept);
  if (help) return help;
  if (snapshot.error?.code === "output-too-long") return t("outputTooLong");
  if (snapshot.error?.code === "engine-restarted") return t("engineRestarted");
  if (snapshot.status === "timeout") {
    const step = snapshot.error?.step;
    const ms = snapshot.error?.ms;
    const time = ms ? t.duration(ms) : undefined;
    if (step && time) return t("timedOutStepOver", { step, time });
    if (step) return t("timedOutStep", { step });
    if (time) return t("timedOutOver", { time });
    return t("timedOut");
  }
  if (snapshot.status === "failed")
    return snapshot.error?.message && OWN_WORDS.includes(snapshot.error.code)
      ? t("couldNotRunWhy", { message: snapshot.error.message })
      : t("couldNotRun");
  if (snapshot.status === "cancelled") return t("stopped");
  return undefined;
}

/** What the indicator in the toolbar shows (docs/plan.md D106). */
export interface Activity {
  /** `busy`: something downloads, starts or runs. `failed`: it went wrong and stays so. */
  kind: "none" | "busy" | "failed";
  /** The words: the indicator's name and tooltip. Empty for `none`. */
  text: string;
  /** How much of a download is here (0 to 1), when its size is known. */
  fraction?: number;
}

export const NO_ACTIVITY: Activity = { kind: "none", text: "" };

/**
 * Why the package, the engine or the language server failed, or that checking the code did not finish,
 * as it took too long or ended the worker (D208, D233), in words; undefined when all is well.
 */
export function playgroundFailure(
  pg: PlaygroundModel,
  t: Translator = pageLanguage(),
): string | undefined {
  const { state } = pg;
  if (failedPress(pg)) return t("pressFailed");
  if (state.package === "failed" || state.engine === "failed" || state.server === "failed")
    return playgroundStatus(pg, t) || undefined;
  if (state.stuck) return t("checkingStopped");
  // Not while something else is said: the code is there to read and to run.
  const busy = state.engine !== "idle" && state.engine !== "ready";
  return state.editorError && !busy && !state.download
    ? helpFor(state.editorError.code, t, isKept(pg))
    : undefined;
}

/**
 * What becomes of the reader's work, where that is not what they expect (D246): nothing keeps what they type, two
 * versions of the code wait for their choice, the page's link holds no program for it, or one that their code is in the
 * way of, or the rest of the example that the code belongs to is missing. The code can run all the same, so the indicator and a run's result
 * stay as they are.
 */
export function playgroundNotice(
  pg: PlaygroundModel,
  t: Translator = pageLanguage(),
): string | undefined {
  const { notKept, linkFailed, linkWaits, exampleFailed } = pg.state;
  const says = [
    linkFailed && t("linkNotOpened"),
    linkWaits && t("linkWaits"),
    exampleFailed && t("exampleIncomplete"),
    notKept && t(notKept === "conflict" ? "twoVersions" : "changesNotSaved"),
  ].filter(Boolean);
  return says.join(" ") || undefined;
}

/**
 * What the playground is doing, as the indicator beside Run shows it: a failure of the package,
 * the engine or the language server, or a check that did not finish (D208), unless a run is in progress;
 * else a download (with its fraction when the size is known), a start, the language server's start, or a run in progress (`now` is the clock, for the time a
 * run has taken); else a run that failed or timed out; else nothing.
 */
export function playgroundActivity(
  pg: PlaygroundModel,
  now: number = Date.now(),
  t: Translator = pageLanguage(),
): Activity {
  const { state } = pg;
  const runs = runOutputs(pg.outputs).map((o) => o.id);
  const running = state.running.find((id) => runs.includes(id));
  // A worker that checks nothing runs the code whose check did not finish (D208), and code without an
  // editor runs too.
  const quiet = (state.stuck || state.editorError) && running !== undefined;
  const failed =
    state.package === "failed" || state.engine === "failed" || state.server === "failed";
  const failure = quiet && !failed ? undefined : playgroundFailure(pg, t);
  if (failure) return { kind: "failed", text: failure };
  // A chain of cells that cannot be built (D92) is a problem like the others, in the same words
  // as the line below the code.
  const chain = pg.snapshot.usesError;
  if (chain) return { kind: "failed", text: chain.message };
  const text = quiet ? "" : playgroundStatus(pg, t);
  if (text) {
    const { download } = state;
    return download && download.total > 0
      ? { kind: "busy", text, fraction: Math.min(1, Math.max(0, download.loaded / download.total)) }
      : { kind: "busy", text };
  }
  if (running !== undefined) return { kind: "busy", text: runningStatus(pg, running, now, t) };
  for (const id of runs) {
    const snapshot = pg.output(id);
    const words = failureText(snapshot, t, isKept(pg));
    if (words && (snapshot.status === "failed" || snapshot.status === "timeout"))
      return { kind: "failed", text: words };
  }
  return NO_ACTIVITY;
}

/** The same for one output on its own (`<paidia-output>`): its run in progress, or its failure. */
export function outputActivity(
  pg: PlaygroundModel,
  output: string,
  now: number = Date.now(),
  t: Translator = pageLanguage(),
): Activity {
  const snapshot = pg.output(output);
  if (snapshot.status === "running")
    return { kind: "busy", text: runningStatus(pg, output, now, t) };
  const words = failureText(snapshot, t, isKept(pg));
  return words && (snapshot.status === "failed" || snapshot.status === "timeout")
    ? { kind: "failed", text: words }
    : NO_ACTIVITY;
}
