/**
 * The types of `Calls` (`connection.ts`), held by the calls its users write, and of a connection's
 * members that admit nothing: `tsc` checks this file (`lint`), and nothing in it is sent. A
 * function below is never run.
 */
import { describe, expectTypeOf, it } from "vitest";
import {
  type Deferred,
  type Item,
  METHOD,
  type PageRequest,
  type ProduceParams,
  type ProduceResult,
  type Role,
} from "../protocol/index.ts";
import { method } from "../protocol/methods.ts";
import { position, range } from "../protocol/outputs.ts";
import {
  array,
  literal,
  number,
  object,
  oneOf,
  optional,
  type Schema,
  string,
  union,
} from "../protocol/schema.ts";
import type { By, Why } from "./admit.ts";
import type { CallOptions, Calls, Connection, Handshake } from "./connection.ts";
import { type Disposer, serve } from "./peer.ts";

const uri = "playground:///p1/main";
const textDocument = { uri };
const at = { line: 0, character: 4 };

describe("what a connection does with no admission (D175)", () => {
  it("makes a package ready: it takes no document, no text and no act of the reader", () => {
    type Preload = Connection["preload"];
    expectTypeOf<Preload>().parameters.toEqualTypeOf<
      ["files" | "engine", readonly Role[], () => boolean]
    >();
    expectTypeOf<Preload>().returns.resolves.toEqualTypeOf<{
      readonly ready: boolean;
      readonly again?: Promise<void>;
    }>();
    expectTypeOf<Connection["onDownload"]>().toEqualTypeOf<(handler: () => void) => () => void>();
  });

  it("says how much of the engine's files came and which roles wait, and nothing of the files (D178, D189)", () => {
    expectTypeOf<Connection["arriving"]>().toEqualTypeOf<
      Readonly<{ loaded: number; total: number; waiting?: readonly Role[] }> | undefined
    >();
  });

  it("says whether the language did not come out of its document, and a call may ask for it again (D208)", () => {
    expectTypeOf<Connection["stuck"]>().toEqualTypeOf<boolean>();
    expectTypeOf<CallOptions["anew"]>().toEqualTypeOf<boolean | undefined>();
  });
});

describe("what the kernel sends for its connection", () => {
  it("a run, with what the worker sends meanwhile", () => {
    const run = async (conn: Calls, why: Why, signal: AbortSignal) => {
      const shown: Item[] = [];
      let step = "";
      const during = [
        serve(METHOD.items, ({ items }) => void shown.push(...items)),
        serve(METHOD.progress, (progress) => {
          step = progress.step;
        }),
      ];
      const params: ProduceParams = { output: "run", textDocument, trigger: "run" };
      const result = await conn.call(METHOD.produce, params, {
        why,
        signal,
        timeoutMs: 5000,
        during,
      });
      expectTypeOf(result).toEqualTypeOf<ProduceResult>();
      const pressed = { output: "run", textDocument, item: "goal", action: "intro" };
      const acted = await conn.call(METHOD.action, pressed, { why, signal, during });
      expectTypeOf(acted).toEqualTypeOf<ProduceResult>();
      return step;
    };
    expectTypeOf(run).returns.resolves.toBeString();
  });

  it("what needs no admission", () => {
    const rest = async (conn: Calls) => {
      expectTypeOf(await conn.call(METHOD.reset, undefined)).toBeNull();
      conn.tell(METHOD.release, { refs: ["r1"] });
      const answer = await conn.call(METHOD.hover, { textDocument, position: at });
      expectTypeOf(answer).toEqualTypeOf<Deferred>();
      const checked = answer.validate(union([literal(null), object({ range: optional(range) })]));
      if (checked.ok) return checked.value?.range;
      return undefined;
    };
    expectTypeOf(rest).toBeFunction();
  });

  it("refuses what is not the page's to send, a run without its reason, and a wrong parameter", () => {
    const refused = (conn: Calls, why: Why) => {
      const run: ProduceParams = { output: "run", textDocument, trigger: "run" };
      const change = { textDocument: { uri, version: 2 }, contentChanges: [{ text: "x" }] };
      // @ts-expect-error a notification, and the kernel's own: text goes through `sync()`
      void conn.call(METHOD.didChange, change);
      // @ts-expect-error the kernel's own
      conn.tell(METHOD.didChange, change);
      // @ts-expect-error the kernel's own
      void conn.call(METHOD.initialize, {}, { why });
      // @ts-expect-error a call is cancelled by its signal
      conn.tell(METHOD.cancelRequest, { id: 1 });
      // @ts-expect-error a request, and one that runs the document
      conn.tell(METHOD.produce, run);
      // @ts-expect-error a run says who asks
      void conn.call(METHOD.produce, run);
      // @ts-expect-error a run says who asks
      void conn.call(METHOD.produce, run, { timeoutMs: 5000 });
      // @ts-expect-error a worker sends it
      void conn.call(METHOD.applyEdit, { edit: {} });
      // @ts-expect-error the page sends it
      conn.on(METHOD.hover, () => null);
      // @ts-expect-error `trigger` is missing
      void conn.call(METHOD.produce, { output: "run", textDocument }, { why });
      // @ts-expect-error valid at any time: it is set with `on()`
      serve(METHOD.diagnostics, () => {});
      // @ts-expect-error the answer does not fit the row
      conn.on(METHOD.applyEdit, () => ({ applied: "yes" }));
    };
    expectTypeOf(refused).toBeFunction();
  });
});

