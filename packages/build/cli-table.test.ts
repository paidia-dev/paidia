// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import { command, dispatch, referenceOf, UsageError } from "./cli-table.ts";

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

const call = async (...argv: string[]) => {
  const out: string[] = [];
  const err: string[] = [];
  const code = await dispatch(TABLE, argv, { out: (t) => out.push(t), err: (t) => err.push(t) });
  return { code, out: out.join("\n"), err: err.join("\n") };
};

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

  it("prints a Markdown reference: a table of the commands, a section each", () => {
    const text = referenceOf(TABLE, "# Intro");
    expect(text).toContain("| [`paidia group two`](#paidia-group-two) | Two. |");
    expect(text).toContain(
      "## paidia group two\n\n```sh\npaidia group two [options] -- <command…>\n```",
    );
    expect(text).toContain("\n\nMore | words.\n\n");
    expect(text).toContain("| `--root <dir>` | A &lt;root>. |");
    expect(text.endsWith("\n")).toBe(true);
  });
});
