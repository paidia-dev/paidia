/**
 * The `remote` feature (docs/plan.md D93, D115, D117): an engine on a remote the site
 * operates. It holds what the reader's agreement to send code there needs: the remote the
 * playground names (an unknown one is its error state, `remote-unknown`), the `remote` part of
 * the state (`unused`, `consent`, `connecting`, `connected`, ...), the presses held back until
 * the reader agrees, and the elements that name the remote's host (a press through one, connected,
 * visible and showing the host, is that agreement).
 *
 * Without it the model starts no worker on a remote, so a bundle of `createModel()` that leaves it
 * out never sends code anywhere: where Run's worker is there, a run and `activate()` reject with
 * `remote-consent`; where only the language server is, Run works in the browser and the playground
 * has no server and no error (D125). The facade loads it when a playground names a remote or its
 * package has a worker that runs on one.
 */
import { type Connection, settings } from "../../kernel/index.ts";
import { PlaygroundError } from "../../protocol/index.ts";
import { builtin, reachesRemote } from "../model/internals.ts";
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

  /** Run goes to the remote: with only the language server there, Run is not the question (D125). */
  const runs = (conn: Connection): boolean => reachesRemote(conn, "outputs");

  /**
   * The reader has not agreed to send the code (for this text, if it is foreign), and Run would
   * send it; with `check`, only the language server would.
   */
  const blocked = (conn: Connection | undefined, check = false): boolean =>
    conn !== undefined &&
    !conn.remote.consented &&
    (check ? !runs(conn) && reachesRemote(conn, "lsp") : runs(conn));

  /** The remote's refusal, if that is what the engine failed with last. */
  function refusal(
    conn: Connection,
    base: Pick<RemoteState, "name" | "host">,
  ): RemoteState | undefined {
    const failure: unknown = conn.failure;
    if (!(failure instanceof PlaygroundError && failure.code.startsWith("remote-")))
      return undefined;
    return {
      ...base,
      status: "refused",
      ...("retrySeconds" in failure && typeof failure.retrySeconds === "number"
        ? { retrySeconds: failure.retrySeconds }
        : {}),
    };
  }

  function stateOf(conn: Connection | undefined): RemoteState | undefined {
    const remote = conn?.remote.facts;
    if (!conn || !remote) return undefined;
    const base = { name: remote.name, host: remote.host };
    if (conn.remote.workers.length === 0) return { ...base, status: "unused" };
    if (!conn.remote.consented)
      return runs(conn)
        ? { ...base, status: "consent", ...(asks > 0 ? { asks } : {}) }
        : { ...base, status: "consent", check: true };
    const engine = conn.state;
    switch (engine.kind) {
      // Ready, and the remote refused a worker that runs only there: the rest runs here (D125).
      case "ready":
        return refusal(conn, base) ?? { ...base, status: "connected" };
      case "loading":
      case "restarting":
        return { ...base, status: "connecting" };
      case "starting":
        return engine.queued !== undefined && engine.queued > 0
          ? { ...base, status: "queued", queued: engine.queued }
          : { ...base, status: "connecting" };
      case "failed":
        return refusal(conn, base) ?? { ...base, status: "idle" };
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
        `running ${conn.package.manifest.name} sends the code to ${conn.remote.facts?.host ?? "the site's remote"}: the reader has to agree first, with a press on a control that names the host`,
      );
    },
    // The reader's agreement: only a press through an element that names the host carries it. A
    // press without it is held back, and the view asks. An output that follows the code never
    // starts a remote by itself: it waits for the reader's Run.
    held(conn, kind, by, check) {
      if (!blocked(conn, check)) return false;
      if (kind === "auto") return true;
      if (kind === "host") return false;
      if (by !== "auto" && conn.remote.allow(by)) {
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
        entry.off = conn.remote.names(entry.element, { question: entry.question });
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
      // The caller's own key, never one on `Object.prototype`: the question's button agrees for foreign text.
      const question = Object.hasOwn(options, "question") && options.question === true;
      const entry = {
        element,
        question,
        off: core.connection()?.remote.names(element, { question }),
      };
      named.add(entry);
      return () => {
        entry.off?.();
        named.delete(entry);
      };
    },
  };
});
