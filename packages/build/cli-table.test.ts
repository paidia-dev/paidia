// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import { COMMANDS as REMOTE } from "../remote/commands.ts";
import { COMMANDS } from "./cli.ts";
import { command, dispatch, helpOf, type Program, referenceOf, UsageError } from "./cli-table.ts";

const ran: string[][] = [];
const TABLE = [
  command({
    name: "build",
    summary: "Builds it.",
    args: ["<dir>"],
    details: "",
    options: {
      out: { type: "string", value: "<dir>", description: "Where." },
      fast: { type: "boolean", description: "Quickly." },
      kind: { type: "string", choices: ["a", "b"], unset: "c", description: "Which." },
      step: { type: "string", multiple: true, choices: ["x", "y"], description: "What." },
    },
    async run({ positionals, values }) {
      if (positionals.length !== 1) throw new UsageError("build needs a directory");
      ran.push(["build", ...positionals, String(values.out), String(values.fast)]);
      return 0;
    },
  }),
  command({
    name: "group one",
    summary: "One.",
    args: [],
    details: "",
    options: {},
    async run() {
      throw new Error("it broke");
    },
  }),
  command({
    name: "group two",
    summary: "Two.",
    args: ["-- <command…>"],
    details: "More | words.",
    options: { root: { type: "string", value: "<dir>", description: "A <root>." } },
    async run() {
      return 0;
    },
  }),
];

const run = async (program: Program, argv: string[]) => {
  const out: string[] = [];
  const err: string[] = [];
  const io = { out: (t: string) => out.push(t), err: (t: string) => err.push(t) };
  const code = await dispatch(TABLE, argv, io, program);
  return { code, out: out.join("\n"), err: err.join("\n") };
};
const call = (...argv: string[]) => run({ name: "paidia" }, argv);

