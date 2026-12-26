/**
 * The kit's editor-feature checks again, through the host's language-server
 * session (docs/plan.md D85) instead of raw requests: a package must answer
 * the same way to both, while the session is built beside the editor's library
 * client. Each check is named `session <feature>`.
 *
 * The session runs on workers of its own and initializes them as a page does:
 * the host's capabilities and features, and a locale (D84). `session initialize`
 * checks that the package answers it and names the same features it named to
 * the kit's own client.
 */
import { isDeepStrictEqual } from "node:util";
import { type Channel, linkOver } from "../kernel/node.ts";
import { type LspSession, LspConnection, type SessionDiagnostics } from "../core/lsp-session.ts";
import { type Manifest, workerFeatures } from "../protocol/index.ts";
import { snippetFinding } from "./checks/snippets.ts";
import type { KitOptions } from "./kit.ts";
import type { Connected } from "./workers.ts";

type Note = (check: string, ok: boolean, message?: string) => void;

/** Workers started for the session alone: their channel, and how to stop them. */
export interface SessionWorkers {
  channel: Channel;
  /** Settles once the one that serves `lsp` ended, with why. */
  ended: Promise<Error>;
  /** Those that ended by themselves, each with why (./workers.ts). */
  fallen: Connected["fallen"];
  close(): Promise<void>;
}

/**
 * The first non-empty diagnostics a server gives for the document as it is, for as long as
 * `patience` allows. A server whose real diagnostics come late under load (a language server in
 * WebAssembly) publishes nothing, or an empty list, before them; `diagnosticsSettled()` would
 * judge that as none. A document that must have none keeps the settled form.
 */
async function firstDiagnostics(session: LspSession, patience: number): Promise<unknown[]> {
  session.flush();
  const version = session.version;
  const found = (d: SessionDiagnostics) =>
    d.items.length > 0 && (d.version === undefined || d.version >= version);
  if (found(session.diagnostics)) return session.diagnostics.items;
  return new Promise((resolve) => {
    let off = () => {};
    const timer = setTimeout(() => {
      off();
      resolve(session.diagnostics.items);
    }, patience);
    // Nobody waits for it any more once the worker ended.
    timer.unref();
    off = session.onDiagnostics((d) => {
      if (!found(d)) return;
      clearTimeout(timer);
      off();
      resolve(d.items);
    });
  });
}

/**
 * `start` makes the session's workers; `named` is what the package named to
 * the kit's client at `initialize` (its features).
 */
export async function checkSession(
  start: () => Promise<SessionWorkers>,
  named: readonly string[],
  manifest: Manifest,
  options: KitOptions,
  note: Note,
  label: string,
): Promise<void> {
  const wanted =
    options.diagnostic ||
    options.hover ||
    options.completion ||
    options.inlayHints ||
    options.signatureHelp ||
    options.definition;
  if (!wanted) return;
  const at = (check: string) => `${label}: session ${check}`;
  const patience = options.patienceMs ?? 60_000;
  let workers: SessionWorkers;
  try {
    workers = await start();
  } catch (error) {
    note(at("initialize"), false, String(error));
    return;
  }
  const link = linkOver(workers.channel);
  /** What `asked` gives, or why the language server ended before it did. */
  const unlessEnded = <T>(asked: Promise<T>) =>
    Promise.race([
      asked,
      workers.ended.then((why) => {
        throw why;
      }),
    ]);
  let connection: LspConnection;
  try {
    // The locale a page in English gives (D84).
    connection = await unlessEnded(
      LspConnection.start(link, { timeoutMs: patience, locale: "en" }),
    );
  } catch (error) {
    note(at("initialize"), false, String(error));
    link.close();
    await workers.close();
    return;
  }
  const features = workerFeatures({ capabilities: connection.server });
  const list = (names: readonly string[]) => names.join(", ") || "none";
  note(
    at("initialize"),
    isDeepStrictEqual(features, [...named]),
    isDeepStrictEqual(features, [...named])
      ? `names ${list(features)}`
      : `names ${list(features)} to the session but ${list(named)} to the kit's client`,
  );
  const ext = manifest.extensions[0] ?? "";
  const open = (name: string, text: string) =>
    connection.open(
      `playground:///conformance/session-${name}${ext}`,
      manifest.languageId ?? manifest.id,
      text,
      link,
    );
  const run = async (check: string, body: () => Promise<string | undefined>) => {
    try {
      const problem = await unlessEnded(body());
      note(at(check), problem === undefined, problem);
    } catch (error) {
      note(at(check), false, String(error));
    }
  };
  try {
    if (options.diagnostic) {
      const { text } = options.diagnostic;
      await run("diagnostics", async () => {
        const session = open("diagnostic", text);
        const items = await firstDiagnostics(session, patience);
        return items.length > 0 ? undefined : "none for an erroneous document";
      });
    }
    if (options.hover) {
      const { text, line, character, contains } = options.hover;
      await run("hover", async () => {
        const answer = await open("hover", text).hover({ line, character });
        const shown = (answer?.contents ?? []).map((c) => c.value).join("\n");
        return shown.includes(contains) ? undefined : `got ${JSON.stringify(shown)}`;
      });
    }
    if (options.completion) {
      const { text, line, character, label: wanted } = options.completion;
      await run("completion", async () => {
        const { items } = await open("completion", text).completion({ line, character });
        const found = snippetFinding(items);
        if (found) note(at("snippets"), found.ok, found.message);
        return items.some((i) => i.label === wanted)
          ? undefined
          : `${wanted} not among ${items.length} items`;
      });
    }
    if (options.inlayHints) {
      const { text, range, contains } = options.inlayHints;
      await run("inlay hints", async () => {
        const { hints } = await open("inlay-hints", text).inlayHints(range);
        return hints.some((h) => h.label.includes(contains))
          ? undefined
          : `${JSON.stringify(contains)} not among ${JSON.stringify(hints.map((h) => h.label))}`;
      });
    }
    if (options.signatureHelp) {
      const { text, line, character, contains } = options.signatureHelp;
      await run("signature help", async () => {
        const help = await open("signature-help", text).signatureHelp({ line, character });
        const labels = (help?.signatures ?? []).map((s) => s.label);
        return labels.some((l) => l.includes(contains))
          ? undefined
          : `${JSON.stringify(contains)} not among ${JSON.stringify(labels)}`;
      });
    }
    if (options.definition) {
      const { text, line, character, target } = options.definition;
      await run("definition", async () => {
        const [place] = await open("definition", text).definition({ line, character });
        if (!place) return "no place for the name";
        const start = place.range.start;
        return target === undefined ||
          (start.line === target.line &&
            (target.character === undefined || start.character === target.character))
          ? undefined
          : `starts at ${start.line}:${start.character}`;
      });
    }
  } finally {
    for (const { id, why } of workers.fallen()) note(at(`worker ${id}`), false, why);
    connection.close();
    link.close();
    await workers.close();
  }
}
