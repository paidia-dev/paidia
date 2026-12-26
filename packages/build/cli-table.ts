// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A command line as a table (docs/plan.md D142): each command is a row `{ name, summary, args,
 * options, run }`, and one `parseArgs` call reads a command's options from its row. `paidia
 * --help`, `paidia <group> --help` (the rows that share a first word: `worker`),
 * `paidia <command> --help` and `docs/cli.md` are printed from the rows, so a command or an option
 * is added by a row, never by a branch on its name. The program (`Program`) gives `--version`. A
 * row whose name is empty is what the program does when its first word names no command
 * (`paidia-remote <engines-dir>`).
 *
 * Imports only Node's own modules: the native workers' program (`native-cli.ts`) reads its rows
 * with it inside a remote's jail, whose closure holds no build tool.
 */
import { type ParseArgsOptionDescriptor, parseArgs } from "node:util";

export interface Io {
  out: (text: string) => void;
  err: (text: string) => void;
}

/** An option as `parseArgs` takes it, with what `--help` says of it. */
export interface Option extends ParseArgsOptionDescriptor {
  /** What it does, in a sentence or two. */
  readonly description: string;
  /** The value's name in the usage, for an option that takes one: `<dir>`. */
  readonly value?: string;
  /** The words it takes, where they are all of them: the usage and the message for any other word name them. */
  readonly choices?: readonly [string, ...string[]];
  /** The word for what holds without the option, where that is none of `choices`: the message says to leave it out. */
  readonly unset?: string;
}

export type Options = Readonly<Record<string, Option>>;

type Config<O extends Options> = {
  options: O;
  allowPositionals: true;
  strict: true;
  tokens: true;
};

/** What the options with `choices` hold: one of the words, or several where it may be repeated. */
type Chosen<O extends Options> = {
  [K in keyof O as O[K] extends { choices: readonly string[] } ? K : never]?: O[K] extends {
    choices: readonly (infer Word)[];
  }
    ? O[K] extends { multiple: true }
      ? Word[]
      : Word
    : never;
};
type Parsed<O extends Options> = ReturnType<typeof parseArgs<Config<O>>>;

/** What `parseArgs` read: `values` by option, `positionals`, and `tokens` (where `--` was). */
export type Args<O extends Options> = Omit<Parsed<O>, "values"> & {
  values: Parsed<O>["values"] & Chosen<O>;
};

export interface Command<O extends Options = Options> {
  /** The words that name it: `check`, `worker exec`; empty for the program's own. */
  readonly name: string;
  /** What it does, one line: its line in `paidia --help`. */
  readonly summary: string;
  /** Its positional arguments as the usage writes them, one string per form of the command. */
  readonly args: readonly string[];
  /**
   * What else to know, in Markdown: paragraphs with a blank line between, and lists. A paragraph and an item of a list
   * are one line each: `--help` breaks them (`paragraphs`).
   */
  readonly details: string;
  readonly options: O;
  /** Runs it; the exit status. A `UsageError` it throws prints its usage and exits 2. */
  run(args: Args<O>, io: Io): Promise<number>;
}

/** The program a table makes. */
export interface Program {
  /** Its name in the usage: `paidia`. */
  readonly name: string;
  /** What `<program> --version` prints; a program without it takes no `--version`. */
  readonly version?: () => Promise<string>;
}

/** A row, its options' types kept for its `run`. */
export const command = <const O extends Options>(row: Command<O>): Command<O> => row;

/** A command line the command cannot take: the message, then the command's usage; exit status 2. */
export class UsageError extends Error {}

/** `-h` and `--help`, which every command takes: they print its help and run nothing. */
const HELP = { type: "boolean", short: "h", description: "Print this help." } as const;
const VERSION = { type: "boolean", description: "Print the version." } as const;
const isHelp = (word: string | undefined) => word === "--help" || word === "-h";

/** Throws a `UsageError` for a text that is none of the words that the option `named` takes. */
export function checkChoice(named: string, option: Option, texts: readonly unknown[]): void {
  const { choices, unset } = option;
  const wrong = choices && texts.find((text) => !choices.some((word) => word === text));
  if (wrong === undefined || choices === undefined) return;
  const takes = `${named} takes ${listOf(choices, "or")}, not ${String(wrong)}`;
  throw new UsageError(
    wrong === unset
      ? `${takes}, which is what holds without it: leave it out`
      : option.multiple && String(wrong).includes(",")
        ? `${takes}: repeat ${named} for each`
        : takes,
  );
}

/**
 * Reads a command's options from its row. Throws a `UsageError` for an option it does not take, and for
 * a word that is none of the option's `choices`.
 */
export function parseCommand<O extends Options>(
  row: Command<O>,
  args: readonly string[],
): Args<O & { help: typeof HELP }> {
  try {
    const parsed = parseArgs({
      args: [...args],
      options: { ...row.options, help: HELP },
      allowPositionals: true,
      strict: true,
      tokens: true,
    });
    for (const token of parsed.tokens)
      if (token.kind === "option" && row.options[token.name])
        checkChoice(`--${token.name}`, row.options[token.name] as Option, [token.value]);
    return parsed as unknown as Args<O & { help: typeof HELP }>;
  } catch (error) {
    // `parseArgs` throws a TypeError with an `ERR_PARSE_ARGS_*` code for what it refuses.
    if ((error as { code?: unknown }).code?.toString().startsWith("ERR_PARSE_ARGS_"))
      throw new UsageError((error as Error).message);
    throw error;
  }
}

/** An option as the usage writes it: `-h, --help`, `--base <base>`, `--step <name>=<argv>…`. */
const spelling = (name: string, option: Option): string =>
  `${option.short ? `-${option.short}, ` : ""}--${name}${option.type === "string" ? ` ${option.choices?.join("|") ?? option.value ?? "<value>"}` : ""}${option.multiple ? "…" : ""}`;

/** The words that start a command: `paidia check`, or the program's own name. */
const nameOf = (row: Command, program: string): string => `${program} ${row.name}`.trimEnd();

/** The usage lines of a command, one per form. */
export function usageOf(row: Command, program = "paidia"): string {
  const forms = row.args.length === 0 ? [""] : row.args;
  const tail = Object.keys(row.options).length > 0 ? " [options]" : "";
  return forms
    .map((form, i) => {
      // Options go before a `--`, after which every word is a positional.
      const words = form === "" ? "" : ` ${form}`;
      const at = words.indexOf(" -- ");
      const args = at < 0 ? `${words}${tail}` : `${words.slice(0, at)}${tail}${words.slice(at)}`;
      return `${i === 0 ? "usage:" : "      "} ${nameOf(row, program)}${args.trimEnd()}`;
    })
    .join("\n");
}

/**
 * The most positional words a command takes, from its usage forms: a word that is no option and
 * no option's value. A form with an ellipsis or a `--` takes any number.
 */
export function mostArgs(row: Command): number {
  let most = 0;
  for (const form of row.args) {
    const words = form.split(" ").filter((w) => w !== "");
    if (words.includes("--") || words.some((w) => w.endsWith("…") || w.endsWith("…]")))
      return Number.POSITIVE_INFINITY;
    let count = 0;
    for (let i = 0; i < words.length; i++) {
      const word = (words[i] as string).replace(/^\[/, "");
      // An option that takes a value is followed by it.
      if (word.startsWith("--")) {
        if (row.options[word.slice(2).replace(/\]$/, "")]?.type === "string") i++;
      } else count++;
    }
    most = Math.max(most, count);
  }
  return most;
}

/** The longest line of a help, in characters. */
const WIDTH = 100;

/** Lines of `text` no longer than `width`, each after `indent` but the first. */
function wrap(text: string, width: number, indent: string): string {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter((w) => w !== "")) {
    if (line !== "" && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else line = line === "" ? word : `${line} ${word}`;
  }
  lines.push(line);
  return lines.join(`\n${indent}`);
}

/** Each line of `text` broken at `width`, what an item of a list says under its first word. */
const paragraphs = (text: string, width = WIDTH): string =>
  text
    .split("\n")
    .map((line) => {
      const [mark] = /^ *(?:(?:[-*]|\d+\.) )?/.exec(line) as RegExpExecArray;
      return `${mark}${wrap(line.slice(mark.length), width - mark.length, " ".repeat(mark.length))}`;
    })
    .join("\n");

/** Two columns: each name padded to the widest, its text wrapped beside it. */
function columns(rows: readonly (readonly [string, string])[], width = WIDTH): string {
  const left = Math.min(Math.max(...rows.map(([name]) => name.length)) + 2, 34);
  const indent = " ".repeat(left + 2);
  return rows
    .map(([name, text]) =>
      name.length + 2 > left
        ? `  ${name}\n${indent}${wrap(text, width - indent.length, indent)}`
        : `  ${name.padEnd(left)}${wrap(text, width - indent.length, indent)}`,
    )
    .join("\n");
}

/** `paidia <command> --help`. */
export function helpOf(row: Command, program = "paidia"): string {
  const options = Object.entries({ ...row.options, help: HELP }).map(
    ([name, option]) => [spelling(name, option), option.description] as const,
  );
  const said = [row.summary, row.details].map((text) => paragraphs(text));
  return [usageOf(row, program), ...said, `options:\n${columns(options)}`]
    .filter((part) => part !== "")
    .join("\n\n");
}

/** Words as a sentence lists them: `a, b and c`. */
const listOf = (words: readonly string[], last: "and" | "or") =>
  words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} ${last} ${words.at(-1)}`;

