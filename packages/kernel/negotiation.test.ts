import { describe, expect, it } from "vitest";
import type { Channel } from "./channel.ts";
import { HOST_FEATURES_NAMED, withLocale } from "./negotiation.ts";

function spy(): { channel: Channel; sent: string[] } {
  const sent: string[] = [];
  return {
    sent,
    channel: { send: (m) => sent.push(m), subscribe: () => {}, unsubscribe: () => {} },
  };
}

const init = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { a: 1 } });

describe("withLocale (D84)", () => {
  it("adds the locale to initialize's params, and touches nothing else", () => {
    const { channel, sent } = spy();
    const wrapped = withLocale(channel, "pt-BR");
    wrapped.send(init);
    const other = JSON.stringify({ jsonrpc: "2.0", id: 2, method: "shutdown" });
    wrapped.send(other);
    wrapped.send("not json");
    wrapped.send(JSON.stringify({ jsonrpc: "2.0", method: "initialize", params: {} }));
    expect(JSON.parse(sent[0] as string)).toMatchObject({ params: { a: 1, locale: "pt-BR" } });
    expect(sent.slice(1, 3)).toEqual([other, "not json"]);
    // A notification named initialize is not the request.
    expect(sent[3]).not.toContain("locale");
  });

  it("is the channel itself with no locale, or one that is not a language tag", () => {
    const { channel } = spy();
    expect(withLocale(channel, undefined)).toBe(channel);
    expect(withLocale(channel, "de; drop")).toBe(channel);
  });

  it("names no host features yet", () => {
    expect(HOST_FEATURES_NAMED).toEqual([]);
  });
});
