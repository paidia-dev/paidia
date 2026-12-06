/**
 * The built-in controls as data (docs/plan.md D116): the logic of the toolbar's buttons, one
 * definition each. Their names never contain a dot. `run` is the toolbar's Run, which a package
 * with nothing to run turns into Activate until its server runs; `activate` is that button on
 * its own, for a site that wants it apart. `edit` is opt-in: no stock toolbar has it; a site
 * adds it by name, and it is hidden while the code is editable.
 */
import type { Playground } from "../facade.ts";
import type { Capabilities } from "../queries/capabilities.ts";
import type { MessageKey } from "../i18n.ts";
import type { Control, ControlSnapshot, ControlState } from "./control.ts";

const LOADING = ["loading", "starting"];

/** Whether the engine downloads or starts. */
const loading = (s: ControlSnapshot) => LOADING.includes(s.state.engine);

/** Whether a run is in progress: the one output's, or any. */
const running = (s: ControlSnapshot) =>
  s.output === undefined ? s.state.running.length > 0 : s.state.running.includes(s.output);

/** The outputs a Run produces (D56); one output when the control stands for one. */
const runOutputs = (s: ControlSnapshot) =>
  (s.language?.outputs ?? []).filter(
    (o) => o.triggers.includes("run") && (s.output === undefined || o.id === s.output),
  );

/** The declaration of the output a control stands for. */
const decl = (s: ControlSnapshot) => (s.language?.outputs ?? []).find((o) => o.id === s.output);

/** A demand-only output has Refresh in place of Run. */
const refreshable = (s: ControlSnapshot) => {
  const d = decl(s);
  return d?.triggers.includes("demand") === true && !d.triggers.includes("run");
};

/**
 * The reader's press of Run or Refresh: their event is the call's `by` (D115). No event (a test,
 * a script) is the site's own call, which a foreign document refuses.
 */
const runPress = (pg: Playground, event: Event | undefined, s: ControlSnapshot) =>
  pg.run(s.output, { by: event ?? "host" });

/**
 * Whether the playground's own Run runs: it has outputs to run, or the package's outputs are not
 * known yet (a press then waits for them and runs; Run does not turn into Activate and back,
 * D106). A check-only package's button activates once its outputs say it has nothing to run.
 */
const runsAnything = (s: ControlSnapshot) =>
  s.output !== undefined || s.state.package !== "loaded" || runOutputs(s).length > 0;

const hiddenState: ControlState = { label: "", hidden: true };

export const run: Control = {
  name: "run",
  messages: ["run", "activate", "runOn", "downloadSize", "downloadWords"],
  state(s, t) {
    const own = s.output !== undefined;
    if (own) {
      const d = decl(s);
      const runnable =
        d !== undefined && (d.triggers.includes("run") || d.triggers.includes("demand"));
      if (!runnable || refreshable(s)) return hiddenState;
    }
    const runs = own || runsAnything(s);
    // A check-only package's button goes once its server runs.
    if (!own && !runs && s.state.server === "ready") return hiddenState;
    // The framework-drawn Run names the site's remote until the reader has agreed to send code
    // there (D118): a press of it is that agreement (the view registers it, D115).
    const remote = s.state.remote;
    const named = !own && runs && s.notice === true && remote?.status === "consent";
    // A catalogue that drops {host} would make the button say less than what it agrees to: English.
    const asked = named && remote ? t("runOn", { host: remote.host }) : undefined;
    const label =
      asked === undefined
        ? t(runs ? "run" : "activate")
        : asked.includes(remote?.host ?? "")
          ? asked
          : `Run on ${remote?.host}`;
    const busy = running(s) || loading(s);
    const state: ControlState = { label, disabled: busy, busy, act: runs ? "run" : "activate" };
    // The download's size follows the label until the engine has loaded, so the button keeps its
    // width through the press; its full words name the language.
    // A package with nothing to download (its engine runs on the site's remote) names no size.
    if (
      !own &&
      s.language &&
      s.language.download > 0 &&
      ["idle", "loading", "starting"].includes(s.state.engine)
    ) {
      const size = t.bytes(s.language.download);
      state.detail = t("downloadSize", { size });
      state.words = t("downloadWords", { action: label, name: s.language.name, size });
    }
    return state;
  },
  async press(pg, event, s) {
    if (runsAnything(s)) await runPress(pg, event, s);
    else await pg.activate({ by: event ?? "host" });
  },
};

