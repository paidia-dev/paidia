import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { METHOD, type Method, notification, request, success } from "../protocol/index.ts";
import { Line } from "./line.ts";

describe("what a worker was given and has not finished (D208)", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const tell = (row: Method, uri: string, version: number) =>
    notification(row.name, { textDocument: { uri, version } });
  const ask = (row: Method, id: number, uri: string) =>
    request(id, row.name, { textDocument: { uri } });
  const checked = (uri: string, version?: number) =>
    notification(METHOD.diagnostics.name, { uri, version, diagnostics: [] });

  it("is its first text, question or run: a text goes when the worker is past it", () => {
    const line = new Line();
    const at = () => {
      const { uri, version } = line.before(3) ?? {};
      return uri && `${uri} ${version}`;
    };
    line.sent(tell(METHOD.didOpen, "a", 1));
    line.sent(tell(METHOD.didChange, "a", 2));
    line.sent(tell(METHOD.didOpen, "b", 1));
    line.sent(ask(METHOD.hover, 1, "b"));
    line.sent(tell(METHOD.didChange, "a", 3));
    line.sent(ask(METHOD.produce, 2, "a"));
    expect(line.before(3)).toBeUndefined();
    line.sent(tell(METHOD.didChange, "b", 2));
    line.sent(ask(METHOD.produce, 3, "a"));
    expect(at()).toBe("a 1");
    // Without a version they are those of the first text at least.
    line.heard(checked("a"));
    expect(at()).toBe("a 2");
    // Those of an older text say nothing of a newer one.
    line.heard(checked("b", 0));
    line.heard(checked("c", 9));
    expect(at()).toBe("a 2");
    line.heard(checked("b", 1));
    expect(at()).toBe("b 1");
    // It left "a 2" unchecked, and nothing says that it came to "a 3".
    line.heard(success(1, null));
    expect(at()).toBe("a 2");
    line.heard(checked("a", 2));
    expect(at()).toBe("a 3");
    // A run that says something has begun, and its worker is at it.
    line.heard(notification(METHOD.items.name, { request: 2, items: [] }));
    expect(at()).toBeUndefined();
    line.heard(success(2, {}));
    expect(at()).toBe("b 2");
  });

  it("may be a text that the worker left unchecked, where nothing else can be", () => {
    const line = new Line();
    line.sent(tell(METHOD.didOpen, "a", 1));
    line.sent(ask(METHOD.hover, 1, "a"));
    line.heard(success(1, null));
    expect([line.crashedAt?.uri, line.through]).toEqual(["a", false]);
    line.sent(ask(METHOD.hover, 2, "b"));
    expect(line.crashedAt?.uri).toBe("b");
    line.heard(success(2, null));
    line.sent(ask(METHOD.produce, 3, "b"));
    expect(line.before(3)?.uri).toBe("a");
    line.heard(notification(METHOD.items.name, { request: 3, items: [] }));
    expect(line.before(3)).toBeUndefined();
    line.heard(success(3, {}));
    expect(line.at?.uri).toBe("a");
    line.sent(tell(METHOD.didClose, "a", 1));
    expect(line.at).toBeUndefined();
  });

  it("may be a text it left also once a newer one waits, until the worker is past that", () => {
    const line = new Line();
    const at = () => line.at && `${line.at.uri} ${line.at.version}`;
    line.sent(tell(METHOD.didOpen, "a", 1));
    line.sent(ask(METHOD.hover, 1, "a"));
    line.heard(success(1, null));
    line.sent(tell(METHOD.didChange, "a", 2));
    line.sent(ask(METHOD.hover, 2, "a"));
    expect([at(), line.crashedAt?.version]).toEqual(["a 1", 1]);
    line.heard(success(2, null));
    expect([at(), line.crashedAt?.version]).toEqual(["a 2", 2]);
    line.heard(checked("a", 2));
    expect(at()).toBeUndefined();
  });

  it("is through with a text it left and the next one at diagnostics without a version", () => {
    const line = new Line();
    line.sent(tell(METHOD.didOpen, "a", 1));
    line.sent(ask(METHOD.hover, 1, "a"));
    line.heard(success(1, null));
    line.sent(tell(METHOD.didChange, "a", 2));
    line.sent(tell(METHOD.didChange, "a", 3));
    line.heard(checked("a"));
    expect(line.at?.version).toBe(3);
    line.heard(checked("a"));
    expect(line.at).toBeUndefined();
  });

  it("is older than any text of the document that is opened after it was closed", () => {
    const line = new Line();
    line.sent(tell(METHOD.didOpen, "a", 5));
    line.sent(tell(METHOD.didClose, "a", 5));
    line.sent(tell(METHOD.didOpen, "a", 0));
    line.sent(ask(METHOD.produce, 1, "a"));
    const at = line.before(1);
    expect(at && line.overtaken(at, 0)).toBe(true);
    line.heard(checked("a", 0));
    expect(line.before(1)).toBeUndefined();
  });

  it("is overtaken by a newer text only while that waits too: a run of it cannot have begun", () => {
    const line = new Line();
    const overtaken = (since: number) => {
      const at = line.before(9);
      return at && line.overtaken(at, since);
    };
    line.sent(tell(METHOD.didOpen, "a", 1));
    line.sent(ask(METHOD.hover, 1, "a"));
    line.sent(tell(METHOD.didChange, "a", 2));
    line.sent(ask(METHOD.produce, 9, "a"));
    // At the first text; since 1 it says the same as now.
    expect([overtaken(2), overtaken(1)]).toEqual([true, false]);
    line.heard(checked("a", 1));
    // At the question about it.
    expect(overtaken(2)).toBe(true);
    // The worker took the newer text up beside the question, so it may be at the run.
    line.heard(checked("a", 2));
    expect([line.before(9)?.version, overtaken(2)]).toEqual([1, false]);
  });

  it("counts how long the worker says nothing, from what it was given or said last", () => {
    const line = new Line();
    vi.advanceTimersByTime(500);
    line.sent(tell(METHOD.didOpen, "a", 1));
    vi.advanceTimersByTime(100);
    line.sent(tell(METHOD.didChange, "a", 2));
    line.heard(notification("window/logMessage", { type: 3, message: "busy" }));
    expect(line.silent).toBe(100);
    line.heard(checked("a", 1));
    vi.advanceTimersByTime(10);
    expect(line.silent).toBe(10);
    line.woke();
    expect(line.silent).toBe(0);
  });
});
