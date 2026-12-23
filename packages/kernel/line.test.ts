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
    line.heard(success(1, null));
    expect(at()).toBe("a 3");
    // A run that says something has begun, and its worker is at it.
    line.heard(notification(METHOD.items.name, { request: 2, items: [] }));
    expect(at()).toBeUndefined();
    line.heard(success(2, {}));
    expect(at()).toBe("b 2");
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