export const stop: Control = {
  name: "stop",
  messages: ["stop"],
  state: (s, t) => (running(s) ? { label: t("stop") } : hiddenState),
  press(pg, _event, s) {
    pg.cancel(s.output);
  },
};

export const reset: Control = {
  name: "reset",
  messages: ["reset"],
  state: (_s, t) => ({ label: t("reset") }),
  async press(pg) {
    await pg.reset();
  },
};

export const activate: Control = {
  name: "activate",
  messages: ["activate"],
  state(s, t) {
    // Until the package's outputs are known nobody can say it is check-only: `run` stands for it.
    if (s.state.package !== "loaded" || runOutputs(s).length > 0 || s.state.server === "ready")
      return hiddenState;
    const busy = loading(s);
    return { label: t("activate"), disabled: busy, busy, act: "activate" };
  },
  async press(pg, event) {
    await pg.activate({ by: event ?? "host" });
  },
};

export const refresh: Control = {
  name: "refresh",
  messages: ["refresh"],
  state(s, t) {
    if (!refreshable(s)) return hiddenState;
    const busy = running(s) || loading(s);
    return { label: t("refresh"), disabled: busy, busy, act: "run" };
  },
  async press(pg, event, s) {
    await runPress(pg, event, s);
  },
};

export const keymap: Control = {
  name: "keymap",
  messages: ["vimKeys"],
  state: (s, t) => ({ label: t("vimKeys"), pressed: s.keymap === "vim" }),
  press(pg, _event, s) {
    pg.setKeymap(s.keymap === "vim" ? "default" : "vim");
  },
};

/** The toggle that pins an output's result, to compare later ones with it (D90). Without an output, the first one. */
export const diff: Control = {
  name: "diff",
  messages: ["pin"],
  state(s, t) {
    const output = s.output ?? s.language?.outputs[0]?.id;
    if (output === undefined) return hiddenState;
    return { label: t("pin"), pressed: s.pinned?.includes(output) === true };
  },
  async press(pg, _event, s) {
    const output = s.output ?? s.language?.outputs[0]?.id;
    if (output !== undefined) await pg.pin(output, s.pinned?.includes(output) !== true);
  },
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
 * A control that asks the language server (D94). It is not there when the manifest says the
 * package has no server, or the server is up and cannot do it; until the server has answered
 * it is there and cannot be pressed, so that no control comes late and the toolbar keeps its
 * line. A read-only editor refuses it.
 */
function serverControl(
  name: string,
  message: MessageKey,
  capability: keyof Capabilities,
  press: Control["press"],
): Control {
  return {
    name,
    messages: [message],
    state(s, t) {
      const server = s.state.server;
      if (server === "none" || server === "failed") return hiddenState;
      if (server === "ready" && !s.capabilities[capability]) return hiddenState;
      return { label: t(message), disabled: server !== "ready" || s.readOnly };
    },
    ...(press ? { press } : {}),
  };
}

export const format = serverControl("format", "format", "format", async (pg) => {
  await pg.format();
});

export const rename = serverControl("rename", "rename", "rename", async (pg) => {
  await pg.command("rename");
});

export const codeActions = serverControl(
  "code-actions",
  "codeActions",
  "codeActions",
  async (pg) => {
    await pg.command("code-actions");
  },
);

/** Every built-in definition. */
export const BUILT_IN: readonly Control[] = [
  run,
  stop,
  reset,
  activate,
  refresh,
  keymap,
  diff,
  examples,
  edit,
  format,
  rename,
  codeActions,
];
