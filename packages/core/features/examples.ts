/**
 * The `examples` feature (docs/plan.md D117): the package's example programs, fetched from its
 * directory the first time they are asked for, checked against the manifest's hashes (D51) and kept. A view with an
 * examples menu loads it when the menu is drawn; a model that never asks never downloads it.
 *
 * An example that has more than its code and its input (`core/examples.ts`) is options of the playground, laid over the
 * page's while it is open (D263): its hidden parts, files, tests, arguments and input are drawn and sent as the page's
 * own would be. The store and a link keep the example's name alone, so what they hold chooses among the package's
 * parts and brings none.
 *
 * **Which parts are there follows from what is open,** which the model records with the code at each way that a text
 * comes (`../opened.ts`): this feature only lays the parts of the example that the record names (`lay`), and opens one.
 */
import { type PackageEntry, packageFile } from "../../kernel/index.ts";
import { inputOf, type Manifest, partsOf, PlaygroundError } from "../../protocol/index.ts";
import { joinArgv } from "../argv.ts";
import { lineFeeds } from "../dedent.ts";
import { isPlain } from "../examples.ts";
import { type CorePort, coreFeature } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";
import type { InputKeys, PlaygroundUpdate } from "../model/types.ts";
import type { Beside } from "../opened.ts";
import { asksFor } from "../options.ts";
import { replaceSaid, tellReader } from "../said.ts";

type Declared = Manifest["examples"][number];

/** One example, whole: put in a playground, it runs as the package's author wrote it. */
export interface Example {
  /** In the playground's language where the package has it (D205). */
  name: string;
  code: string;
  /** What it reads, for every output that takes `stdin` (D236). */
  stdin?: string;
}

/** An example that `open()` opens. */
export interface OfferedExample extends Example {
  /** What `open()` takes: the same at each visit, and whatever the page gives the playground. */
  id: string;
  /**
   * The name that the manifest gives an example with more than its code and what goes into the fields that the page
   * shows: `open()` brings the rest, and a program keeps this name.
   */
  parts?: string;
}

/** What `feature("examples")` gives. */
export interface ExamplesApi {
  /**
   * The package's examples that need no files, arguments, hidden parts or tests beside their code; a
   * failed fetch is tried again next time.
   */
  list(): Promise<Example[]>;
  /**
   * Every example that `open()` opens here, for a menu, in the package's order. Those with `parts` are among them
   * where the page gives the playground none of its own: no hidden part, file, test, hint or solution, and no cell
   * that it builds on.
   */
  offered(): Promise<OfferedExample[]>;
  /**
   * Puts an example in the place of the code, as an edit of the reader's: its input in the fields, and its `parts` in
   * the place of the page's. The editor's Undo takes back all of it. Where the reader's edits are kept (`storage`),
   * it is a program with a key of its own instead, which has what they left there. False where it is not open then: no
   * example has this `id`, another was opened since, or nobody can edit the code.
   */
  open(id: string): Promise<boolean>;
  /** `listener` hears that `offered()` may give another list now: the page changed what decides on it. */
  onOffered(listener: () => void): () => void;
  /** What a program keeps of the open example: its name, where it has `parts`. */
  carried(): string | undefined;
  /**
   * Fetches the parts of the example that a program names, before that program is open. Where they are not to be had,
   * `state.exampleFailed` says so while it is.
   */
  take(name: string): Promise<void>;
}

declare module "../model/feature.ts" {
  interface FeatureApis {
    examples: ExamplesApi;
  }
}

/** The options that an example brings. */
const BRINGS = ["setup", "prelude", "tests", "files", "stdin", "argv", "inputs"] as const;
type Parts = Pick<PlaygroundUpdate, (typeof BRINGS)[number]>;

/** What makes a playground an exercise or a cell of the page's: an example with parts would not run there as written. */
const THE_PAGES = [
  ...(["setup", "prelude", "tests", "files", "afterCode"] as const),
  ...(["dependsOn", "hints", "solution"] as const),
];

