/**
 * The kit's checks of stepping (docs/plan.md D95, docs/protocol.md §5.2.1), for a package whose
 * manifest declares `steps`, `checking`, `inspect` or `viewRange` in a variant. On workers of its
 * own, initialized as a host that serves `checking` and renders every kind (the protocol's and the
 * package's), on the first example (the tag search alone tries the others, then puts the first back):
 *
 * - the worker names what the manifest declares, and declares what it names: a page loads the
 *   feature by the manifest, and the kernel sends only what the worker named;
 * - `playground/step`: on, on again, back and to the document's end, each answered with a position
 *   inside the document, never past where it was asked to go on from when it steps back;
 * - `playground/checking`: each notification fits its schema, and one came;
 * - `playground/inspect`: on the first tagged item the outputs give, an answer that fits its
 *   schema. The examples are tried in order, each output at the document's end and, for one that
 *   needs a place, at the end of its lines too (a goal may be open only inside a proof), up to
 *   `INSPECT_ASKS` produces; skipped when none gave a tag;
 * - `playground/viewRange`: sent, and the worker still steps after it.
 *
 * Each check is named `<label>: steps: <check>`.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { composeDocument } from "../../data/prefix.ts";
import { Client, Router } from "../../kernel/node.ts";
import {
  checkItem,
  checkingParams,
  formatIssues,
  type Item,
  inspectResult,
  KINDS,
  type Manifest,
  METHOD,
  METHODS,
  type Position,
  type ProduceResult,
  stepResult,
  streamedItems,
  taggedTexts,
  validate,
  WORKER_FEATURES,
  workerFeatures,
} from "../../protocol/index.ts";
import type { NodeWorker } from "../node-host.ts";

/** The worker features this section checks: those the host sends a method of the outputs for. */
const ASKED = WORKER_FEATURES.filter((f) =>
  Object.values(METHOD).some(
    (row) =>
      "feature" in row &&
      row.role === "outputs" &&
      row.feature.side === "worker" &&
      row.feature.name === f,
  ),
);
/** The features a manifest may declare that bring this section on: those, and `checking`. */
const DECLARED = new Set<string>([...ASKED, "checking"]);

/** How long the kit waits for a `playground/checking`, in ms. */
const CHECKING_WAIT_MS = 2000;

/** The most produces the kit asks while it looks for a tagged item. */
export const INSPECT_ASKS = 64;

/** The most places in one example an output that needs a place is asked at. */
const PLACES = 24;

/** The end of each non-empty line from `from` on, at most `PLACES`, spread over the text. */
function placesOf(text: string, from: number): Position[] {
  const all = text
    .split("\n")
    .map((line, i) => ({ line: i, character: line.length }))
    .filter((p) => p.line >= from && p.character > 0);
  if (all.length <= PLACES) return all;
  return Array.from(
    { length: PLACES },
    (_, i) => all[Math.floor((i * all.length) / PLACES)] as Position,
  );
}

