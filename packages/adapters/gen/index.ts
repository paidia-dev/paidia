/**
 * Every file printed from the elements' API (docs/plan.md D87): the reference
 * (`docs/elements.md`), the Custom Elements Manifest, the editors' data, the
 * elements' TypeScript interfaces, the wrappers, and the JSX and framework
 * types; the table of modules (`docs/modules.md`, from `modules.ts`, D108); the
 * index of the decisions (`docs/plan.md`, from `docs/decisions/`, D144); the
 * tables of methods and members of a run in `docs/protocol.md` (from the protocol's `METHOD`, D133);
 * the table of what a playground can go without in `docs/playgrounds.md` (`switches.ts`, D228);
 * the reference of the `paidia` command (`docs/cli.md`, from its rows, D142); and, in each framework
 * package, the files that the wrappers share (`shared/`, D219).
 * The files are checked in; `gen.test.ts` holds each equal to what is printed
 * here, so a change to `packages/element/api.ts`, to `modules.ts`, to a
 * decision's first line or to a method's row that is not followed by
 * `node packages/adapters/gen/write.ts --write` fails.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cliReference } from "../../build/cli.ts";
import { manifest, markdown } from "../../element/api.ts";
import { elementTypes } from "./element-types.ts";
import { decisionsIndex } from "./decisions.ts";
import { htmlCustomData, webTypes } from "./editor-data.ts";
import { modulesMarkdown } from "./modules.ts";
import { protocolMarkdown } from "./protocol.ts";
import { playgroundsMarkdown } from "./switches.ts";
import { preactJsx, reactJsx, solidJsx, svelteTypes, vueTypes } from "./types.ts";
import { angularComponents } from "./angular.ts";
import { solidComponents } from "./solid.ts";
import { svelteFiles } from "./svelte.ts";
import { vueComponents } from "./vue.ts";
import { wrapperComponents } from "./wrapper.ts";

/**
 * What the wrappers share (D219): a file of `packages/adapters/shared/`, as each package has it. A
 * package holds only its own files, so this is a copy of it.
 */
function shared(framework: string, file: string): [string, string] {
  const from = `packages/adapters/shared/${file}`;
  const text = readFileSync(join(import.meta.dirname, "..", "shared", file), "utf8");
  const [spdx = "", ...lines] = text.split("\n");
  const note = `${spdx}\n// A copy of \`${from}\`. Do not edit: \`node packages/adapters/gen/write.ts --write\`.\n`;
  return [
    `packages/adapters/${framework}/generated/${file}`,
    `${framework === "react" ? '"use client";\n' : ""}${note}${lines.join("\n")}`,
  ];
}

/**
 * What a text for the framework's users does not say: the number of a decision or where they are
 * kept, and the tables' own word for an attribute whose change makes a new playground.
 */
const INSIDE = /\bD\d+\b|docs\/(?:plan\.md|decisions)|\bremake\b/;

/** A file that users of the framework read, also as the tooltips of their editor; it throws for a word of `INSIDE`. */
export function forUsers([file, text]: [string, string]): [string, string] {
  const line = text.split("\n").find((l) => INSIDE.test(l));
  if (line !== undefined)
    throw new Error(
      `${file}: ${JSON.stringify(INSIDE.exec(line)?.[0])} means nothing to its reader; say it in packages/element/api.ts in the reader's words: ${line.trim().slice(0, 200)}`,
    );
  return [file, text];
}

/** The help and the tooltips name a document by its full address; beside the others a link is enough. */
const besideTheOthers = (text: string) =>
  text.replace(/https:\S+\/blob\/main\/docs\/([a-z-]+\.md)(#[a-z0-9-]+)?/g, "[$1]($1$2)");

/** What is printed from `api.ts`: the reference, the types, the editors' data and the wrappers. */
function printedFromTheApi(): [string, string][] {
  return [
    ["docs/elements.md", besideTheOthers(markdown())],
    ["packages/element/custom-elements.json", `${JSON.stringify(manifest(), null, 2)}\n`],
    ["packages/element/html-custom-data.json", htmlCustomData()],
    ["packages/element/web-types.json", webTypes()],
    ["packages/element/generated/elements.ts", elementTypes()],
    ["packages/adapters/solid/generated/elements.d.ts", solidJsx()],
    ["packages/adapters/vue/generated/elements.d.ts", vueTypes()],
    ["packages/adapters/svelte/generated/elements.d.ts", svelteTypes()],
    ["packages/adapters/react/generated/components.ts", wrapperComponents("react")],
    ["packages/adapters/react/generated/jsx.ts", reactJsx()],
    ["packages/adapters/preact/generated/components.ts", wrapperComponents("preact")],
    ["packages/adapters/preact/generated/jsx.ts", preactJsx()],
    ["packages/adapters/vue/generated/components.ts", vueComponents()],
    ["packages/adapters/solid/generated/components.ts", solidComponents()],
    ["packages/adapters/angular/generated/components.ts", angularComponents()],
    ...svelteFiles().map(([file, text]): [string, string] => [
      `packages/adapters/svelte/generated/${file}`,
      text,
    ]),
  ];
}

/** Path from the repository's root, and the file's text. */
export function generatedFiles(): [string, string][] {
  return [
    ...printedFromTheApi().map(forUsers),
    ["docs/cli.md", besideTheOthers(cliReference())],
    ["docs/modules.md", modulesMarkdown()],
    ["docs/plan.md", decisionsIndex()],
    ["docs/playgrounds.md", playgroundsMarkdown()],
    ["docs/protocol.md", protocolMarkdown()],
    ...["react", "preact", "vue", "svelte", "solid", "angular"].map((f) => shared(f, "host.ts")),
    ...["react", "preact"].map((f) => shared(f, "use-host.ts")),
  ];
}