/** What an example brings, once it was fetched. */
interface Brought {
  readonly parts: Parts;
  /** They are not to be had: the code is there alone. */
  readonly failed?: true;
}

/** The fields where the reader types text. */
const TYPED = ["stdin", "argv"] as const;
type Fields = Readonly<
  Record<string, { readonly [K in (typeof TYPED)[number]]?: string | undefined }>
>;

/** Those of `keys` that `from` has. */
const some = <T extends object, K extends keyof T>(from: T, keys: readonly K[]): Pick<T, K> =>
  Object.fromEntries(
    keys.flatMap((key) => (from[key] === undefined ? [] : [[key, from[key]]])),
  ) as Pick<T, K>;

/** Whether each file of its parts has a hash: only then does a page take them. */
const isChecked = (example: Declared): boolean => {
  const { hashes = {} } = example;
  return partsOf(example).every((path) => Object.hasOwn(hashes, path));
};

export const examples = coreFeature({
  name: "examples",
  install: (host: FeatureHost, core: CorePort): ExamplesApi => {
    const model = host.model;
    /** The texts that were asked for, by path and hash. */
    let texts = new Map<string, Promise<string>>();
    /** The package that they are of. */
    let from: PackageEntry | undefined;

    /** The package as the page says now: it may have pinned the directory since the last call, and it is then another. */
    async function entry(): Promise<PackageEntry> {
      await model.ready;
      const { language, packages } = model;
      if (!language) throw new PlaygroundError("cancelled", "the playground was disposed");
      const now = await packages.language(language.id);
      if (from !== now) [from, texts] = [now, new Map()];
      return now;
    }

    function read(its: PackageEntry, file: { path: string; hash?: string | undefined }) {
      const kept = texts;
      // One that was read without a hash is not the one that a hash names.
      const key = JSON.stringify([file.path, file.hash]);
      const text =
        kept.get(key) ?? packageFile(its, file).then((bytes) => new TextDecoder().decode(bytes));
      kept.set(key, text);
      text.catch(() => kept.delete(key));
      return text;
    }

    async function program(its: PackageEntry, example: Declared) {
      const input = inputOf(example);
      const [code, stdin] = await Promise.all([read(its, example), input && read(its, input)]);
      return { code, ...(stdin === undefined ? {} : { stdin }) };
    }

    // ---- the parts of the open example, laid over the page's

    /** What each example brings, by its name, as it was fetched last. */
    const brought = new Map<string, Brought>();
    /** The one whose parts the playground has. */
    let applied: Brought | undefined;
    /** What the page has in the place of each option that it gave. */
    let under: Parts = {};
    let laying = false;
    /** The names of the examples whose parts are on their way. */
    let coming: string[] = [];
    const changed = core.says(() => ({
      ...(brought.get(core.opened().example ?? "")?.failed ? { exampleFailed: true } : {}),
      ...(coming[0] === undefined ? {} : { exampleLoading: coming[0] }),
    }));

    /** The options without the open example's. */
    const pages = () => ({ ...host.options(), ...under });
    const hasParts = () => {
      const page = pages();
      return THE_PAGES.some((key) => (page[key] as ArrayLike<unknown> | undefined)?.length);
    };

    /** Gives the playground the parts of the example that is open, else the page's own. */
    function lay(): void {
      const { example } = core.opened();
      const next = example === undefined ? undefined : brought.get(example);
      // A program came without them: from another model, or before this feature.
      if (example !== undefined && !next) void take(example).then(lay);
      if (applied !== next) {
        const page = pages();
        const parts: Parts = { ...next?.parts };
        const fills = TYPED.filter((kind) => parts[kind] !== undefined);
        // The reader sees what the example sends, and can change it.
        if (fills.length > 0 && page.inputs !== true)
          parts.inputs = [...new Set([...(page.inputs || []), ...fills])];
        const its = Object.keys(parts) as (keyof Parts)[];
        const keys = [...new Set([...Object.keys(under), ...its] as (keyof Parts)[])];
        applied = next;
        under = Object.fromEntries(its.map((key) => [key, page[key]]));
        laying = true;
        try {
          model.update(Object.fromEntries(keys.map((key) => [key, parts[key] ?? page[key]])));
        } finally {
          laying = false;
        }
      }
      changed();
    }

    /** Fetches the parts of the example `name`. Where there are none to be had, the console hears why. */
    async function take(name: string): Promise<void> {
      let label: string | undefined;
      try {
        const its = await entry();
        const at = its.manifest.examples.findIndex((one) => one.name === name);
        const example = its.manifest.examples[at];
        if (!example) throw new Error("the package has none of this name");
        if (!isChecked(example)) throw new Error("the package gives no hash for a file of it");
        if (hasParts()) throw new Error("the page gives the playground parts of its own");
        label = host.package()?.manifest.examples[at]?.name ?? name;
        coming.push(label);
        changed();
        const { hashes = {}, argv = [] } = example;
        const file = (path: string) => read(its, { path, hash: hashes[path] });
        const input = inputOf(example);
        const beside = (example.files ?? []).map(async ({ path, source }) => ({
          name: path,
          text: await file(source),
        }));
        const [setup, prelude, tests, stdin, files] = await Promise.all([
          example.setup && file(example.setup),
          example.prelude && file(example.prelude),
          example.tests && file(example.tests),
          input && read(its, input),
          Promise.all(beside),
        ]);
        const parts: { [K in keyof Parts]: Parts[K] | undefined } = {
          ...{ setup, prelude, tests, stdin },
          files: files.length > 0 ? files : undefined,
          argv: argv.length > 0 ? joinArgv(argv) : undefined,
        };
        // The fields are there with the code, for what the reader typed in them, and so is what shows the files.
        if (stdin !== undefined || argv.length > 0) await model.feature("input");
        if (files.length > 0) await model.feature("notes");
        brought.set(name, { parts: some(parts, BRINGS) as Parts });
      } catch (error) {
        console.warn(`paidia: the example ${JSON.stringify(name)} is its code alone: ${error}`);
        brought.set(name, { parts: {}, failed: true });
      } finally {
        coming = coming.filter((one) => one !== label);
        changed();
      }
    }

    // ---- the reader's fields

    /** The fields for text that the page shows, by output. */
    const fields = (): Fields => {
      const { input = {} } = model.snapshot as Partial<InputKeys>;
      return Object.fromEntries(
        model.outputs.flatMap(({ id, takes = [] }) => {
          const values = Object.hasOwn(input, id) ? input[id] : undefined;
          const shown = takes.filter((kind) => values?.kinds.includes(kind));
          return values && shown.length > 0 ? [[id, some(values, shown)]] : [];
        }),
      );
    };
    /** Fills them. One that says what the page does follows the page again. */
    function fill(to: Fields): void {
      const page = host.options();
      const now = fields();
      for (const [output, values] of Object.entries(to)) {
        const other = TYPED.filter(
          (kind) => values[kind] !== undefined && values[kind] !== now[output]?.[kind],
        );
        const given = other.map((kind) => [
          kind,
          values[kind] === (page[kind] ?? "") ? undefined : values[kind],
        ]);
        if (given.length > 0) model.installed("input")?.set(output, Object.fromEntries(given));
      }
    }
    const beside = (): Beside => ({ example: core.opened().example, fields: fields() });

    core.onOpened((step) => {
      // An Undo or a Redo brings back what was in the fields, unless the reader typed in them since.
      const { before, after } = step ?? {};
      const same = after && JSON.stringify(before?.fields) === JSON.stringify(fields());
      lay();
      if (same && after.fields) fill(after.fields as Fields);
    });

    const listeners = new Set<() => void>();
    core.onNamed((names) => {
      if (laying) return;
      // What the page says now is the page's, also where it says the same.
      under = Object.fromEntries(Object.entries(under).filter(([key]) => !names.has(key)));
      if ([...THE_PAGES, "inputs"].some((key) => names.has(key)))
        for (const listener of listeners) listener();
    });

    async function offered(): Promise<OfferedExample[]> {
      const its = await entry();
      const [page, busy] = [pages(), hasParts()];
      const shows = page.inputs === true || (page.inputs || []).includes("stdin");
      const names = host.package()?.manifest.examples;
      let plain = 0;
      const all = its.manifest.examples.map(async (example, i) => {
        // A plain one has the number that programs were kept under before the others were offered (D263).
        const id = isPlain(example) ? `${plain++}` : `name:${example.name}`;
        const name = names?.[i]?.name ?? example.name;
        // Nothing goes to a run that the page does not show (D220): an input without a field brings it.
        if (isPlain(example) && (shows || !example.stdin))
          return [{ id, name, ...(await program(its, example)) }];
        if (busy || !isChecked(example)) return [];
        return [{ id, name, code: await read(its, example), parts: example.name }];
      });
      const found = await Promise.allSettled(all);
      const failed = found.filter(({ status }) => status === "rejected") as PromiseRejectedResult[];
      // One file that is not to be had leaves out its example, not the menu.
      if (failed[0] && failed.length === found.length) throw failed[0].reason;
      for (const { reason } of failed)
        console.warn(`paidia: an example is left out of the menu: ${reason}`);
      return found.flatMap((one) => (one.status === "fulfilled" ? one.value : []));
    }

    // This feature came after the program.
    if (core.opened().example !== undefined) lay();
    let last = {};
    return {
      async list() {
        const its = await entry();
        const found = await Promise.all(
          its.manifest.examples.filter(isPlain).map((example) => program(its, example)),
        );
        // The names stay those of the package that the playground runs, as they are now: the page may have changed
        // its language since.
        const names = model.language?.examples ?? [];
        return found.map((example, i) => ({ name: names[i] ?? "", ...example }));
      },
      offered,
      async open(id) {
        const mine = {};
        last = mine;
        const all = await offered();
        const example = all.find((one) => one.id === id);
        if (!example) return false;
        const { parts: name, stdin } = example;
        const text = lineFeeds(example.code);
        if (asksFor("storage", host.options())) {
          await model.feature("storage").catch(() => {});
          if (last !== mine || model.readOnly) return false;
          const { code } = model;
          const kept = await core.openKept(id, text, { stdin, example: name });
          // The editor's Undo does not lead back to the program before, which is kept under its own key.
          if (kept && model.code !== code) tellReader(model, "srCodeReplaced");
          if (kept !== undefined) return kept;
        }
        if (name !== undefined) await take(name);
        if (last !== mine || model.readOnly) return false;
        const before = beside();
        const opened = core.opened();
        const next = { ...opened, example: name };
        // Before the code: what hears of the change reads the whole program.
        core.reopen(next);
        const input = stdin ?? brought.get(name ?? "")?.parts.stdin;
        const argv = brought.get(name ?? "")?.parts.argv;
        const { stdin: own = "" } = host.options();
        const filled = Object.entries(fields()).map(([output, typed]) => {
          // One that reads none takes away the input that another example brought, and leaves what the reader typed.
          const left = all.some((one) => one.stdin === typed.stdin) ? own : typed.stdin;
          return [output, { stdin: input ?? left, argv: argv ?? typed.argv }];
        });
        fill(Object.fromEntries(filled));
        try {
          replaceSaid(model, () => core.edit(text, { before, after: beside() }));
        } finally {
          // An editor that threw, or kept the text out; not a listener of the page's that set another since.
          if (model.code !== text && core.opened() === next) {
            core.reopen(opened);
            fill(before.fields as Fields);
          }
        }
        return model.code === text;
      },
      onOffered(listener) {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
      carried: () => core.opened().example,
      take,
    };
  },
});