export async function checkSteps(
  dir: string,
  manifest: Manifest,
  chosen: { worker: Manifest["workers"][number]; start: () => NodeWorker }[],
  label: string,
  options: { patienceMs?: number | undefined },
  note: (check: string, ok: boolean, message?: string) => void,
): Promise<void> {
  const declared = new Set(
    manifest.workers.flatMap((w) => w.variants.flatMap((v) => v.features ?? [])),
  );
  if (![...declared].some((f) => DECLARED.has(f))) return;
  const example = manifest.examples[0];
  const at = (check: string) => `${label}: steps: ${check}`;
  const patience = options.patienceMs ?? 60_000;
  const started = chosen.map((c) => ({ ...c, node: c.start() }));
  try {
    try {
      await Promise.all(started.map((s) => s.node.ready));
    } catch (error) {
      note(at("start"), false, String(error));
      return;
    }
    const router = new Router(
      started.map((s) => ({ id: s.worker.id, serves: s.worker.serves, channel: s.node.channel })),
    );
    const client = new Client(router);
    const checking: unknown[] = [];
    client.onNotification(METHOD.checking.name, (p) => checking.push(p));
    const streamed = new Map<string | number, Item[]>();
    client.onNotification(METHODS.items, (p) => {
      const params = streamedItems(p);
      if (!params) return;
      const list = streamed.get(params.request) ?? [];
      for (const raw of params.items) {
        const item = checkItem(raw);
        if (typeof item !== "string") list.push(item);
      }
      streamed.set(params.request, list);
    });
    try {
      const init = await client.request(
        "initialize",
        {
          processId: null,
          rootUri: null,
          locale: "en",
          capabilities: {
            experimental: {
              playground: {
                version: 1,
                kinds: [
                  ...new Set([
                    ...Object.keys(KINDS),
                    ...manifest.outputs.flatMap((o) => o.kinds),
                    ...(manifest.renderers ?? []).map((r) => r.kind),
                  ]),
                ],
                features: ["checking"],
              },
            },
          },
        },
        { timeoutMs: patience },
      ).result;
      client.notify("initialized", {});
      const named = new Set(workerFeatures(init));
      const asked = ASKED.filter((f) => named.has(f));

      // The manifest and the worker agree.
      const unnamed = ASKED.filter((f) => declared.has(f) && !named.has(f));
      const undeclared = asked.filter((f) => !declared.has(f));
      note(
        at("features"),
        unnamed.length === 0 && undeclared.length === 0,
        [
          ...unnamed.map((f) => `the manifest declares ${f}, the worker does not name it`),
          ...undeclared.map(
            (f) => `the worker names ${f}, no variant of the manifest declares it: no page asks`,
          ),
        ].join("; ") || undefined,
      );
      if (!example) return;

      const read = (path: string | undefined) =>
        path === undefined ? Promise.resolve(undefined) : readFile(join(dir, path), "utf8");
      const compose = async (ex: Manifest["examples"][number]) => {
        const [code, setup, prelude] = await Promise.all([
          read(ex.path),
          read(ex.setup),
          read(ex.prelude),
        ]);
        return composeDocument({ setup, prelude, code: code ?? "" }, manifest);
      };
      const doc = await compose(example);
      const uri = `playground:///conformance/steps${manifest.extensions[0] ?? ""}`;
      client.notify("textDocument/didOpen", {
        textDocument: {
          uri,
          languageId: manifest.languageId ?? manifest.id,
          version: 1,
          text: doc.text,
        },
      });
      const lines = doc.text.split("\n");
      const end: Position = {
        line: lines.length - 1,
        character: (lines.at(-1) ?? "").length,
      };
      const inside = (p: Position) =>
        p.line >= 0 &&
        p.character >= 0 &&
        (p.line < end.line || (p.line === end.line && p.character <= end.character));
      const before = (a: Position, b: Position) =>
        a.line < b.line || (a.line === b.line && a.character <= b.character);

      // Stepping.
      if (named.has("steps")) {
        const problems: string[] = [];
        const step = async (to: unknown, from?: Position): Promise<Position | undefined> => {
          const answer = await client.request(
            METHOD.step.name,
            { textDocument: { uri }, ...(from ? { from } : {}), to },
            { timeoutMs: patience },
          ).result;
          const result = validate(stepResult, answer);
          if (!result.ok) {
            problems.push(`${JSON.stringify(to)}: ${formatIssues(result.issues)}`);
            return undefined;
          }
          if (!inside(result.value.position))
            problems.push(
              `${JSON.stringify(to)}: ${JSON.stringify(result.value.position)} lies past the document`,
            );
          return result.value.position;
        };
        try {
          const first = await step("next");
          const second = first && (await step("next", first));
          const back = second && (await step("previous", second));
          if (second && back && !before(back, second))
            problems.push(
              `previous from ${JSON.stringify(second)} went on, to ${JSON.stringify(back)}`,
            );
          await step(end, back);
        } catch (error) {
          problems.push(String(error));
        }
        note(at("step"), problems.length === 0, problems.join("; ") || undefined);
      }

      // What the worker still checks.
      if (declared.has("checking")) {
        const until = Date.now() + CHECKING_WAIT_MS;
        while (checking.length === 0 && Date.now() < until)
          await new Promise((r) => setTimeout(r, 20));
        const wrong = checking
          .map((p) => validate(checkingParams, p))
          .flatMap((r) => (r.ok ? [] : [formatIssues(r.issues)]));
        note(
          at("checking"),
          checking.length > 0 && wrong.length === 0,
          checking.length === 0
            ? `no ${METHOD.checking.name} came in ${CHECKING_WAIT_MS} ms of stepping`
            : wrong.join("; ") || undefined,
        );
      }

      // The document's version: the tag search may show the other examples.
      let version = 1;

      // A tag's detail, on the first tagged item the outputs give.
      if (named.has("inspect")) {
        let found: { output: string; item: string; tag: string } | undefined;
        let asks = 0;
        const tagged = async (
          output: Manifest["outputs"][number],
          shown: ReturnType<typeof composeDocument>,
          place: Position | undefined,
        ) => {
          const pending = client.request<ProduceResult>(
            METHODS.produce,
            {
              output: output.id,
              textDocument: { uri },
              trigger: place ? "demand" : output.triggers[0],
              ...(shown.firstLine ? { firstLine: shown.firstLine } : {}),
              ...(place ? { range: { start: place, end: place } } : {}),
            },
            { timeoutMs: patience },
          );
          const result = await pending.result.catch(() => undefined);
          const items = [...(streamed.get(pending.id) ?? [])];
          for (const raw of result?.items ?? []) {
            const item = checkItem(raw);
            if (typeof item !== "string") items.push(item);
          }
          for (const item of items) {
            const tag = taggedTexts(item).find((t) => t.tags?.length)?.tags?.[0];
            if (tag && item.id) return { output: output.id, item: item.id, tag: tag.id };
          }
          return undefined;
        };
        for (const [index, ex] of manifest.examples.entries()) {
          if (found || asks >= INSPECT_ASKS) break;
          const shown = index === 0 ? doc : await compose(ex);
          if (index > 0)
            client.notify("textDocument/didChange", {
              textDocument: { uri, version: ++version },
              contentChanges: [{ text: shown.text }],
            });
          const lines = shown.text.split("\n");
          const last: Position = { line: lines.length - 1, character: (lines.at(-1) ?? "").length };
          const places = [last, ...placesOf(shown.text, shown.firstLine ?? 0)];
          for (const output of manifest.outputs) {
            const placed = output.needs !== undefined && output.triggers.includes("demand");
            for (const place of placed ? places : [undefined]) {
              if (found || asks >= INSPECT_ASKS) break;
              asks++;
              found = await tagged(output, shown, place);
            }
          }
        }
        if (!found)
          note(
            at("inspect"),
            true,
            `skipped: no output gave an item with tags, on any example (${asks} produces asked)`,
          );
        else {
          try {
            const answer = await client.request(
              METHOD.inspect.name,
              { ...found, textDocument: { uri } },
              { timeoutMs: METHOD.inspect.limits.timeoutMs },
            ).result;
            const result = validate(inspectResult, answer);
            note(at("inspect"), result.ok, result.ok ? undefined : formatIssues(result.issues));
          } catch (error) {
            note(at("inspect"), false, String(error));
          }
        }
      }

      // The first example again, if the tag search showed another.
      if (version > 1)
        client.notify("textDocument/didChange", {
          textDocument: { uri, version: ++version },
          contentChanges: [{ text: doc.text }],
        });

      // The lines in view: the worker still steps after it.
      if (named.has("viewRange")) {
        client.notify(METHOD.viewRange.name, {
          textDocument: { uri },
          range: { start: { line: 0, character: 0 }, end },
        });
        if (named.has("steps"))
          try {
            const answer = await client.request(
              METHOD.step.name,
              { textDocument: { uri }, to: "next" },
              { timeoutMs: patience },
            ).result;
            const ok = validate(stepResult, answer).ok;
            note(at("viewRange"), ok, ok ? undefined : "the step after it did not fit its schema");
          } catch (error) {
            note(at("viewRange"), false, String(error));
          }
        else note(at("viewRange"), true);
      }
      await client.request("shutdown", undefined, { timeoutMs: patience }).result.catch(() => {});
    } catch (error) {
      note(at("initialize"), false, String(error));
    } finally {
      client.close();
      router.close();
    }
  } finally {
    await Promise.all(started.map((s) => s.node.terminate()));
  }
}
