import { describe, expect, test } from "vitest";
import { createTranslator } from "../i18n.ts";
import type { PlaygroundModel } from "../facade.ts";
import { outputActivity, playgroundActivity, playgroundFailure } from "./status.ts";

const t = createTranslator("en");

interface Fake {
  state?: Record<string, unknown>;
  status?: string;
  error?: { message: string };
  since?: number;
  usesError?: { code: string; message: string };
}
/** Just enough of a playground for the status functions. */
function fake({
  state = {},
  status = "idle",
  error,
  since,
  usesError,
}: Fake = {}): PlaygroundModel {
  return {
    state: { package: "loaded", engine: "ready", server: "none", running: [], ...state },
    language: { name: "Echo" },
    snapshot: { usesError },
    outputs: [{ id: "run", triggers: ["run"] }],
    output: () => ({ status, items: [], ...(error ? { error } : {}) }),
    progressOf: () => (since === undefined ? {} : { since }),
  } as unknown as PlaygroundModel;
}

describe("the toolbar's activity", () => {
  test("nothing when all is well", () => {
    expect(playgroundActivity(fake(), 0, t)).toEqual({ kind: "none", text: "" });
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

  test("the remote's waiting is busy; its refusal, with the same words, a problem (D93)", () => {
    const remote = { name: "run", host: "run.example.org" };
    const queued = playgroundActivity(
      fake({ state: { engine: "starting", remote: { ...remote, status: "queued", queued: 2 } } }),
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
  });

  test("a download of a known size has a fraction and a percentage in its words", () => {
    const pg = fake({ state: { engine: "loading", progress: { loaded: 50, total: 200 } } });
    expect(playgroundActivity(pg, 0, t)).toEqual({
      kind: "busy",
      text: "Downloading Echo… 25%",
      fraction: 0.25,
    });
  });

  test("a language server that comes after Run says its download, then its start (D178)", () => {
    const joining = { engine: "ready", server: "starting" } as const;
    const pg = fake({ state: { ...joining, progress: { loaded: 50, total: 200 } } });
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
    const pg = fake({ state: { engine: "loading", progress: { loaded: 50, total: 0 } } });
    expect(playgroundActivity(pg, 0, t)).toEqual({ kind: "busy", text: "Downloading Echo…" });
    expect(playgroundActivity(fake({ state: { engine: "loading" } }), 0, t).fraction).toBe(
      undefined,
    );
  });

  test("a fraction stays between 0 and 1", () => {
    const pg = fake({ state: { engine: "loading", progress: { loaded: 300, total: 200 } } });
    expect(playgroundActivity(pg, 0, t).fraction).toBe(1);
  });

  test("starting, restarting and the language server are busy", () => {
    expect(playgroundActivity(fake({ state: { engine: "starting" } }), 0, t).text).toBe(
      "Starting Echo…",
    );
    expect(playgroundActivity(fake({ state: { engine: "restarting" } }), 0, t).text).toBe(
      "Restarting Echo…",
    );
    // Before the package names its language: a whole sentence, no noun filled in (D103).
    const unnamed = { ...fake({ state: { engine: "starting" } }), language: undefined };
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
    for (const state of [{ package: "failed" }, { engine: "failed" }, { server: "failed" }]) {
      const pg = fake({ state: { ...state, error: { message: "Boom" } } });
      expect(playgroundActivity(pg, 0, t)).toEqual({ kind: "failed", text: "Boom" });
      expect(playgroundFailure(pg, t)).toBe("Boom");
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
    // Another run's end restarted the engine: the reader's words, not the error's (D180).
    const error = { code: "engine-restarted", message: "the engine was restarted" };
    expect(outputActivity(fake({ status: "failed", error }), "run", 0, t).text).toBe(
      "The engine was restarted. Run it again.",
    );
    expect(outputActivity(fake({ status: "ok" }), "run", 0, t).kind).toBe("none");
  });
});