describe("what the model and the language-server session send", () => {
  it("the two `initialize`: the model's for a run alone, and the session's", () => {
    const starts = async (conn: Calls & Handshake, why: Why, timeoutMs: number) => {
      const playground = { version: 1, kinds: ["text/plain"], features: ["input"] };
      const params = {
        processId: null,
        rootUri: null,
        locale: "de",
        capabilities: { experimental: { playground } },
      };
      // `core/model/session.ts`: what a run needs, with no language server.
      await conn.initialize(params, why, { roles: ["outputs"] });
      // `core/features/lsp.ts`: the server's worker started with the session's own parameters.
      const { capabilities = {} } = await conn.initialize(params, why, { timeoutMs });
      expectTypeOf(capabilities).toEqualTypeOf<Record<string, unknown>>();
      // @ts-expect-error it admits a check, so it says who asks
      void conn.initialize(params);
      return capabilities["hoverProvider"] !== undefined;
    };
    expectTypeOf(starts).returns.resolves.toBeBoolean();
  });

  it("the members a connection has had, as rows", () => {
    const members = async (conn: Calls, why: Why, controller: AbortController) => {
      // lsp(): the server's own messages.
      const off: Disposer[] = [
        conn.on(METHOD.diagnostics, ({ uri: of, version, diagnostics }) => {
          expectTypeOf(of).toBeString();
          expectTypeOf(version).toEqualTypeOf<number | null | undefined>();
          expectTypeOf(diagnostics).toEqualTypeOf<unknown[] | null>();
        }),
        conn.on(METHOD.createProgress, () => null),
        conn.on(METHOD.registerCapability, () => null),
        conn.on(METHOD.unregisterCapability, () => null),
        conn.on(METHOD.showMessageRequest, () => null),
        conn.on(METHOD.workspaceFolders, () => null),
        conn.on(METHOD.configuration, ({ items }) => items.map(() => null)),
        conn.on(METHOD.applyEdit, ({ edit }) =>
          edit.documentChanges
            ? { applied: false, failureReason: "unsupported edit" }
            : { applied: true },
        ),
      ];
      // request(): one function asks every question, each answer checked by its reader's schema.
      const ask = async <P, T>(
        row: PageRequest<P, Deferred, "none">,
        params: P,
        answer: Schema<T>,
      ): Promise<T | undefined> => {
        const checked = (await conn.call(row, params, { timeoutMs: 30_000 })).validate(answer);
        return checked.ok ? checked.value : undefined;
      };
      const edits = array(object({ range, newText: string() }));
      await ask(METHOD.foldingRange, { textDocument }, array(object({ startLine: number() })));
      await ask(
        METHOD.formatting,
        { textDocument, options: { tabSize: 2, insertSpaces: true } },
        edits,
      );
      const raw: { title: string; [key: string]: unknown } = { title: "Import it", data: 7 };
      await ask(METHOD.codeActionResolve, raw, object({ title: string() }));
      // notify(): `$/cancelRequest` is the call's signal.
      const asked = conn.call(
        METHOD.completion,
        { textDocument, position: at, context: { triggerKind: 1 } },
        { signal: controller.signal },
      );
      controller.abort();
      await asked.catch(() => undefined);
      // produce(), action(): the handlers that were the parameters `onItems` and `limits.onStep`.
      const shown: Item[] = [];
      const steps: string[] = [];
      const options = {
        why,
        signal: controller.signal,
        ...(steps.length > 0 ? { timeoutMs: 5000 } : {}),
        during: [
          serve(METHOD.items, ({ items }) => void shown.push(...items)),
          serve(METHOD.progress, ({ step }) => void steps.push(step)),
        ],
      };
      const result = shown.length
        ? await conn.call(
            METHOD.action,
            { output: "run", textDocument, item: "goal", action: "intro", args: { n: 1 } },
            options,
          )
        : await conn.call(
            METHOD.produce,
            {
              output: "run",
              textDocument,
              trigger: "run",
              range: { start: at, end: at },
              context: [{ name: "tests", text: "check", role: "tests" }],
              firstLine: 2,
              stdin: "in\n",
            },
            options,
          );
      expectTypeOf(result.items).toEqualTypeOf<Item[] | undefined>();
      // reset(), release()
      await conn.call(METHOD.reset, undefined);
      conn.tell(METHOD.release, { refs: [] });
      for (const stop of off) stop();
    };
    expectTypeOf(members).toBeFunction();
  });
});

