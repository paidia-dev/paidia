import { describe, expect, test } from "vitest";
import { createTranslator } from "../i18n.ts";
import type { PlaygroundModel } from "../facade.ts";
import { outputActivity, playgroundActivity, playgroundFailure } from "./status.ts";

const t = createTranslator("en");

const error = { code: "worker-failed", message: "TypeError: x is not a function" };

interface Fake {
  state?: Record<string, unknown>;
  status?: string;
  error?: { code?: string; message: string };
  since?: number;
  usesError?: { code: string; message: string };
  kept?: boolean;
}
/** Just enough of a playground for the status functions. */
function fake({
  state = {},
  status = "idle",
  error,
  since,
  usesError,
  kept = false,
}: Fake = {}): PlaygroundModel {
  return {
    state: { package: "loaded", engine: "ready", server: "none", running: [], ...state },
    language: { name: "Echo" },
    snapshot: { usesError },
    outputs: [{ id: "run", triggers: ["run"] }],
    output: () => ({ status, items: [], ...(error ? { error } : {}) }),
    installed: () => (kept ? { key: "k" } : undefined),
    progressOf: () => (since === undefined ? {} : { since }),
  } as unknown as PlaygroundModel;
}

describe("the toolbar's activity", () => {
  test("nothing when all is well", () => {
    expect(playgroundActivity(fake(), 0, t)).toEqual({ kind: "none", text: "" });
  });

  test("a file that is gone asks to load the page again, and first to copy the code where it is not kept (D247)", () => {
    const state = { engine: "failed", error: { code: "file-not-found", message: "x: HTTP 404" } };
    expect(playgroundFailure(fake({ state }), t)).toBe(
      "The page may have changed since you opened it. Copy your code first, then load the page again.",
    );
    expect(playgroundFailure(fake({ state, kept: true }), t)).toBe(
      "The page may have changed since you opened it. Load it again.",
    );
  });

  test("a chain of cells that cannot be built is a problem, in the words of the line below the code", () => {
    const usesError = {
      code: "dependency-missing",
      message: 'it depends on "x", which is not here',
    };
    expect(playgroundActivity(fake({ usesError }), 0, t)).toEqual({
      kind: "failed",
      text: usesError.message,
    });
  });

  test("a language server that wakes on the remote is busy, unless a run says so (D240)", () => {
    const remote = { name: "run", host: "run.example.org", status: "connecting" };
    const said = (state: object) =>
      playgroundActivity(fake({ state: { server: "ready", remote, ...state } }), 0, t).text;
    expect(said({})).toBe(t("serverStarting"));
    expect(said({ remote: { ...remote, status: "connected" } })).toBe("");
    expect(said({ server: "off" })).toBe("");
    expect(said({ running: ["check"] })).toBe("");
  });

  test("the remote's waiting is busy; its refusal, with the same words, a problem (D93)", () => {
    const remote = { name: "run", host: "run.example.org" };
    const queued = playgroundActivity(
      fake({
        state: {
          engine: "starting",
          awaitsEngine: true,
          remote: { ...remote, status: "queued", queued: 2 },
        },
      }),
      0,
      t,
    );
    expect(queued.kind).toBe("busy");
    expect(queued.text).toContain("run.example.org");
    const refused = (state: Record<string, unknown>) =>
      fake({
        state: {
          ...state,
          error: { message: "run.example.org is down for maintenance" },
          remote: { ...remote, status: "refused", retrySeconds: 90 },
        },
      });
    // The whole engine, or the language server alone while Run works here (D125).
    for (const state of [{ engine: "failed" }, { server: "failed" }]) {
      const activity = playgroundActivity(refused(state), 0, t);
      expect(activity.kind).toBe("failed");
      expect(activity.text).toContain("run.example.org");
      expect(activity.text).toBe(playgroundFailure(refused(state), t));
    }
    // A server that only another playground of the engine uses is no problem of this one.
    expect(playgroundActivity(refused({ server: "none" }), 0, t).kind).toBe("none");
    // The page asks once more by itself: that is what it says, not when the reader may (D226).
    const again = refused({ server: "failed" });
    Object.assign(again.state.remote ?? {}, { again: 40 });
    expect(playgroundFailure(again, t)).toBe(
      "run.example.org is not available right now. Trying again in about 40 s…",
    );
  });

  test("a download of a known size has a fraction and a percentage in its words", () => {
    const pg = fake({
      state: { engine: "loading", awaitsEngine: true, download: { loaded: 50, total: 200 } },
    });
    expect(playgroundActivity(pg, 0, t)).toEqual({
      kind: "busy",
      text: "Downloading Echo… 25%",
      fraction: 0.25,
    });
  });

  test("a language server that comes after Run says its download, then its start (D178)", () => {
    const joining = { engine: "ready", server: "starting" } as const;
    const pg = fake({ state: { ...joining, download: { loaded: 50, total: 200 } } });
    expect(playgroundActivity(pg, 0, t)).toEqual({
      kind: "busy",
      text: "Downloading Echo… 25%",
      fraction: 0.25,
    });
    expect(playgroundActivity(fake({ state: joining }), 0, t)).toEqual({
      kind: "busy",
      text: "Starting the language server…",
    });
  });

  test("a download of an unknown size has no fraction", () => {
    const pg = fake({
      state: { engine: "loading", awaitsEngine: true, download: { loaded: 50, total: 0 } },
    });
    expect(playgroundActivity(pg, 0, t)).toEqual({ kind: "busy", text: "Downloading Echo…" });
    expect(
      playgroundActivity(fake({ state: { engine: "loading", awaitsEngine: true } }), 0, t).fraction,
    ).toBe(undefined);
    // An example that was chosen, whose files are on their way (D263).
    const example = fake({ state: { exampleLoading: "Two files" } });
    expect(playgroundActivity(example, 0, t).text).toBe("Downloading Two files…");
  });

  test("a fraction stays between 0 and 1", () => {
    const pg = fake({
      state: { engine: "loading", awaitsEngine: true, download: { loaded: 300, total: 200 } },
    });
    expect(playgroundActivity(pg, 0, t).fraction).toBe(1);
  });

  test("starting, restarting and the language server are busy", () => {
    const starting = { engine: "starting", awaitsEngine: true };
    expect(playgroundActivity(fake({ state: starting }), 0, t).text).toBe("Starting Echo…");
    // Nothing goes on in a playground that did not ask for the engine (D12).
    expect(playgroundActivity(fake({ state: { engine: "starting" } }), 0, t).kind).toBe("none");
    expect(playgroundActivity(fake({ state: { engine: "restarting" } }), 0, t).text).toBe(
      "Restarting Echo…",
    );
    // Before the package names its language: a whole sentence, no noun filled in (D103).
    const unnamed = { ...fake({ state: starting }), language: undefined };
    expect(playgroundActivity(unnamed, 0, t).text).toBe("Starting the language…");
    const server = playgroundActivity(fake({ state: { server: "starting" } }), 0, t);
    expect(server.kind).toBe("busy");
  });

  test("a run in progress names its time after five seconds", () => {
    const early = playgroundActivity(fake({ state: { running: ["run"] }, since: 1000 }), 3000, t);
    expect(early).toEqual({ kind: "busy", text: "Running…" });
    const late = playgroundActivity(fake({ state: { running: ["run"] }, since: 1000 }), 8000, t);
    expect(late.text).toContain("7 s");
  });

  test("a failed package, engine or server is a failure in words", () => {
    const states = [
      [{ package: "failed" }, "The package did not load."],
      [{ engine: "failed" }, "The engine could not start."],
      [{ server: "failed" }, "The language server failed."],
    ] as const;
    // What the reader can do something about has a sentence of its own; no text of an error shows (D226).
    const own = [
      [error.code, undefined],
      ["package-invalid", undefined],
      ["frame-blocked", t("frameBlocked")],
      ["no-webassembly", t("noWebAssembly")],
      ["browser-too-old", t("browserTooOld")],
      ["network", "The download failed. Check your connection and try again."],
      ["remote-refused", "The site's server cannot be used now. Try again later."],
    ] as const;
    for (const [state, general] of states)
      for (const [code, help] of own) {
        const pg = fake({ state: { ...state, error: { ...error, code } } });
        expect(playgroundActivity(pg, 0, t)).toEqual({ kind: "failed", text: help ?? general });
        expect(playgroundFailure(pg, t)).toBe(help ?? general);
      }
    expect(playgroundFailure(fake(), t)).toBeUndefined();
  });

  test("a check that was stopped is a problem, but where the code runs all the same (D208)", () => {
    const text = t("checkingStopped");
    for (const engine of ["ready", "restarting"]) {
      const pg = fake({ state: { engine, stuck: true } });
      expect(playgroundActivity(pg, 0, t)).toEqual({ kind: "failed", text });
      expect(playgroundFailure(pg, t)).toBe(text);
    }
    const running = fake({ state: { stuck: true, running: ["run"] } });
    expect(playgroundActivity(running, 0, t)).toEqual({ kind: "busy", text: "Running…" });
  });

  test("a run that failed or timed out is a failure; a stop and an error are not", () => {
    expect(playgroundActivity(fake({ status: "failed" }), 0, t).kind).toBe("failed");
    expect(playgroundActivity(fake({ status: "timeout" }), 0, t)).toEqual({
      kind: "failed",
      text: "Stopped: it took too long.",
    });
    expect(playgroundActivity(fake({ status: "cancelled" }), 0, t).kind).toBe("none");
    expect(playgroundActivity(fake({ status: "error" }), 0, t).kind).toBe("none");
  });

  test("an output on its own: running, failed, or nothing", () => {
    expect(outputActivity(fake({ status: "running" }), "run", 0, t).kind).toBe("busy");
    expect(
      outputActivity(fake({ status: "failed", error: { message: "Bad" } }), "run", 0, t).text,
    ).toBe("Could not run: Bad");
    // The package's words show; an error of the page's code, or of a file, is the developer's.
    const failed = (code: string) =>
      outputActivity(fake({ status: "failed", error: { ...error, code } }), "run", 0, t).text;
    expect(failed("worker-failed")).toBe(`Could not run: ${error.message}`);
    expect(failed("package-invalid")).toBe("Could not run.");
    expect(failed("code-too-long")).toBe("The code is too long. Make it shorter and try again.");
    expect(failed("network")).toBe("The download failed. Check your connection and try again.");
    // A remote that went away under the run: its error, not a worker's words.
    expect(failed("remote-failed")).toBe("The site's server cannot be used now. Try again later.");
    // Another run's end restarted the engine: the reader's words, not the error's (D180).
    const restarted = { code: "engine-restarted", message: "the engine was restarted" };
    expect(outputActivity(fake({ status: "failed", error: restarted }), "run", 0, t).text).toBe(
      "The engine was restarted. Run it again.",
    );
    expect(outputActivity(fake({ status: "ok" }), "run", 0, t).kind).toBe("none");
  });
});
