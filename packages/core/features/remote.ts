/**
 * The `remote` feature (docs/plan.md D93, D115, D117): an engine on a remote the site
 * operates. It holds what the reader's agreement to send code there needs: the remote the
 * playground names (an unknown one is its error state, `remote-unknown`), the `remote` part of
 * the state (`unused`, `consent`, `connecting`, `connected`, ...), the presses held back until
 * the reader agrees, and the elements that name the remote's host (a press through one, connected,
 * visible and showing the host, is that agreement).
 *
 * Without it the model refuses to start a worker on a remote at all (`remote-consent`), so a
 * bundle of `createModel()` that leaves it out never sends code anywhere. The facade loads it
 * when a playground names a remote or its package has a worker that runs on one.
 */
import { type Connection, settings } from "../../kernel/index.ts";
import { PlaygroundError } from "../../protocol/index.ts";
import { builtin } from "../model/internals.ts";
import type { RemoteState } from "../model/types.ts";

/** What `loadFeature("remote")` gives, and the facade's `nameRemoteHost()` calls. */
export interface RemoteApi {
  /**
   * Registers an element that names the remote's host: a press through it may send code to the
   * site's remote. The returned function unregisters it.
   */
  nameRemoteHost(element: Element, options?: { question?: boolean }): () => void;
}

declare module "../model/feature.ts" {
  interface FeatureApis {
    remote: RemoteApi;
  }
}

export const remote = /* @__PURE__ */ builtin<RemoteApi>("remote", (host) => {
  const core = host.core;
  const named = new Set<{ element: Element; question: boolean; off: (() => void) | undefined }>();
  let asks = 0;

  // The remote is the site's: a name of its `configure({ remotes })`, never a URL (D93).
  const wanted = core.options.remote;
  const unknown =
    wanted !== undefined && wanted !== "off" && !settings().remotes.includes(wanted)
      ? new PlaygroundError(
          "remote-unknown",
          `remote ${JSON.stringify(wanted)} is not one of this site's remotes: name one that configure({ remotes }) holds, or "off"`,
        )
      : undefined;

  /** A worker that runs the outputs is on the remote (D125: with only the language server there, Run is not the question). */
  const runs = (conn: Connection): boolean => {
    const { workers } = conn.manifest;
    const serving = workers.filter((w) => w.serves.includes("outputs"));
    // A role no worker serves is answered by the first (D113).
    return (serving.length > 0 ? serving : workers.slice(0, 1)).some((w) =>
      conn.remoteWorkers.includes(w.id),
    );
  };

  /** The engine would start a worker on the remote, and the reader has not agreed (for this text, if it is foreign). */
  const blocked = (conn: Connection | undefined, check = false): boolean =>
    conn !== undefined && conn.remoteWorkers.length > 0 && !conn.consented && runs(conn) !== check;

  function stateOf(conn: Connection | undefined): RemoteState | undefined {
    const remote = conn?.remote;
    if (!conn || !remote) return undefined;
    const base = { name: remote.name, host: remote.host };
    if (conn.remoteWorkers.length === 0) return { ...base, status: "unused" };
    if (!conn.consented)
      return runs(conn)
        ? { ...base, status: "consent", ...(asks > 0 ? { asks } : {}) }
        : { ...base, status: "consent", check: true };
    const engine = conn.state;
    switch (engine.kind) {
      case "ready":
        return { ...base, status: "connected" };
      case "loading":
      case "restarting":
        return { ...base, status: "connecting" };
      case "starting":
        return engine.queued !== undefined && engine.queued > 0
          ? { ...base, status: "queued", queued: engine.queued }
          : { ...base, status: "connecting" };
      case "failed": {
        const failure: unknown = conn.failure;
        return failure instanceof PlaygroundError && failure.code.startsWith("remote-")
          ? {
              ...base,
              status: "refused",
              ...("retrySeconds" in failure && typeof failure.retrySeconds === "number"
                ? { retrySeconds: failure.retrySeconds }
                : {}),
            }
          : { ...base, status: "idle" };
      }
      default:
        return { ...base, status: "idle" };
    }
  }

  core.engine({
    // An unknown remote is this playground's error state; its package still loads.
    options: () => (unknown ? { remote: "off" } : undefined),
    state(conn) {
      const remote = stateOf(conn);
      return { ...(unknown ? { error: unknown } : {}), ...(remote ? { remote } : {}) };
    },
    // Nothing is sent to a remote before the reader agrees, and an unknown remote is an error.
    refuse(conn) {
      if (unknown) return unknown;
      if (!blocked(conn)) return undefined;
      return new PlaygroundError(
        "remote-consent",
        `running ${conn.manifest.name} sends the code to ${conn.remote?.host ?? "the site's remote"}: the reader has to agree first, with a press on a control that names the host`,
      );
    },
    // The reader's agreement: only a press through an element that names the host carries it. A
    // press without it is held back, and the view asks. An output that follows the code never
    // starts a remote by itself: it waits for the reader's Run.
    held(conn, kind, by, check) {
      if (!blocked(conn, check)) return false;
      if (kind === "auto") return true;
      if (kind === "host") return false;
      if (by !== "auto" && conn.allowRemote(by)) {
        core.refresh();
        return false;
      }
      asks++;
      core.refresh();
      return true;
    },
    // The elements that name the host are registered with the connection the model has now.
    bind(conn) {
      for (const entry of named) {
        entry.off?.();
        entry.off = conn.names(entry.element, { question: entry.question });
      }
    },
  });
  host.onDispose(() => {
    for (const entry of named) entry.off?.();
    named.clear();
  });
  core.refresh();

  return {
    nameRemoteHost(element, options = {}) {
      const entry = {
        element,
        question: options.question === true,
        off: core.connection()?.names(element, { question: options.question === true }),
      };
      named.add(entry);
      return () => {
        entry.off?.();
        named.delete(entry);
      };
    },
  };
});
