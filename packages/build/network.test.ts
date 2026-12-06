import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  cdnAdditions,
  type HeadersData,
  rulesFor,
  toHeadersFile,
  validateHeadersData,
} from "../headers/index.ts";
import { networkOf } from "../sandbox/network/policy.ts";
import { validateIndex } from "../protocol/index.ts";
import { run } from "./cli.ts";
import { echoPackage, fakeFrames } from "./fixtures.ts";
import { assembleSite, sandboxScript } from "./site.ts";
import { verifySite } from "./verify.ts";

const NETWORK = ["https://api.example.org", "wss://live.example.org"];

/** A directory with an element (a `define.js`), built for a sandbox. */
async function directory(options: Partial<Parameters<typeof assembleSite>[0]> = {}) {
  const out = await mkdtemp(join(tmpdir(), "network-"));
  const element = await mkdtemp(join(tmpdir(), "element-"));
  await writeFile(join(element, "define.js"), "export function configure() {}\n");
  await assembleSite({
    out,
    frames: await fakeFrames(),
    element,
    packages: [await echoPackage()],
    base: "/paidia/",
    ...options,
  });
  return out;
}

const read = async (dir: string, path: string) => readFile(join(dir, path), "utf8");

describe("a directory built with a network list (D105)", () => {
  it("is byte for byte the default's when no list is given", async () => {
    const frames = await fakeFrames();
    const element = await mkdtemp(join(tmpdir(), "element-"));
    await writeFile(join(element, "define.js"), "x\n");
    const build = async (options: object) => {
      const out = await mkdtemp(join(tmpdir(), "default-"));
      await assembleSite({ out, frames, element, packages: [await echoPackage()], ...options });
      return out;
    };
    const plain = await build({});
    const empty = await build({ network: [] });
    for (const file of ["index.json", "headers.json"])
      expect(await read(empty, file)).toBe(await read(plain, file));
    expect(JSON.parse(await read(plain, "index.json"))).not.toHaveProperty("sandbox");
    await expect(read(plain, "element/sandbox.js")).rejects.toThrow();
  });

  it("records the list, makes a frame per worker policy, and keeps the default frames", async () => {
    const out = await directory({ network: [...NETWORK].reverse() });
    const index = validateIndex(JSON.parse(await read(out, "index.json")));
    expect(index.sandbox?.network).toEqual(NETWORK);
    const listed = index.sandbox?.frames;
    expect(Object.keys(listed ?? {}).sort()).toEqual(["eval", "plain", "wasm"]);
    for (const kind of ["wasm", "eval", "plain"] as const) {
      expect(listed?.[kind]).toMatch(new RegExp(`^frame/network/${kind}/[0-9a-f]{12}\\.html$`));
      const html = await read(out, listed?.[kind] as string);
      const meta = /content="([^"]*)"/.exec(html)?.[1] ?? "";
      expect(networkOf(meta)).toEqual(NETWORK);
      // The default document is still there, with no network source.
      const defaults = await read(out, index.frames[kind]);
      expect(networkOf(/content="([^"]*)"/.exec(defaults)?.[1] ?? "")).toEqual([]);
    }
    // The renderer frame has no network version.
    expect(index.sandbox?.frames).not.toHaveProperty("render");
  });

  it("serves each network frame under its own header rule, and the default rules stay", async () => {
    const out = await directory({ network: NETWORK });
    const data = validateHeadersData(JSON.parse(await read(out, "headers.json")));
    const patterns = data.rules.map((r) => r.pattern);
    expect(patterns).toEqual(
      expect.arrayContaining([
        "frame/wasm/*",
        "frame/network/wasm/*",
        "frame/network/eval/*",
        "frame/network/plain/*",
        "frame/render/*",
      ]),
    );
    const own = data.rules.find((r) => r.pattern === "frame/network/wasm/*");
    expect(own?.set["Content-Security-Policy"]).toContain(`connect-src ${NETWORK.join(" ")}`);
    const standard = data.rules.find((r) => r.pattern === "frame/wasm/*");
    expect(standard?.set["Content-Security-Policy"]).not.toContain("connect-src");
  });

  it("writes the page's script: define.js, then configure with the same values", async () => {
    const out = await directory({ network: NETWORK, renderers: "package" });
    const script = await read(out, "element/sandbox.js");
    expect(script).toBe(sandboxScript({ network: NETWORK, renderers: "package" }));
    expect(script).toContain('import { configure } from "./define.js"');
    expect(JSON.parse(/sandbox: (.*) \}\);/.exec(script)?.[1] ?? "null")).toEqual({
      network: NETWORK,
      renderers: "package",
    });
    const index = validateIndex(JSON.parse(await read(out, "index.json")));
    expect(index.sandbox?.renderers).toBe("package");
  });

  it("records package renderers alone, with no frames", async () => {
    const out = await directory({ renderers: "package" });
    const index = validateIndex(JSON.parse(await read(out, "index.json")));
    expect(index.sandbox).toEqual({ renderers: "package" });
  });

  it.each([["*"], ["https://a.example/x"], ["http://a.example"], ["'self'"]])(
    "refuses the origin %s",
    async (origin) => {
      await expect(directory({ network: [origin as string] })).rejects.toThrow(TypeError);
    },
  );

  it("passes verify, and verify catches a frame or a header that differs from the list", async () => {
    const root = await mkdtemp(join(tmpdir(), "network-site-"));
    const dir = join(root, "paidia");
    await cp(await directory({ network: NETWORK }), dir, { recursive: true });
    const data = JSON.parse(await read(dir, "headers.json")) as HeadersData;
    await writeFile(join(root, "_headers"), toHeadersFile(rulesFor(data, { base: "/paidia/" })));
    const good = await verifySite(root, { base: "/paidia/" });
    expect(good.filter((f) => !f.ok)).toEqual([]);
    expect(good.map((f) => f.check)).toContain("sandbox record");

    // A frame whose document lists another origin.
    const index = validateIndex(JSON.parse(await read(dir, "index.json")));
    const path = join(dir, index.sandbox?.frames?.wasm as string);
    const html = await readFile(path, "utf8");
    await writeFile(path, html.replace(NETWORK[0] as string, "https://evil.example"));
    const bad = (await verifySite(root, { base: "/paidia/" })).filter((f) => !f.ok);
    expect(bad.some((f) => f.check.startsWith("frame network/wasm"))).toBe(true);
    await writeFile(path, html);

    // A header with a wildcard.
    await writeFile(
      join(root, "_headers"),
      toHeadersFile(rulesFor(data, { base: "/paidia/" })).replace(
        `connect-src ${NETWORK.join(" ")}`,
        "connect-src *",
      ),
    );
    const wild = (await verifySite(root, { base: "/paidia/" })).filter((f) => !f.ok);
    expect(wild.length).toBeGreaterThan(0);
  });

  it("verify refuses a record with a list and no frames, or with a wildcard", async () => {
    const root = await mkdtemp(join(tmpdir(), "network-site-"));
    const dir = join(root, "paidia");
    await cp(await directory({ network: NETWORK }), dir, { recursive: true });
    const index = JSON.parse(await read(dir, "index.json")) as {
      sandbox: { network: string[]; frames?: unknown };
    };
    index.sandbox.network = ["*"];
    await writeFile(join(dir, "index.json"), JSON.stringify(index));
    const findings = await verifySite(root, { base: "/paidia/", host: "none" });
    expect(findings.some((f) => !f.ok && f.check === "sandbox network")).toBe(true);
  });
});