describe("what a feature's host lends", () => {
  type HostCall = <P, R>(
    row: PageRequest<P, R, "none" | "check">,
    params: P,
    options?: Omit<CallOptions, "why" | "during"> & { by?: By },
  ) => Promise<R>;

  it("a call that makes its own reason, and cannot run the document", () => {
    const lend =
      (conn: Calls, why: (by: By) => Why): HostCall =>
      (row, params, { by = "host", ...options } = {}) =>
        conn.call(row, params, { ...options, why: why(by) });
    expectTypeOf(lend).returns.toEqualTypeOf<HostCall>();
    const feature = async (call: HostCall, by: Event, why: Why) => {
      await call(METHOD.hover, { textDocument, position: at }, { timeoutMs: 1000 });
      await call(METHOD.reset, undefined, { by });
      const run: ProduceParams = { output: "run", textDocument, trigger: "run" };
      // @ts-expect-error a run goes through the model
      await call(METHOD.produce, run);
      // @ts-expect-error the host makes the reason
      await call(METHOD.reset, undefined, { why });
    };
    expectTypeOf(feature).toBeFunction();
  });
});

describe("methods a later version adds, each a row", () => {
  const document = (params: { textDocument: { uri: string } }) => params.textDocument.uri;
  const step = method({
    name: "playground/step",
    from: "host",
    kind: "request",
    role: "outputs",
    admits: "check",
    document,
    feature: { side: "worker", name: "steps" },
    limits: { timeoutMs: 30_000 },
    params: object({
      textDocument: object({ uri: string() }),
      from: optional(position),
      to: union([oneOf(["next", "previous"]), position]),
    }),
    result: object({ position }),
  });
  const inspect = method({
    name: "playground/inspect",
    from: "host",
    kind: "request",
    role: "outputs",
    admits: "none",
    idle: "fail",
    document,
    feature: { side: "worker", name: "inspect" },
    limits: { timeoutMs: 5000 },
    params: object({
      output: string(),
      textDocument: object({ uri: string() }),
      item: string(),
      tag: string(),
    }),
    result: object({ contents: string(), definition: optional(range) }),
  });
  const viewRange = method({
    name: "playground/viewRange",
    from: "host",
    kind: "notification",
    role: "outputs",
    admits: "none",
    idle: "skip",
    document,
    feature: { side: "worker", name: "viewRange" },
    params: object({ textDocument: object({ uri: string() }), range }),
  });
  const checking = method({
    name: "playground/checking",
    from: "worker",
    kind: "notification",
    role: "outputs",
    document,
    feature: { side: "host", name: "checking" },
    limits: { perSecond: 30 },
    params: object({
      textDocument: object({ uri: string(), version: optional(number()) }),
      ranges: array(range),
    }),
  });
  const input = method({
    name: "playground/input",
    from: "worker",
    kind: "request",
    role: "outputs",
    during: ["playground/produce"],
    feature: { side: "host", name: "input" },
    limits: { pending: 1, holdMs: 600_000, answerBytes: 65_536 },
    params: object({ request: union([number(), string()]), prompt: optional(string()) }),
    result: union([object({ text: string() }), object({ eof: literal(true) })]),
  });

  it("stepping, inspecting, the lines in view, and what is still being checked", () => {
    const steps = async (conn: Calls, why: Why, signal: AbortSignal) => {
      const moved = await conn.call(step, { textDocument, to: "next" }, { why, signal });
      // @ts-expect-error a check says who asks
      void conn.call(step, { textDocument, to: "next" }, { signal });
      const found = await conn.call(
        inspect,
        { output: "run", textDocument, item: "goal", tag: "h" },
        { signal },
      );
      conn.tell(viewRange, { textDocument, range: { start: at, end: moved.position } });
      const off = conn.on(checking, ({ textDocument: { version }, ranges }) => {
        expectTypeOf(version).toEqualTypeOf<number | undefined>();
        expectTypeOf(ranges.length).toBeNumber();
      });
      off();
      return found.contents;
    };
    expectTypeOf(steps).returns.resolves.toBeString();
  });

  it("a worker that asks the reader for a line while a produce runs", () => {
    const asks = async (
      conn: Calls,
      why: Why,
      ask: (prompt: string | undefined, signal: AbortSignal) => Promise<string | null>,
    ) => {
      // Set before the first start, so that `input` is named; it answers where no run brings a reader.
      conn.on(input, () => ({ eof: true }));
      return await conn.call(
        METHOD.produce,
        { output: "run", textDocument, trigger: "run" },
        {
          why,
          during: [
            serve(input, async ({ prompt }, { signal }) => {
              const line = await ask(prompt, signal);
              return line === null ? { eof: true } : { text: line };
            }),
          ],
        },
      );
    };
    expectTypeOf(asks).returns.resolves.toEqualTypeOf<ProduceResult>();
  });

  it("a row says no fact `Method` does not know, and a page's request says what it admits", () => {
    const facts = { name: "x", from: "host", kind: "request", role: "lsp" } as const;
    const schemas = { params: object({}), result: object({ found: array(string()) }) };
    const query = { ...facts, admits: "none", idle: "fail" } as const;
    const wrong = () => {
      // @ts-expect-error no `admits`
      method({ ...facts, ...schemas });
      method({ ...query, ...schemas, entries: { found: string() } });
      // @ts-expect-error `limts`
      method({ ...query, ...schemas, limts: { timeoutMs: 1 } });
      // @ts-expect-error a request has an answer
      method({ ...query, params: object({}) });
      // @ts-expect-error it admits nothing, and does not say what it does while no worker runs
      method({ ...facts, ...schemas, admits: "none" });
      // @ts-expect-error a call that does nothing resolves with null, which is no answer of this row
      method({ ...facts, ...schemas, admits: "none", idle: "skip" });
      // @ts-expect-error its parameters name a document, and it does not say so
      method({ ...query, ...schemas, params: object({ uri: string() }) });
      // @ts-expect-error the parameters have no `textDocument`
      method({ ...query, ...schemas, params: object({ uri: string() }), document });
      // @ts-expect-error the answer has no list `items`
      method({ ...query, ...schemas, entries: { items: string() } });
      // @ts-expect-error a notification has no reason to give, so none that admits
      method({ ...facts, kind: "notification", admits: "run", params: object({}) });
    };
    expectTypeOf(wrong).toBeFunction();
  });
});
