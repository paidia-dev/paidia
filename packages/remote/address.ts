// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Addresses: who a client is for the rate windows, and what is loopback.
 * `X-Forwarded-For` is believed only from a peer in `trustedProxies` (CIDR
 * ranges); the client is the rightmost entry not in them (docs/plan.md D71).
 */
import { BlockList, isIP } from "node:net";

/** `::ffff:127.0.0.1` as `127.0.0.1`; an address as the socket gave it otherwise. */
export function plainAddress(address: string): string {
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(address);
  return mapped ? (mapped[1] as string) : address;
}

export function isLoopbackAddress(address: string): boolean {
  const a = plainAddress(address);
  return isIP(a) === 4 ? a.startsWith("127.") : a === "::1";
}

const EVERY = new BlockList();
EVERY.addAddress("0.0.0.0", "ipv4");
EVERY.addAddress("::", "ipv6");

/** A listen host that is every address of the machine: `0.0.0.0`, `::`, however it is written. */
export function isEveryAddress(host: string): boolean {
  const family = isIP(host);
  return family !== 0 && EVERY.check(host, family === 4 ? "ipv4" : "ipv6");
}

/** A `Host` header (or a listen host) that names this machine's loopback. */
export function isLoopbackHost(host: string | undefined): boolean {
  if (host === undefined) return false;
  const name = host.startsWith("[") ? host.slice(1, host.indexOf("]")) : host.replace(/:\d+$/, "");
  return name === "localhost" || (isIP(name) !== 0 && isLoopbackAddress(name));
}

/** What is wrong with a list of proxies' ranges, one line each: from the text alone. */
export function proxyFaults(ranges: readonly string[]): string[] {
  return ranges.flatMap((range) => {
    const [, address = "", bits] = /^([^/]*)(?:\/(\d{1,3}))?$/.exec(range) ?? [];
    const family = isIP(address);
    return family !== 0 && (bits === undefined || Number(bits) <= (family === 4 ? 32 : 128))
      ? []
      : [
          `trustedProxies: ${JSON.stringify(range)} is not an address or a range of them (\`127.0.0.1\`, \`10.0.0.0/8\`, \`fd00::/8\`)`,
        ];
  });
}

/** The proxies' ranges as a list to ask: `10.0.0.0/8`, `fd00::/8` or a single address. */
export function trustedList(ranges: readonly string[]): BlockList {
  const [fault] = proxyFaults(ranges);
  if (fault !== undefined) throw new Error(fault);
  const list = new BlockList();
  for (const range of ranges) {
    const [address, bits] = range.split("/") as [string, string | undefined];
    const type = isIP(address) === 4 ? "ipv4" : "ipv6";
    if (bits === undefined) list.addAddress(address, type);
    else list.addSubnet(address, Number(bits), type);
  }
  return list;
}

/** Whether an address is in the list. */
export function isTrusted(list: BlockList, address: string): boolean {
  const a = plainAddress(address);
  const family = isIP(a);
  return family !== 0 && list.check(a, family === 4 ? "ipv4" : "ipv6");
}

/** The client's address: the peer, or behind trusted proxies the rightmost forwarded address they did not set. */
export function clientAddress(
  peer: string,
  forwardedFor: string | undefined,
  trusted: BlockList | undefined,
): string {
  const address = plainAddress(peer);
  if (!trusted || forwardedFor === undefined || !isTrusted(trusted, address)) return address;
  const chain = forwardedFor.split(",").map((s) => plainAddress(s.trim()));
  for (let i = chain.length - 1; i >= 0; i--) {
    const entry = chain[i] as string;
    if (isIP(entry) === 0) return address; // a broken chain: the proxy's own peer
    if (!isTrusted(trusted, entry)) return entry;
  }
  return address;
}

/** The key the rate windows use: an IPv4 address, or an IPv6 address's /64. */
export function clientKey(address: string): string {
  if (isIP(address) !== 6) return address;
  const [head = "", tail] = address.toLowerCase().split("::") as [string, string?];
  const groups = head === "" ? [] : head.split(":");
  const rest = tail === undefined || tail === "" ? [] : tail.split(":");
  const full =
    tail === undefined
      ? groups
      : [...groups, ...Array(8 - groups.length - rest.length).fill("0"), ...rest];
  return `${full
    .slice(0, 4)
    .map((g) => g.padStart(4, "0"))
    .join(":")}::/64`;
}