describe("the command line", () => {
  const io = () => {
    const lines: string[] = [];
    return { lines, io: { out: (t: string) => lines.push(t), err: (t: string) => lines.push(t) } };
  };

  it("headers --cdn --network adds the list to connect-src for an inline frame", async () => {
    const { lines, io: sink } = io();
    expect(
      await run(
        [
          "headers",
          "--cdn",
          "https://cdn.example/x/",
          "--network",
          "https://b.example",
          "--network",
          "https://a.example",
        ],
        sink,
      ),
    ).toBe(0);
    expect(lines.join("\n")).toContain(
      "connect-src https://cdn.example/x/ https://a.example https://b.example;",
    );
  });

  it("adds nothing for frames the site serves, and refuses a bad origin", async () => {
    expect(
      cdnAdditions({
        cdn: ["https://cdn.example/"],
        servedFrames: true,
        network: ["https://a.example"],
      })["connect-src"],
    ).toEqual(["https://cdn.example/"]);
    const { lines, io: sink } = io();
    expect(await run(["headers", "--cdn", "https://cdn.example/", "--network", "*"], sink)).toBe(2);
    expect(lines.join("\n")).toMatch(/not an exact origin/);
  });

  it("frames --network writes the documents the site build would", async () => {
    const frames = await fakeFrames();
    const target = join(await mkdtemp(join(tmpdir(), "frames-out-")), "f");
    const from = await mkdtemp(join(tmpdir(), "cdn-"));
    // The npm package's layout: frames/<policy>/<hash>.html.
    for (const kind of ["wasm", "eval", "plain", "render"])
      await mkdir(join(from, "frames", kind), { recursive: true });
    const index = JSON.parse(await read(frames, "frames.json")) as Record<string, { path: string }>;
    for (const kind of ["wasm", "eval", "plain", "render"]) {
      const path = (index[kind] as { path: string }).path;
      await writeFile(
        join(from, "frames", kind, path.split("/").pop() as string),
        await read(frames, path),
      );
    }
    const { io: sink } = io();
    expect(
      await run(["frames", target, "--from", from, "--network", NETWORK[0] as string], sink),
    ).toBe(0);
    const built = await directory({ network: [NETWORK[0] as string] });
    const listed = validateIndex(JSON.parse(await read(built, "index.json"))).sandbox?.frames ?? {
      wasm: "",
      eval: "",
      plain: "",
    };
    for (const kind of ["wasm", "eval", "plain"] as const) {
      const name = (listed[kind] as string).replace(/^frame\//, "");
      expect(await read(target, name)).toBe(await read(built, listed[kind] as string));
    }
  });
});
