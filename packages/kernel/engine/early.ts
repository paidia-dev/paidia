/**
 * What the page made ready of a package before the reader's first start (docs/plan.md D175), for
 * the engine's handle (`./handle.ts`): its files (`./ahead.ts`) and, where the site asked for it,
 * its engine, started and waiting. A chunk of its own: a page that makes nothing ready has none
 * of it.
 *
 * - **Told nothing.** The engine that waits is given out to nobody. Its workers load their own
 *   files and get no `initialize`, so the kernel hands on nothing they say (`../peer.ts`); no text,
 *   edit or question of the page or the reader can reach them, for only the first admitted start
 *   takes the engine (`take`).
 * - **What a Run would start.** The variant the kernel would choose, judged as a first start
 *   judges it (D160), and the workers of the roles asked for that run here. One that runs on the
 *   site's remote is never started, whoever consents: the registry lets no engine open the remote
 *   while it waits (`EngineHandle.waits`).
 * - **One on the page.** Others get their files alone, until its place is free. The kernel limits
 *   live engines nowhere else; where it ever does, this one counts and goes first.
 * - **Given back**, the workers and their memory, not the files: once the document was hidden for
 *   `HIDDEN_MS` or the reader left it (also for the back/forward cache); at each `configure()`, so
 *   that no engine runs on under a setting the site has since made stricter; when an engine of
 *   another package starts and this one is not ready yet; and for another playground, once every
 *   one that asked for it is out of the page. Whoever asked may ask again (`Prepared.again`).
 * - **Silent.** One that fails while it waits is closed, and this package gets none again as long
 *   as a playground keeps it; the reader's start makes a fresh one, which reports as any does.
 */

import type { PreloadStage } from "../../data/preload.ts";
import { type Role, workersFor } from "../../protocol/index.ts";
import { freezeSandbox, onConfigure } from "../config.ts";
import type { Engine } from "../engine.ts";
import { Ahead, DONE, freed, isHidden, mayGoOn, NOT, type Prepared, whenFree } from "./ahead.ts";
import { detectUnmet } from "./judge.ts";
import type { HandleOptions } from "./handle.ts";
import {
  firstPlacement,
  knownUnmet,
  missingHere,
  placementOf,
  rowOf,
  type Unmet,
} from "./placement.ts";
import { REQUIREMENT_ROWS, type RequirementFacts, requiresAt } from "./requirements.ts";
import { onStart } from "./starts.ts";

/** How long the document is hidden, in ms, before an engine that waits is given back. */
export const HIDDEN_MS = 5 * 60_000;

/** The one on the page whose engine waits, or starts. */
let waits: Early | undefined;
let hidden: ReturnType<typeof setTimeout> | undefined;
let watching = false;
/** The console said why no engine is started ahead here. */
let said = false;

const giveBack = (): void => waits?.giveBack();

/** Gives the engine that waits back once the document was hidden for long enough. */
function countHidden(): void {
  clearTimeout(hidden);
  if (waits && isHidden()) hidden = setTimeout(giveBack, HIDDEN_MS);
}

/** Watches, once for the page, for what gives an engine that waits back. */
function watch(): void {
  if (watching) return;
  watching = true;
  globalThis.document?.addEventListener("visibilitychange", countHidden);
  // In the back/forward cache no timer runs, and the memory would stay.
  globalThis.addEventListener?.("pagehide", giveBack);
  onConfigure(giveBack);
  onStart((engine) => waits?.yieldTo(engine));
}

/** What the handle does for it. */
export interface EarlyHost {
  /** What the variants' requirements are judged on now. */
  facts(): RequirementFacts;
  /** Makes an engine whose first start takes what `ahead` has. */
  make(ahead: Ahead): Engine;
  /** What the reader still has to download changed. */
  changed(): void;
}

export class Early {
  /** The files fetched so far: a start's, once it takes them. */
  files: Ahead;
  /** What rules a variant out, once that was detected (D160). */
  unmet: Unmet | undefined;
  readonly #options: HandleOptions;
  readonly #host: EarlyHost;
  /** Whether each playground that asked is still in the page. */
  readonly #askers = new Set<() => boolean>();
  #engine: Engine | undefined;
  #off: (() => void) | undefined;
  /** A start took this over, or the package's last playground left. */
  #over = false;
  #failed = false;

  constructor(options: HandleOptions, host: EarlyHost) {
    this.#options = options;
    this.#host = host;
    this.files = new Ahead(options);
  }

