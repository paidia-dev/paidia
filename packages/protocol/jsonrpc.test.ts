// SPDX-License-Identifier: MIT OR Apache-2.0
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  failure,
  isNotification,
  isRequest,
  isResponse,
  notification,
  parseMessage,
  request,
  success,
} from "./jsonrpc.ts";

describe("parseMessage", () => {
  it("reads requests, notifications and responses", () => {
    expect(isRequest(parseMessage(JSON.stringify(request(1, "initialize", {}))))).toBe(true);
    expect(isNotification(parseMessage(JSON.stringify(notification("initialized"))))).toBe(true);
    expect(isResponse(parseMessage(JSON.stringify(success(1, { a: 1 }))))).toBe(true);
    expect(isResponse(parseMessage(JSON.stringify(failure(null, -32700, "x"))))).toBe(true);
  });

  it("refuses what is not JSON-RPC 2.0", () => {
    for (const text of [
      "not json",
      "[]",
      JSON.stringify([request(1, "a")]),
      JSON.stringify({ jsonrpc: "1.0", method: "a" }),
      JSON.stringify({ jsonrpc: "2.0", id: 1 }),
      JSON.stringify({ jsonrpc: "2.0", id: 1, result: 1, error: { code: 1, message: "" } }),
      JSON.stringify({ jsonrpc: "2.0", id: {}, method: "a" }),
      // Beyond 2^53 the number is rounded: an answer would name another request.
      '{"jsonrpc":"2.0","id":9007199254740993,"method":"a"}',
      '{"jsonrpc":"2.0","id":-9007199254740993,"result":1}',
      JSON.stringify({ jsonrpc: "2.0", method: "" }),
    ]) {
      expect(parseMessage(text)).toBeInstanceOf(Error);
    }
    expect(parseMessage({ jsonrpc: "2.0", method: "a" })).toBeInstanceOf(Error);
  });

  it("a response with a null result is a response", () => {
    expect(isResponse(success(3, undefined))).toBe(true);
  });

  it("never throws, whatever arrives", async () => {
    await fc.assert(
      fc.property(
        fc.oneof(
          fc.string(),
          fc.jsonValue().map((v) => JSON.stringify(v)),
        ),
        (text) => {
          parseMessage(text);
        },
      ),
    );
  });
});
