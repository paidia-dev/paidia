// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  clientAddress,
  clientKey,
  isLoopbackAddress,
  isLoopbackHost,
  trustedList,
} from "./address.ts";

describe("loopback", () => {
  it("knows the addresses and the names", () => {
    for (const a of ["127.0.0.1", "127.9.9.9", "::1", "::ffff:127.0.0.1"])
      expect(isLoopbackAddress(a)).toBe(true);
    for (const a of ["10.0.0.1", "::", "2001:db8::1", "128.0.0.1"])
      expect(isLoopbackAddress(a)).toBe(false);
    for (const h of ["localhost", "localhost:8080", "127.0.0.1:3000", "[::1]:3000", "[::1]"])
      expect(isLoopbackHost(h)).toBe(true);
    for (const h of [
      undefined,
      "evil.example",
      "evil.example:80",
      "127.0.0.1.evil.example",
      "10.0.0.1",
    ])
      expect(isLoopbackHost(h)).toBe(false);
  });
});

describe("the client's address behind proxies (CIDR, not a count)", () => {
  const trusted = trustedList(["10.0.0.0/8", "fd00::/8"]);

  it("is the peer when the peer is not a trusted proxy, whatever the header says", () => {
    expect(clientAddress("203.0.113.5", "1.2.3.4", trusted)).toBe("203.0.113.5");
    expect(clientAddress("203.0.113.5", "1.2.3.4", undefined)).toBe("203.0.113.5");
  });

  it("is the rightmost forwarded address that is not a proxy's", () => {
    expect(clientAddress("10.0.0.2", "6.6.6.6, 203.0.113.5, 10.0.0.9", trusted)).toBe(
      "203.0.113.5",
    );
    // A client cannot put its own address before the proxy's entry.
    expect(clientAddress("10.0.0.2", "1.1.1.1, 203.0.113.5", trusted)).toBe("203.0.113.5");
    expect(clientAddress("10.0.0.2", undefined, trusted)).toBe("10.0.0.2");
    expect(clientAddress("::ffff:10.0.0.2", "203.0.113.7", trusted)).toBe("203.0.113.7");
  });

  it("falls back to the proxy for a broken chain, or one of proxies only", () => {
    expect(clientAddress("10.0.0.2", "not-an-address", trusted)).toBe("10.0.0.2");
    expect(clientAddress("10.0.0.2", "10.0.0.3, 10.0.0.4", trusted)).toBe("10.0.0.2");
  });

  it.each(["proxy.example", "10.0.0.0/", "10.0.0.0/8/9", "10.0.0.0/x", "10.0.0.0/99"])(
    "refuses %s, which is no range",
    (range) => {
      expect(() => trustedList([range])).toThrow(
        `trustedProxies: ${JSON.stringify(range)} is not an address`,
      );
    },
  );
});

describe("the rate key", () => {
  it("is the address for IPv4 and the /64 for IPv6", () => {
    expect(clientKey("203.0.113.5")).toBe("203.0.113.5");
    expect(clientKey("2001:db8:1:2:aaaa:bbbb:cccc:dddd")).toBe("2001:0db8:0001:0002::/64");
    expect(clientKey("2001:db8:1:2::5")).toBe("2001:0db8:0001:0002::/64");
    expect(clientKey("2001:db8::5")).toBe("2001:0db8:0000:0000::/64");
    expect(clientKey("::1")).toBe("0000:0000:0000:0000::/64");
  });
});
