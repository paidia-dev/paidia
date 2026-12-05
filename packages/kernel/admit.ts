/**
 * Admission (docs/plan.md D105, D111): what lets a connection start, sync and produce. It runs
 * inside `Connection.start`, `sync`, `produce` and `action` (`connection.ts`), so a model that
 * forgets cannot skip it. The rules are D105's:
 *
 * - The site's own call (`by: "host"`) does not run foreign code (a share link, storage,
 *   another user, a remote change) before the reader ran that code: the reader's run is the
 *   consent, for the code as it was then, under the provenance it had then (`since`).
 * - A document that builds on a foreign cell (D92) needs the reader's run of that document: the
 *   kernel hashes the composed text the caller is about to send, and, at `produce`, the text
 *   the worker holds.
 * - An output that follows the code (`by: "auto"`), an item's action and document sync are not
 *   gated.
 *
 * `reader` is also a token that `node.ts` mints for tests under Node (never in a browser).
 */
import { documentHash, PlaygroundError } from "../protocol/index.ts";

/** Who asks: the reader's own control, the site's script, or an output that follows the code. */
export type By = "reader" | "host" | "auto";

/** A stand-in for the reader in tests under Node (`node.ts`); refused where `document` exists. */
export interface ReaderToken {
  readonly reader: true;
}

/** Who wrote a text (D105): the page, the reader, or someone else (a share link, another user, a remote change). */
export type Provenance = "page" | "reader" | "foreign";

/** The document an act concerns, as the model composed it. */
export interface WhyDocument {
  /** The provenance of the playground's own code. */
  provenance: Provenance;
  /** When that provenance began (any number that changes with it): a consent given before does not carry over. */
  since: number;
  /** The code the reader's run consents to. */
  code: string;
  /** The composed document (setup, prelude, the cells it builds on, the code), as it will be sent. */
  text: string;
  /** The provenance of the cells it builds on (D92): `foreign` if any is. */
  builds: Provenance;
}

/** Why a connection is asked to act: who asks, about which document. */
export interface Why {
  by: By | ReaderToken;
  document: WhyDocument;
}

const tokens = new WeakSet<object>();

/** @internal A new reader token; only `node.ts` calls this. */
export function mintToken(): ReaderToken {
  const token = Object.freeze({ reader: true as const });
  tokens.add(token);
  return token;
}

/** Whether `by` is the reader: `"reader"`, or a token `node.ts` minted. */
export function byReader(by: Why["by"]): boolean {
  return by === "reader" || (typeof by === "object" && by !== null && tokens.has(by));
}

const refusal = (part: "code" | "cells") =>
  new PlaygroundError(
    "foreign-code",
    part === "cells"
      ? "run() was refused: a cell this one builds on holds code from a share link, another user or a remote change, and the reader has not run it yet; it runs when the reader presses Run"
      : "run() was refused: the code came from a share link, another user or a remote change, and the reader has not run it yet; it runs when the reader presses Run",
  );

/** One connection's consents: what the reader ran, and under which provenance. */
export class Admission {
  #code: { code: string; since: number } | undefined;
  #document: string | undefined;
  #sent: string | undefined;

  /** A run (`start("run")`, `produce`): refused with `foreign-code` where D105 says so. */
  run(why: Why): void {
    if (why.by === "auto") return;
    const reader = byReader(why.by);
    const d = why.document;
    if (d.builds === "foreign") {
      const hash = documentHash(d.text);
      if (reader) this.#document = hash;
      else if (this.#document !== hash) throw refusal("cells");
    }
    if (d.provenance === "foreign") {
      if (reader) this.#code = { code: d.code, since: d.since };
      else if (this.#code?.code !== d.code || this.#code.since !== d.since) throw refusal("code");
    }
  }

  /**
   * A produce: the run's rule, then the same on what the worker holds (`sent`, the composed
   * document as the kernel sent it), for a document that builds on a foreign cell.
   */
  produce(why: Why, sent: string | undefined): void {
    this.run(why);
    if (why.by === "auto" || why.document.builds !== "foreign" || sent === undefined) return;
    const hash = documentHash(sent);
    if (byReader(why.by)) this.#sent = hash;
    else if (this.#sent !== undefined && this.#sent !== hash) throw refusal("cells");
  }

  /** The language server's start: not gated (D105); the place W6's rule goes. */
  lsp(_why: Why): void {}

  /** Document sync: not gated (D105); the place W6's rule goes. */
  sync(_why: Why): void {}

  /** An item's action: not gated (D105); the place W6's rule goes. */
  action(_why: Why): void {}
}