  /**
   * Makes the workers of `roles` ready for a playground that is `there`, or not any more. Resolves
   * with what came of it; never rejects.
   */
  async preload(
    stage: PreloadStage,
    roles: readonly Role[],
    there: () => boolean,
  ): Promise<Prepared> {
    this.#askers.add(there);
    await mayGoOn();
    if (this.#over) return DONE;
    const { manifest } = this.#options;
    const { choice, away } = await this.#judged();
    if (choice.index === undefined) return NOT;
    const remote = placementOf(manifest, away);
    const here = (r: Role) => workersFor(manifest, [r]).every((i) => !remote[i]);
    const wanted = workersFor(manifest, roles).filter((i) => !remote[i]);
    const files = await this.files.fetch(choice.index, wanted);
    if (this.#over) return DONE;
    this.#host.changed();
    return files.ready && stage === "engine" ? this.#start(roles.filter(here)) : files;
  }

  /** The engine for the first admitted start, if one was made: it is the caller's, waiting, starting or given back. */
  take(): Engine | undefined {
    const engine = this.#engine;
    this.#engine = undefined;
    this.#over = true;
    this.files.stop();
    this.#leave();
    return engine;
  }

  /** The package's last playground left: nothing is kept. */
  drop(): void {
    this.#over = true;
    this.files.stop();
    this.giveBack();
    this.files.drop();
  }

  /** Stops the engine that waits; its files stay, and a start starts it anew. */
  giveBack(): void {
    this.#leave();
    this.#engine?.close();
  }

  /** `engine` starts: the reader waits for it, and one that is not ready here gives way. */
  yieldTo(engine: object): void {
    if (engine !== this.#engine && this.#engine?.state.kind !== "ready") this.giveBack();
  }

  #leave(): void {
    this.#off?.();
    this.#off = undefined;
    if (waits !== this) return;
    waits = undefined;
    freed();
  }

  /**
   * Where a start would put each worker, and the variant it would run. Where that variant needs
   * what only a frame can tell, it is asked as at a first start, which freezes the page's sandbox
   * settings (D105); else they stay open.
   */
  async #judged(): Promise<ReturnType<typeof firstPlacement>> {
    const { manifest, remote, missing = missingHere } = this.#options;
    const facts = this.#host.facts();
    const first = firstPlacement(manifest, remote, missing, this.unmet ?? knownUnmet(facts));
    const { index } = first.choice;
    const asks = (need: string) => rowOf(REQUIREMENT_ROWS, need)?.detect !== undefined;
    if (this.unmet || index === undefined || !requiresAt(manifest, index).some(asks)) return first;
    freezeSandbox();
    this.unmet = await detectUnmet(manifest, facts);
    return firstPlacement(manifest, remote, missing, this.unmet);
  }

  /** Starts the engine and leaves it waiting; resolves with what came of it. */
  async #start(roles: readonly Role[]): Promise<Prepared> {
    if (roles.length === 0 || this.#failed) return NOT;
    // Before the question: from the page's answer to the start nothing waits.
    await mayGoOn();
    if (this.#over) return DONE;
    const refused = this.#options.refused?.();
    if (refused !== undefined) {
      if (!said)
        console.warn(
          `paidia: preload="engine" started nothing: ${refused}. The files are downloaded, and Run starts the engine.`,
        );
      said = true;
      return NOT;
    }
    if (waits && waits !== this) {
      if ([...waits.#askers].some((there) => there())) return { ready: false, again: whenFree() };
      waits.giveBack();
    }
    waits = this;
    // Heard from here on: the engine may be given back before it is ready.
    const again = whenFree();
    watch();
    // As at any first start, before the engine is made (D105).
    freezeSandbox();
    try {
      this.#engine ??= this.#host.make(this.files);
    } catch {
      this.#fail(true);
      return NOT;
    }
    this.#off ??= this.#engine.onState(({ kind }) => {
      if (kind === "failed" || kind === "restarting") this.#fail(kind === "failed");
    });
    const started = await this.#engine.activate(roles).then(
      () => true,
      () => false,
    );
    if (this.#over) return DONE;
    if (waits !== this && !this.#failed) return { ready: false, again };
    return started ? { ready: true, again } : NOT;
  }

  /** The engine failed while it waited: it goes, and with a start that `ended` the files that it took. */
  #fail(ended: boolean): void {
    this.#failed = true;
    this.giveBack();
    if (!ended) return;
    this.#engine = undefined;
    this.files.stop();
    this.files.drop();
    this.files = new Ahead(this.#options);
    this.#host.changed();
  }
}
