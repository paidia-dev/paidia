/**
 * The examples of `docs/examples.md`, cut from the page as a reader copies them: each `###` heading with its
 * blocks, and the page that the document has an example put into; and the script of one that is written for a
 * bundler, bundled with this repository's own sources as the npm packages. `tests/recipes.spec.ts` runs them.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
// biome-ignore lint/style/noRestrictedImports: the compiler of the document's component, no code of ours for it
import { compile } from "svelte/compiler";
import { build, type Plugin } from "vite";
// biome-ignore lint/style/noRestrictedImports: the compiler of the document's component, no code of ours for it
import { compileScript, parse } from "vue/compiler-sfc";
import { noNodeEntry } from "../packages/element/no-node-entry.ts";

/** A block of an example; `file` is the name in its first line's comment, a file beside the page. */
export interface Block {
  readonly language: string;
  readonly file?: string;
  readonly code: string;
}

const NAMED = /^(?:\/\/|#|\/\*|<!--) ([\w.-]+\.\w+)\b/;

const text = readFileSync(join(import.meta.dirname, "..", "docs", "examples.md"), "utf8");

/** The blocks under a heading: a fence of four marks may hold one of three. */
function blocksIn(part: string): Block[] {
  return [...part.matchAll(/^(`{3,})(\w+)\n(.*?)^\1$/gms)].map(([, , language = "", code = ""]) => {
    const [, file] = NAMED.exec(code) ?? [];
    return { language, code, ...(file === undefined ? {} : { file }) };
  });
}

/** Every example by its heading, in the page's order. */
export const EXAMPLES: ReadonlyMap<string, readonly Block[]> = new Map(
  text
    .split(/^### (?=[^\n]*\n\n)/m)
    .slice(1)
    .map((part) => {
      const end = part.indexOf("\n");
      return [part.slice(0, end), blocksIn(part.slice(end).split(/^## /m)[0] as string)];
    }),
);

const FRAME = blocksIn(text.split("\n## Before you copy\n")[1] as string).find((block) =>
  block.code.startsWith("<!doctype html>"),
)?.code as string;

/** `html` as a whole page: itself where it is one, otherwise in the body of the page the document gives. */
export const wholePage = (html: string): string =>
  html.startsWith("<!doctype html>") ? html : FRAME.replace("    …\n", () => html);

const packages = join(import.meta.dirname, "..", "packages");

/** The npm names that the examples import, as this repository's files. */
const NPM = {
  "@paidia/core": "core/index.ts",
  "@paidia/core/element/define": "element/define.ts",
  "@paidia/core/items": "element/items-api.ts",
  "@paidia/core/shared": "core/shared.ts",
  "@paidia/react": "adapters/react/index.ts",
  "@paidia/svelte": "adapters/svelte/index.ts",
  "@paidia/vue": "adapters/vue/index.ts",
};

/** What the Svelte and the Vue plugin of Vite do for one component, without their packages. */
const components: Plugin = {
  name: "components",
  transform(code, id) {
    if (id.endsWith(".svelte")) return compile(code, { filename: id, css: "injected" }).js;
    if (!id.endsWith(".vue")) return null;
    const { descriptor } = parse(code, { filename: id });
    return compileScript(descriptor, { id: "app", inlineTemplate: true }).content;
  },
};

/** How a page starts the component `App` of each framework, which is not the example's to say. */
const START: Readonly<Record<string, string>> = {
  jsx: 'import { createRoot } from "react-dom/client"; import { createElement } from "react"; import { App } from "example:App.jsx"; createRoot(document.querySelector("#app")).render(createElement(App));',
  vue: 'import { createApp } from "vue"; import App from "example:App.vue"; createApp(App).mount("#app");',
  svelte:
    'import { mount } from "svelte"; import App from "example:App.svelte"; mount(App, { target: document.querySelector("#app") });',
};

/**
 * The script of a page that has the block `file` with the text `code`, as one file; `stubs` are modules in
 * place of packages that are not installed here.
 */
export async function bundled(
  file: string,
  code: string,
  stubs: Readonly<Record<string, string>> = {},
): Promise<string> {
  const own: Record<string, string> = { [`example:${file}`]: code, ...stubs };
  const [, kind = ""] = file.split(".");
  if (START[kind]) own["example:start"] = START[kind];
  // An id in this directory, so that the block's own imports are found from here.
  const at = (name: string) => join(import.meta.dirname, `example-${name.replace("example:", "")}`);
  const ids = new Map(Object.entries(own).map(([name, text]) => [at(name), text]));
  const result = await build({
    configFile: false,
    logLevel: "error",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      noNodeEntry,
      {
        name: "example",
        enforce: "pre",
        resolveId: (name) =>
          ids.has(name)
            ? name
            : name in own
              ? at(name)
              : name in NPM
                ? join(packages, NPM[name as keyof typeof NPM])
                : null,
        load: (id) => ids.get(id) ?? null,
      },
      components,
    ],
    resolve: { preserveSymlinks: true },
    build: {
      write: false,
      minify: false,
      target: "es2022",
      lib: {
        entry: at(START[kind] ? "example:start" : `example:${file}`),
        formats: ["es"],
        fileName: () => file,
      },
      rolldownOptions: { output: { codeSplitting: false } },
    },
  });
  const [output] = Array.isArray(result) ? result : [result];
  if (!output || !("output" in output)) throw new Error(`${file}: no script was built`);
  return output.output[0].code;
}
