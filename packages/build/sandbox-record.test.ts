import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import paidiaAstro from "../astro/index.ts";
import { fencesFor } from "../markdown/fences.ts";
import paidiaVite from "../markdown/vite.ts";
import { echoDirectory } from "./fixtures.ts";
import { checkSandboxRecord, recordedSandbox } from "./sandbox-record.ts";

const NETWORK = ["https://api.example.org"];

describe("the sandbox a directory records and a site expects (D105)", () => {
  it("reads the record, sorted; none is the default", async () => {
    expect(recordedSandbox(await echoDirectory())).toEqual({ network: [] });
    const built = await echoDirectory({
      network: ["https://b.example", "https://a.example"],
      renderers: ["b-lang", "a-lang"],
    });
    expect(recordedSandbox(built)).toEqual({
      network: ["https://a.example", "https://b.example"],
      renderers: ["a-lang", "b-lang"],
    });
  });

  it("passes the same values and refuses a difference, naming both", async () => {
    const plain = await echoDirectory();
    const lowered = await echoDirectory({ network: NETWORK });
    checkSandboxRecord(plain, undefined);
    checkSandboxRecord(plain, { network: [] });
    checkSandboxRecord(lowered, { network: NETWORK });
    expect(() => checkSandboxRecord(plain, { network: NETWORK })).toThrow(
      /built for network \[\].*says network \[https:\/\/api.example.org\]/,
    );
    expect(() => checkSandboxRecord(lowered, undefined)).toThrow(/built for network \[https/);
    expect(() => checkSandboxRecord(lowered, { network: ["https://other.example"] })).toThrow(
      /same values/,
    );
    expect(() => checkSandboxRecord(plain, { renderers: "package" })).toThrow(
      /renderers built-in.*renderers package/,
    );
    expect(() => checkSandboxRecord(plain, { network: ["*"] })).toThrow(TypeError);
    expect(() => checkSandboxRecord(plain, { autorum: "off" } as never)).toThrow(
      'sandbox: unknown key "autorum"',
    );
  });

  it("refuses a record that no build wrote, close as it is", async () => {
    const dir = await echoDirectory();
    const recording = async (sandbox: object) =>
      writeFile(join(dir, "index.json"), JSON.stringify({ sandbox }));
    await recording({ network: [...NETWORK, ...NETWORK] });
    expect(() => checkSandboxRecord(dir, { network: NETWORK })).toThrow(/same values/);
    await recording({ autorun: ["off"] });
    expect(() => checkSandboxRecord(dir, { autorun: "off" })).toThrow(/same values/);
  });

  it("is checked by the Astro integration's setup and the Vite plugin", async () => {
    const lowered = await echoDirectory({ network: NETWORK });
    const setup = (options: Parameters<typeof paidiaAstro>[0]) =>
      paidiaAstro(options).hooks["astro:config:setup"]({
        config: {},
        updateConfig: () => {},
      });
    await expect(setup({ dir: lowered, sandbox: { network: NETWORK } })).resolves.toBeUndefined();
    await expect(setup({ dir: lowered })).rejects.toThrow(/same values/);
    const resolved = { command: "build" as const, base: "/", root: tmpdir() };
    paidiaVite({ dir: lowered, sandbox: { network: NETWORK } }).configResolved(resolved);
    expect(() => paidiaVite({ dir: lowered }).configResolved(resolved)).toThrow(/same values/);
  });
});

describe("the element's script a fence emits (D105)", () => {
  /** A directory with the echo package's index and the given element files. */
  async function dir(element: string[]) {
    const out = await echoDirectory();
    await mkdir(join(out, "element"), { recursive: true });
    for (const name of element) await writeFile(join(out, "element", name), "");
    return out;
  }

  it("is define.js, or sandbox.js when the directory was built for a sandbox", async () => {
    const plain = await dir(["define.js"]);
    const lowered = await dir(["define.js", "sandbox.js"]);
    const html = (d: string) =>
      fencesFor({ dir: d, base: "/paidia/" })
        .document()
        .convert({ lang: "echo", meta: "playground", value: "x" }) ?? "";
    expect(html(plain)).toContain('src="/paidia/element/define.js"');
    expect(html(lowered)).toContain('src="/paidia/element/sandbox.js"');
    expect(html(lowered)).not.toContain("define.js");
  });
});