/** The program's own row: what it does with no command. */
const mainOf = (table: readonly Command[]): Command | undefined =>
  table.find((row) => row.name === "");

/** The first words of the names of more than one word: `worker`. */
const groupsOf = (table: readonly Command[]): string[] => {
  const firsts = table.filter((row) => row.name.includes(" ")).map((row) => row.name.split(" ")[0]);
  return [...new Set(firsts)].filter((word) => word !== undefined);
};

/**
 * `paidia --help`: every command with its summary, and the program's own options. With `group`
 * (`paidia worker --help`), the group's commands by their second word.
 */
export function overviewOf(
  table: readonly Command[],
  program: Program = { name: "paidia" },
  group?: string,
): string {
  const named = group === undefined ? program.name : `${program.name} ${group}`;
  const main = group === undefined ? mainOf(table) : undefined;
  const rows = table.flatMap((row) =>
    row === main
      ? []
      : group === undefined
        ? [[row.name, row.summary] as const]
        : row.name.startsWith(`${group} `)
          ? [[row.name.slice(group.length + 1), row.summary] as const]
          : [],
  );
  const options = Object.entries({
    ...(group === undefined && program.version ? { version: VERSION } : {}),
    help: HELP,
  }).map(([name, option]) => [spelling(name, option), option.description] as const);
  if (main !== undefined)
    return [
      helpOf(
        { ...main, options: { ...main.options, ...(program.version ? { version: VERSION } : {}) } },
        program.name,
      ),
      `commands:\n${columns(rows)}`,
      `${named} <command> --help describes a command and its options.`,
    ].join("\n\n");
  return [
    `usage: ${named} <command> [options]`,
    `commands:\n${columns(rows)}`,
    `options:\n${columns(options)}`,
    `${named} <command> --help describes a command and its options.`,
  ].join("\n\n");
}