describe("dispatch", () => {
  it("runs the row the words name, with its options", async () => {
    expect(await call("build", "d", "--out", "o", "--fast")).toMatchObject({ code: 0 });
    expect(ran.at(-1)).toEqual(["build", "d", "o", "true"]);
  });

  it("prints a command's usage, exit 2, for an option or a command line it cannot take", async () => {
    const unknown = await call("build", "d", "--slow");
    expect(unknown.code).toBe(2);
    expect(unknown.err).toMatch(
      /^Unknown option '--slow'.*\nusage: paidia build <dir> \[options\]$/,
    );
    expect(await call("build")).toEqual({
      code: 2,
      out: "",
      err: "build needs a directory\nusage: paidia build <dir> [options]",
    });
    // A word beyond the usage's positionals.
    expect(await call("build", "d", "e")).toEqual({
      code: 2,
      out: "",
      err: "build takes at most 1 argument, not e\nusage: paidia build <dir> [options]",
    });
    expect((await call("group", "one", "x")).err).toMatch(/^group one takes no argument, not x\n/);
    // An error of the command itself: its message, exit 1.
    expect(await call("group", "one")).toEqual({ code: 1, out: "", err: "it broke" });
  });

  it("names the words an option takes for another word, in the message and the help", async () => {
    for (const [args, said] of [
      [["--kind", "d"], "--kind takes a or b, not d"],
      [["--kind", "c"], "--kind takes a or b, not c, which is what holds without it: leave it out"],
      [["--step", "x", "--step", "z"], "--step takes x or y, not z"],
      [["--step", "x,y"], "--step takes x or y, not x,y: repeat --step for each"],
    ] as const) {
      const { code, err } = await call("build", "d", ...args);
      expect([code, err.split("\n")[0]]).toEqual([2, said]);
    }
    expect((await call("build", "--help")).out).toMatch(
      / --kind a\|b +Which\.\n +--step x\|y… +What/,
    );
  });

  it("names the commands for an unknown one, and a group's for an unknown word", async () => {
    const unknown = await call("frobnicate");
    expect(unknown.code).toBe(2);
    expect(unknown.err).toMatch(/^unknown command frobnicate\nusage: paidia <command>/);
    expect(await call("group", "three")).toEqual({
      code: 2,
      out: "",
      err: "group takes one or two\nusage: paidia group one\nusage: paidia group two [options] -- <command…>",
    });
  });

  it("prints help from the rows: the overview, and each command's", async () => {
    const overview = await call("--help");
    expect(overview.code).toBe(0);
    expect(overview.out).toMatch(
      /^usage: paidia <command> \[options\]\n\ncommands:\n {2}build +Builds it\.\n/,
    );
    expect((await call()).code).toBe(2);
    const help = await call("group", "two", "--help");
    expect(help).toMatchObject({ code: 0, err: "" });
    expect(help.out).toBe(
      [
        "usage: paidia group two [options] -- <command…>",
        "Two.",
        "More | words.",
        "options:\n  --root <dir>  A <root>.\n  -h, --help    Print this help.",
      ].join("\n\n"),
    );
    expect((await call("help", "group", "two")).out).toBe(help.out);
  });

  it("breaks a command's description, each item of a list under its own words", () => {
    const words = "word ".repeat(30).trim();
    const row = command({
      ...(TABLE[0] as (typeof TABLE)[0]),
      details: `${words}\n\n- ${words}\n- b`,
    });
    const nineteen = "word ".repeat(19).trim();
    expect(helpOf(row).split("\n\n").slice(2, 4)).toEqual([
      `${nineteen} word\n${"word ".repeat(10).trim()}`,
      `- ${nineteen}\n  ${"word ".repeat(11).trim()}\n- b`,
    ]);
  });

  it("prints no line over 100 characters for a command of ours, but a word that is longer", () => {
    for (const row of [...COMMANDS, ...REMOTE]) {
      const long = helpOf(row)
        .split("\n")
        .filter((line) => line.length > 100 && line.trim().includes(" "));
      expect(long, row.name).toEqual([]);
      // A break inside a paragraph is the printer's to make.
      expect(row.details, row.name).not.toMatch(/[^\n]\n(?!\n|- )/);
    }
  });

  it("prints the program's version, and a group's commands for the group's help", async () => {
    const versioned = { name: "paidia", version: async () => "1.2.3" };
    expect(await run(versioned, ["--version"])).toEqual({ code: 0, out: "1.2.3", err: "" });
    expect((await run(versioned, ["--help"])).out).toContain(
      "\n  --version   Print the version.\n",
    );
    expect((await call("--version")).code).toBe(2);
    expect((await call("--help")).out).not.toContain("--version");
    const group = await call("group", "--help");
    expect(group).toMatchObject({ code: 0, err: "" });
    expect(group.out).toMatch(
      /^usage: paidia group <command> \[options\]\n\ncommands:\n {2}one +One\.\n {2}two +Two\.\n/,
    );
    expect(group.out).not.toContain("--version");
    expect((await call("help", "group")).out).toBe(group.out);
  });

  it("prints a Markdown reference: a table of the commands, a section each", () => {
    const text = referenceOf(TABLE, "# Intro", { name: "paidia", version: async () => "1" });
    expect(text).toContain(
      "# Intro\n\n`paidia --version` prints the version. `paidia --help` lists the commands, `paidia group --help` a group's, and `paidia <command> --help` says what one does and takes.\n\nAn unknown option",
    );
    expect(text).toContain("| [`paidia group two`](#paidia-group-two) | Two. |");
    expect(text).toContain(
      "## paidia group two\n\n```sh\npaidia group two [options] -- <command…>\n```",
    );
    expect(text).toContain("\n\nMore | words.\n\n");
    expect(text).toContain("| `--root <dir>` | A &lt;root>. |");
    expect(text.endsWith("\n")).toBe(true);
  });
});

describe("a program with a row of its own", () => {
  const own = [
    command({
      name: "",
      summary: "Runs it.",
      args: ["<dir>…"],
      details: "",
      options: { deep: { type: "boolean", description: "Deeply." } },
      async run({ positionals }, io) {
        io.out(positionals.join("+"));
        return 0;
      },
    }),
    ...TABLE,
  ];
  const call = async (...argv: string[]) => {
    const out: string[] = [];
    const io = { out: (t: string) => out.push(t), err: (t: string) => out.push(t) };
    return { code: await dispatch(own, argv, io, { name: "box" }), text: out.join("\n") };
  };

  it("runs it for whatever begins with no command's name, and for nothing", async () => {
    expect(await call("a", "b", "--deep")).toEqual({ code: 0, text: "a+b" });
    expect(await call()).toEqual({ code: 0, text: "" });
    expect(await call("group", "one")).toEqual({ code: 1, text: "it broke" });
  });

  it("prints its options first in the help, then the commands, and has it in the reference", async () => {
    const { text } = await call("--help");
    expect(text).toMatch(/^usage: box <dir>…/);
    expect(text.indexOf("--deep")).toBeLessThan(text.indexOf("  build "));
    expect(referenceOf(own, "# Box", { name: "box" })).toContain("| [`box`](#box) | Runs it. |");
  });
});
