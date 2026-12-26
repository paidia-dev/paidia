/**
 * The `remote` feature (docs/plan.md D93, D115, D117): an engine on a remote the site
 * operates. It asks for the reader's agreement to send code there: it gives the `remote` part of
 * the state (`unused`, `consent`, `connecting`, `connected`, ...), holds back the presses made
 * before the reader agrees (`CorePort.hold`), and registers the elements that name the remote's host
 * (a press through one, connected, visible and showing the host, is that agreement). They are asked once for the
 * playgrounds of a language, or once about checking and once about running. What follows the code of another one, and its language server there, waits
 * until the reader turns to it (D249).
 *
 * The model starts no worker on a remote without it, so a bundle of `createModel()` that leaves it
 * out never sends code anywhere: where Run's worker is there, a run and `activate()` reject with
 * `remote-consent`; where only the language server is, Run works in the browser and the playground
 * has no server and no error (D125). The table loads it when a playground names a remote or its
 * package has a worker that runs on one. A remote the site does not have is the model's error, and
 * where the site names none a package that runs on one only is refused with `no-variant`.
 */
import { PlaygroundError } from "../../protocol/index.ts";
import { type CorePort, coreFeature, type RemoteNow } from "../model/core-port.ts";
import { runOutputs } from "../runs.ts";
import type { FeatureHost } from "../model/feature.ts";
import type { RemoteState } from "../model/types.ts";

/** What `feature("remote")` gives. */
export interface RemoteApi {
  /**
   * Registers an element that names the remote's host: a press through it may send code to the
   * site's remote. The returned function unregisters it. With `question`, the element is a consent
   * question's: name the one that holds its words and its agreeing button, never one that also
   * holds its cancel. Only a press of a button inside it agrees, not one of its words (D158).
   */
  nameRemoteHost(element: Element, options?: { question?: boolean }): () => void;
  /**
   * The reader answered your question with no. `state.remote.declined` puts it away until there is a reason to ask again, and
   * until they agree in this playground, its text goes only with one that builds on it, also if they agree in another one. After a
   * yes to a check there it is a no to the run: the checks go on, and their next Run asks unless its button names the host.
   */
  decline(): void;
}

declare module "../model/feature.ts" {
  interface FeatureApis {
    remote: RemoteApi;
  }
}

/** The remote's refusal, if that is what the engine failed with last. */
function refusal(
  now: RemoteNow,
  base: Pick<RemoteState, "name" | "host" | "namesHost">,
): RemoteState | undefined {
  const failure: unknown = now.failure;
  if (!(failure instanceof PlaygroundError && failure.code.startsWith("remote-"))) return undefined;
  return {
    ...base,
    status: "refused",
    ...("retrySeconds" in failure && typeof failure.retrySeconds === "number"
      ? { retrySeconds: failure.retrySeconds }
      : {}),
    ...(now.again === undefined ? {} : { again: now.again }),
  };
}

/** The status while the engine is ready, by whether the remote's workers sleep (D240). */
const STATUS = { awake: "connected", asleep: "idle", waking: "connecting" } as const;

export const remote = coreFeature({
  name: "remote",
  install: (host: FeatureHost, core: CorePort): RemoteApi => {
    /** The presses held back until the reader agrees. */
    let asks = 0;
    /** What the question was about when the reader said no to it here last. */
    let no: { readonly asks: number; readonly agreed: boolean } | undefined;
    /** Whether the question that the last press held back raised is about a check of the code, not a run. */
    let checks = false;
    /** Whether that question is about a run, and the reader has not answered it. */
    let runWaits = false;

    function stateOf(now: RemoteNow): RemoteState {
      const its = { name: now.facts.name, host: now.facts.host };
      if (now.workers.length === 0) return { ...its, status: "unused" };
      const runs = now.reaches("outputs");
      const base = { ...its, ...(runs && now.namesHost ? { namesHost: true as const } : {}) };
      // A no stands also where another playground's Run took the text along: the next press here asks.
      // So does one that runs the code, where they agreed to have it checked alone.
      if (
        now.declined ||
        (!now.consented && !now.agreed) ||
        (runs && runWaits && !now.agreedToRun)
      ) {
        // Asked again after another press. Where no button names the host (D125), also once they agreed in another
        // playground: that is the way back.
        const declined = no?.asks === asks && (runs || no.agreed === now.agreed);
        return {
          ...base,
          status: "consent",
          ...(asks > 0 ? { asks } : {}),
          ...(declined ? { declined } : {}),
          // With only the language server there, Run is never the question (D125).
          ...(runs && !checks ? {} : { check: true }),
        };
      }
      // What the engine does there is for other playgrounds.
      if (!now.consented) return { ...base, status: "idle" };
      const engine = now.engine;
      switch (engine.kind) {
        // Ready, and the remote refused a worker that runs only there: the rest runs here (D125).
        case "ready":
          return refusal(now, base) ?? { ...base, status: STATUS[now.resting ?? "awake"] };
        case "loading":
        case "restarting":
          return { ...base, status: "connecting" };
        case "starting":
          return engine.queued !== undefined && engine.queued > 0
            ? { ...base, status: "queued", queued: engine.queued }
            : { ...base, status: "connecting" };
        case "failed":
          return refusal(now, base) ?? { ...base, status: "idle" };
        default:
          return { ...base, status: "idle" };
      }
    }

    const link = core.remote((now) => now && stateOf(now));

    // The reader's agreement: only a press through an element that names the host carries it. A
    // press without it is held back, and the view asks. An output that follows the code never
    // starts a remote by itself: it waits for the reader's Run, also where they agreed to a check alone. So does the
    // site's own run, which the kernel refuses.
    // The language server's start there (`check`) waits for the agreement, and a press that asks for it, or for
    // a step there, raises the question too.
    core.hold(({ kind, by, check, role }) => {
      const now = link.now();
      if (!now) return false;
      if (kind === "auto" && !check) return !now.follows && now.reaches(role);
      // A text that a Run took along is there to be checked; only that Run runs it (D249).
      if (kind === "auto" && now.consented) return false;
      // Who agreed to have the code checked there has said nothing of a run: it needs a yes too, once for the language.
      const covered = check || now.agreedToRun || !now.reaches(role);
      if (now.turned && (covered || kind !== "reader")) return false;
      // They agreed in another playground: a press in this one is no second question. One that
      // is not their own, as a click that a label forwards, turns to nothing: the kernel takes the call for the site's.
      if (now.agreed && covered && !now.declined && kind === "reader") {
        // What they agreed to stays as it is: this turns to the playground alone.
        if (by !== "auto") link.allow(by, true);
        return false;
      }
      if (!now.reaches(role)) return false;
      if (kind === "auto") return true;
      if (kind === "site") return false;
      // Where the language has nothing to run, its outputs that follow the code wait for no Run: the yes, and
      // the words of its question, cover them.
      const alone = check && (!now.reaches("outputs") || runOutputs(host.model.outputs).length > 0);
      if (by !== "auto" && link.allow(by, alone)) {
        runWaits = false;
        return false;
      }
      asks++;
      checks = alone;
      runWaits = !alone;
      link.changed();
      return true;
    });

    return {
      nameRemoteHost(element, options = {}) {
        // The caller's own key, never one on `Object.prototype`: the question's button agrees for foreign text.
        return link.names(element, Object.hasOwn(options, "question") && options.question === true);
      },
      decline() {
        const now = link.now();
        if (!now) return;
        no = { asks, agreed: now.agreed };
        runWaits = false;
        link.decline();
        link.changed();
      },
    };
  },
});