/** The heading anchor GitHub gives `## paidia <name>`. */
const anchorOf = (row: Command, program: string) =>
  nameOf(row, program).toLowerCase().replaceAll(" ", "-");

/** Text as Markdown: a `<` outside a code span is no tag. */
const markdown = (text: string) =>
  text
    .split(/(`[^`]*`)/)
    .map((part, i) => (i % 2 === 1 ? part : part.replaceAll("<", "&lt;")))
    .join("");

/** A table cell: no line break, no bar. */
const cell = (text: string) => markdown(text).replaceAll("\n", " ").replaceAll("|", "\\|");

/** What `dispatch`'s exit statuses mean, as the reference says it. */
const EXITS =
  "An unknown option, or a command line the command cannot take, prints the command's usage and exits\n2; a check that fails exits 1.";

/**
 * The reference in Markdown, after `intro`: how the help is asked for, the exit statuses, a table
 * of the commands, then each command's section.
 */
export function referenceOf(
  table: readonly Command[],
  intro: string,
  { name: program, version }: Program = { name: "paidia" },
): string {
  const groups = groupsOf(table).map((group) => `\`${program} ${group} --help\``);
  const asking = [
    ...(version ? [`\`${program} --version\` prints the version.`] : []),
    `\`${program} --help\` lists the commands,`,
    ...(groups.length > 0 ? [`${listOf(groups, "and")} a group's,`] : []),
    `and \`${program} <command> --help\` says what one does and takes.`,
  ].join(" ");
  const sections = table.map((row) => {
    const options = Object.entries(row.options).map(
      ([name, option]) =>
        `| \`${spelling(name, option).replaceAll("|", "\\|")}\` | ${cell(option.description)} |`,
    );
    return [
      `## ${nameOf(row, program)}`,
      `\`\`\`sh\n${usageOf(row, program)
        .split("\n")
        .map((line) => line.replace(/^(usage:| {6}) /, ""))
        .join("\n")}\n\`\`\``,
      markdown(row.summary),
      markdown(row.details),
      options.length > 0 ? ["| Option | Does |", "|---|---|", ...options].join("\n") : "",
    ]
      .filter((part) => part !== "")
      .join("\n\n");
  });
  return `${[
    intro,
    asking,
    EXITS,
    [
      "| Command | Does |",
      "|---|---|",
      ...table.map(
        (row) =>
          `| [\`${nameOf(row, program)}\`](#${anchorOf(row, program)}) | ${cell(row.summary)} |`,
      ),
    ].join("\n"),
    ...sections,
  ].join("\n\n")}\n`;
}

/**
 * Runs the command `argv` names: the row whose words begin it, the longest such name. With no
 * command, `help` or `--help`, prints the overview; `help <command>` and `<command> --help` print
 * the command's help, `help <group>` and `<group> --help` the group's commands; `--version` prints
 * the program's version. A program with a row of its own runs it for whatever begins with no
 * command's name. The exit status: the command's, 2 for a command line it cannot take, 1
 * for an error the command throws (its message printed).
 */
export async function dispatch(
  table: readonly Command[],
  argv: readonly string[],
  io: Io,
  self: Program = { name: "paidia" },
): Promise<number> {
  const program = self.name;
  const main = mainOf(table);
  const groups = groupsOf(table);
  const inGroup = (word: string | undefined) => word !== undefined && groups.includes(word);
  const named = (words: readonly string[]) =>
    table
      .filter((row) => {
        const name = row.name.split(" ");
        return row !== main && name.every((word, i) => words[i] === word);
      })
      .sort((a, b) => b.name.length - a.name.length)[0];
  const [first, ...more] = argv;
  if (first === "--version" && self.version) {
    if (more.length > 0) {
      io.err(`--version takes no argument, not ${more.join(" ")}`);
      return 2;
    }
    try {
      io.out(await self.version());
      return 0;
    } catch (error) {
      io.err(error instanceof Error ? error.message : String(error));
      return 1;
    }
  }
  if ((first === undefined && !main) || first === "help" || isHelp(first)) {
    const row = named(more);
    const [group] = more;
    io.out(
      row
        ? helpOf(row, program)
        : more.length === 1 && inGroup(group)
          ? overviewOf(table, self, group)
          : overviewOf(table, self),
    );
    return first === undefined ? 2 : 0;
  }
  const row = named(argv) ?? (inGroup(first) ? undefined : main);
  if (row === undefined && argv.length === 2 && inGroup(first) && isHelp(argv[1])) {
    io.out(overviewOf(table, self, first));
    return 0;
  }
  if (row === undefined) {
    // A group's word (`worker`) with a word after it that names none of its rows.
    const word = String(first);
    const group = table.filter((r) => r.name.startsWith(`${word} `));
    if (group.length > 0) {
      const words = group.map((r) => r.name.slice(word.length + 1));
      io.err(
        `${first} takes ${listOf(words, "or")}\n${group.map((r) => usageOf(r, program)).join("\n")}`,
      );
    } else io.err(`unknown command ${first}\n${overviewOf(table, self)}`);
    return 2;
  }
  try {
    const args = parseCommand(row, argv.slice(row === main ? 0 : row.name.split(" ").length));
    if (args.values.help) {
      io.out(helpOf(row, program));
      return 0;
    }
    const most = mostArgs(row);
    if (args.positionals.length > most)
      throw new UsageError(
        `${row === main ? program : row.name} takes ${most === 0 ? "no argument" : `at most ${most} argument${most === 1 ? "" : "s"}`}, not ${args.positionals.slice(most).join(" ")}`,
      );
    return await row.run(args, io);
  } catch (error) {
    if (error instanceof UsageError) {
      io.err(`${error.message}\n${usageOf(row, program)}`);
      return 2;
    }
    io.err(error instanceof Error ? error.message : String(error));
    return 1;
  }
}
