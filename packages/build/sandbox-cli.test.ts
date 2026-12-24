import { execFile } from "node:child_process";
import { mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it, vi } from "vitest";
import { run } from "./cli.ts";
import { echoPackage, fakeFrames } from "./fixtures.ts";

/** `paidia site` on the echo package with the flags: its exit code, what it said, and the record. */
async function site(...flags: string[]) {
  const out = await mkdtemp(join(tmpdir(), "sandbox-cli-"));
  const err: string[] = [];
  const notes = vi.spyOn(console, "warn").mockImplementation((note: string) => err.push(note));
  const element = await mkdtemp(join(tmpdir(), "element-"));
  const from = ["--frames", await fakeFrames(), "--element", element];
  const code = await run(["site", out, ...from, ...flags, await echoPackage()], {
    out: () => {},
    err: (text) => err.push(text),
  });
  notes.mockRestore();
  const index = await readFile(join(out, "index.json"), "utf8").catch(() => "{}");
  return { code, err: err.join("\n"), sandbox: JSON.parse(index).sandbox };
}

describe("the switches' flags of paidia site (D105, D134)", () => {
  it("are recorded in index.json, sorted, and a default is not", async () => {
    const lowered = await site(
      ...["--network", "https://b.example", "--network", "https://a.example"],
      ...["--renderers", "b-lang", "--renderers", "a-lang", "--autorun", "off", "--markup", "text"],
    );
    expect(lowered.code).toBe(0);
    expect(lowered.sandbox).toEqual({
      network: ["https://a.example", "https://b.example"],
      frames: expect.objectContaining({ plain: expect.stringMatching(/^frame\/network\/plain\//) }),
      renderers: ["a-lang", "b-lang"],
      autorun: "off",
      markup: "text",
    });
    expect(lowered.err).toMatch(/^note: echo declares renderers/);
    expect((await site()).sandbox).toBeUndefined();
    expect((await site("--renderers", "package")).err).toBe("");
  });

  it("say what is wrong with a value: a text the flag does not take, or an origin that is none", async () => {
    for (const [flag, text, words] of [
      ["--renderers", "Toy", "--renderers takes package alone, or a package's id"],
      ["--autorun", "marked", "--autorun takes off, not marked, which is what holds without it"],
      ["--markup", "html", "--markup takes text, not html, which is what holds without it"],
    ] as const)
      expect(await site(flag, text)).toMatchObject({
        code: 2,
        err: expect.stringContaining(words),
        sandbox: undefined,
      });
    expect(await site("--network", "*")).toMatchObject({
      code: 1,
      err: expect.stringMatching(/^network: "\*" is not an exact origin/),
    });
  });
});

describe("paidia site --settings, as mkPlaygrounds runs it (D217)", () => {
  const node = promisify(execFile);
  /** The exit code, what it said, and the record, if a directory was made. */
  async function build(...args: string[]) {
    const out = join(await mkdtemp(join(tmpdir(), "site-")), "out");
    const script = join(import.meta.dirname, "cli.ts");
    const element = await mkdtemp(join(tmpdir(), "element-"));
    const { code, stderr } = await node(process.execPath, [
      script,
      "site",
      ...args,
      "--frames",
      await fakeFrames(),
      "--element",
      element,
      out,
      await echoPackage(),
    ]).then(
      ({ stderr }) => ({ code: 0, stderr }),
      (error: { code: number; stderr: string }) => error,
    );
    const made = await stat(out).then(
      () => true,
      () => false,
    );
    const index = await readFile(join(out, "index.json"), "utf8").catch(() => "{}");
    const { sandbox, headers } = JSON.parse(index);
    return { code, stderr, made, sandbox, base: headers?.base };
  }

  const settings = async (json: string) => {
    const file = join(await mkdtemp(join(tmpdir(), "settings-")), "settings.json");
    await writeFile(file, json);
    return file;
  };

  it("takes the values that configure takes, a default spelled out too, and an option beside it wins", async () => {
    const sandbox = { network: [], renderers: "built-in", autorun: "off", markup: "html" };
    const connect = ["wss://run.example.org"];
    const file = await settings(JSON.stringify({ base: "/p/", connect, sandbox }));
    expect(await build("--settings", file)).toMatchObject({
      code: 0,
      sandbox: { autorun: "off" },
      base: "/p/",
    });
    expect(
      await build("--settings", file, "--base", "/q/", "--renderers", "package"),
    ).toMatchObject({ sandbox: { autorun: "off", renderers: "package" }, base: "/q/" });
    // A relative directory is beside the file.
    const beside = await settings('{"messages":"texts"}');
    expect((await build("--settings", beside)).stderr).toContain(join(beside, "..", "texts"));
  });

  it("refuses what is no setting, names it, and writes nothing", async () => {
    const refused = [
      ["{base}", "settings.json: no JSON: "],
      ["[]", ": a JSON object of settings, not []"],
      ['{"embed-page":true}', ": unknown setting embed-page"],
      ['{"connect":"wss://a.example"}', ": connect is a list of strings"],
      ['{"precompress":"yes"}', ": precompress is true or false"],
      ['{"sandbox":["off"]}', ': sandbox: expected an object, got ["off"]'],
      ['{"sandbox":{"autoRun":"off"}}', ': sandbox: unknown key "autoRun"'],
      ['{"sandbox":{"consent":"site"}}', ': sandbox: unknown key "consent"'],
      ['{"sandbox":{"autorun":null}}', ': sandbox: autorun null must be "marked" or "off"'],
    ] as const;
    await Promise.all([
      ...refused.map(async ([json, words]) =>
        expect(await build("--settings", await settings(json))).toMatchObject({
          code: 2,
          stderr: expect.stringContaining(words),
          made: false,
        }),
      ),
      // An option it does not know is not the output directory.
      build("--autoRun", "off").then((unknown) =>
        expect(unknown).toMatchObject({
          code: 2,
          stderr: expect.stringContaining("Unknown option '--autoRun'"),
          made: false,
        }),
      ),
    ]);
  });
});
