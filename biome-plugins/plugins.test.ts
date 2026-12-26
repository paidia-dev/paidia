// Each rule of this directory, on a line it lets through and on lines it refuses: Biome reads a
// rule that matches nothing as a rule that nothing breaks (docs/plan.md D131). What the rules on
// imports let through and refuse, layer by layer, is in imports.test.ts.
import { readdirSync } from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";
import { type Finding, lint, skipped } from "./lint.ts";

interface Rule {
  /** A part of its message. */
  message: string;
  /** A file it reads. */
  file: string;
  /** Other files it reads, given the same lines. */
  also?: string[];
  passes: string[];
  refused: string[];
}

const rules: Record<string, Rule> = {
  "import-in-load": {
    message: "A chunk is imported only as the value of a `load` property",
    file: "packages/view/import-in-load.ts",
    passes: [
      'const a = { by: "copy", load: () => import("./y.ts") };',
      'const b = { load: () => import("./y.ts").then((m) => m.create) };',
      'const c = { load: async () => import("./y.ts") };',
    ],
    refused: [
      'const d = () => import("./y.ts");',
      'const e = { open: () => import("./y.ts") };',
      'const f = { load: import("./y.ts") };',
      'const g = { load: () => on && import("./y.ts") };',
      'const h = { load: () => import("./y.ts").then((m) => m.start(on)) };',
      'const i = { load: () => ({ open: () => import("./y.ts") }) };',
      'const load = () => import("./y.ts");',
      'await import("./y.ts");',
      'const j = { load: () => import.meta.glob("./*.ts") };',
      'const k = import.meta.glob<{ x: 1 }>("./*.ts", { eager: true });',
    ],
  },
  "no-bare-fetch": {
    message: "A file of a package is fetched with `packageFile`",
    file: "packages/core/bare-fetch.ts",
    passes: ["await packageFile(entry, file);", "store.fetch(url);"],
    refused: [
      "await fetch(url);",
      "await fetch(new URL(file.source, entry.base));",
      'await globalThis.fetch(url, { mode: "cors" });',
      "await window.fetch(url);",
      "await self.fetch(url);",
      "const get = fetch;",
      "const load = (get = fetch) => get(url);",
    ],
  },
  "no-bare-goto": {
    message: "Open a page with `openPage(page, url)`",
    file: "tests/bare-goto.ts",
    passes: [
      "await openPage(page, url);",
      `await openPage(page, \`\${FULL}/element.html\`, "commit");`,
      'await page.goto("about:blank");',
    ],
    refused: [
      "await page.goto(url);",
      `await p.goto(\`\${FULL}/about:blank\`);`,
      "const response = await page.goto(PAGE);",
      'await page.goto(PAGE, { waitUntil: "commit" });',
      'await other.page.goto("https://a.invalid/");',
    ],
  },
  "no-built-key": {
    message: "A key built from strings",
    file: "packages/view/built-key.ts",
    passes: [
      't("run");',
      't(ok ? "passed" : "failed");',
      `t("runOn", { host: \`\${name}:\${port}\` });`,
      "t(words.key(name));",
      't()("run");',
    ],
    refused: [
      `t(\`run\${end}\`);`,
      't("run" + end, { name });',
      't()("run" + end);',
      `c.translator(\`run\${end}\`);`,
      `this.#t(\`run\${end}\`);`,
      `t(\`run\${end}\` as MessageKey);`,
      `t((\`run\${end}\` satisfies MessageKey));`,
      `t(ok ? \`size\${unit}\` : "run");`,
    ],
  },
  "no-command-compare": {
    message: "A command compared by its name",
    file: "packages/element/command-compare.ts",
    passes: [
      "const name = commandControl(event.command);",
      "if (isBuiltIn(name)) go();",
      'el.setAttribute("command", "--run");',
      'switch (kind) { case "run": go(); }',
    ],
    refused: [
      'if (command === "--run") go();',
      "if (event.command !== '--stop') go();",
      'if ("--reset" == command) go();',
      'if (command.startsWith("--acme.")) go();',
      'switch (command) { case "--edit": go(); }',
    ],
  },
  "no-computed-import": {
    message: "An import names its module by a string literal",
    file: "packages/view/computed-import.ts",
    passes: ['void import("./y.ts");'],
    refused: ["void import(name);"],
  },
  "no-crooked-import": {
    message: "An import's path climbs at its start only",
    file: "packages/view/crooked-import.ts",
    passes: ['import "../core/x.ts";'],
    refused: ['import "../core/../core/x.ts";'],
  },
  "no-floating-property": {
    message: "Await `fc.assert`, or return it",
    file: "packages/core/floating-property.test.ts",
    also: ["tests/floating-property.spec.ts"],
    passes: [
      "await fc.assert(fc.property(fc.string(), (s) => s.length >= 0));",
      "await fc.assert(fc.asyncProperty(fc.string(), async (s) => s.length >= 0));",
      "const p = () => { return fc.assert(fc.asyncProperty(fc.nat(), async () => true)); };",
      "await fc.assert(fc.asyncProperty(fc.nat(), async () => true), { numRuns: 5 });",
    ],
    refused: [
      "fc.assert(fc.property(fc.string(), (s) => s.length >= 0));",
      "fc.assert(held);",
      "fc.assert(fc.asyncProperty(fc.string(), async (s) => s.length >= 0));",
      "fc.assert(fc.asyncProperty(fc.nat(), async () => true), { numRuns: 5 });",
      "void fc.assert(fc.asyncProperty(fc.nat(), async () => true));",
    ],
  },
  "no-full-reconfigure": {
    message: "A full reconfigure drops what extend() added",
    file: "packages/core/full-reconfigure.ts",
    passes: [
      "view.dispatch({ effects: slot.reconfigure(next) });",
      "view.dispatch({ effects: StateEffect.appendConfig.of(slot.of(first)) });",
      "view.dispatch({ changes: { from: 0, insert: text } });",
      "this.setState({ open: true });",
    ],
    refused: [
      "view.dispatch({ effects: StateEffect.reconfigure.of(all) });",
      "const full = StateEffect.reconfigure;",
      "view.setState(EditorState.create({ doc }));",
      "this.editor.view.setState(EditorState.create({ doc }));",
    ],
  },
  "no-html-sink": {
    message: "An HTML sink",
    file: "packages/view/html-sink.ts",
    passes: ["node.textContent = text;", 'node.setAttribute("class", text);'],
    refused: [
      "node.innerHTML = text;",
      'node.setAttribute("srcdoc", text);',
      'node.insertAdjacentHTML("beforeend", text);',
      "new DOMParser();",
      'node["innerHTML"] = text;',
      'Reflect.set(node, "innerHTML", text);',
      "Object.assign(node, { outerHTML: text });",
      'iframe["srcdoc"] = text;',
      "Object.assign(iframe, { srcdoc: text });",
      "new window.DOMParser();",
      "new globalThis.DOMParser();",
      "new self.DOMParser();",
      'node["insertAdjacentHTML"]("beforeend", text);',
      'node["setHTMLUnsafe"](text);',
      'Reflect.defineProperty(node, "innerHTML", { value: text });',
    ],
  },
  "no-literal-text": {
    message: "Literal text in the view",
    file: "packages/view/literal-text.ts",
    passes: [
      'setText(node, t("run"));',
      `setText(node, \`\${place}: \${message}\`);`,
      'setText(node, "…");',
      'h("span", { class: "pg-sr", role: "status" }, " ", text);',
      'h("input", { placeholder: t("stdin"), title });',
      'set(node, "class", "pg-run");',
      'node.append(icon, t("run"), "…");',
      'node.title = t("run");',
      'Object.assign(node, { className: "pg-run" });',
    ],
    refused: [
      'setText(node, "Run");',
      `setText(node, \`Run \${name}\`);`,
      'setText(node, name ?? "Nobody");',
      'setText(node, ("Run" as string));',
      'node.textContent = "Run";',
      'node.textContent += "Run";',
      'node.innerText = "Run";',
      'node.append(icon, "Run");',
      'node.prepend("Run");',
      'node.before("Run");',
      'node.after("Run");',
      'node.replaceChildren("Run");',
      'node.replaceWith("Run");',
      'node.insertAdjacentText("beforeend", "Run");',
      'new Text("Run");',
      'node.ariaLabel = "Run";',
      'node.ariaDescription = "Run";',
      'node.title = "Run";',
      'input.placeholder = "Input";',
      'image.alt = ok ? "A graph" : "";',
      'Object.assign(node, { textContent: "Run" });',
      'document.createTextNode("Run");',
      'h("span", { class: "pg-sr" }, " ", ok ? "Passed" : null);',
      's("text", { x: 1 }, "Run");',
      'h("button", { class: "pg-run", "aria-label": "Run" });',
      'h("input", { placeholder: "Input" });',
      'set(node, "title", "Run");',
      'node.setAttribute("aria-label", "Run");',
    ],
  },
  "no-message-parse": {
    message: "The kernel parses a message",
    file: "packages/kernel/message-parse.ts",
    passes: ["parseMessage(text);", "new Response(bytes).json();", "JSON.stringify(message);"],
    refused: ["JSON.parse(text);", "JSON.parse(text, reviver);"],
  },
  "no-method-compare": {
    message: "A method compared by its name",
    file: "packages/core/method-compare.ts",
    passes: [
      "if (row === METHOD.hover) go();",
      'if (row.role === "outputs") go();',
      'lsp.request("textDocument/hover", params);',
      'switch (kind) { case "run": go(); }',
    ],
    refused: [
      'if (method === "textDocument/hover") go();',
      'if (message.method !== "$/cancelRequest") go();',
      'if ("playground/items" === method) go();',
      'if (method === "initialize") go();',
      'if (method.startsWith("playground/")) go();',
      'switch (method) { case "workspace/applyEdit": go(); }',
    ],
  },
  "no-second-copy": {
    message: "An object that inherits nothing comes from `own`",
    file: "packages/core/second-copy.ts",
    passes: [
      "const a = own({});",
      "const b = Object.create(proto);",
      "const c = new Map();",
      "const d = { proto: null };",
    ],
    refused: [
      "const e = Object.create(null);",
      "const f = Object.assign(Object.create(null), given);",
      "Object.setPrototypeOf(g, null);",
      "Reflect.setPrototypeOf(h, null);",
      "const i = { __proto__: null, a: 1 };",
      'const j = { "__proto__": null };',
    ],
  },
  "no-test-import": {
    message: "Code imports no test",
    file: "packages/view/test-import.ts",
    passes: ['import "./y.ts";'],
    refused: ['import "./y.test.ts";'],
  },
  "no-why": {
    message: "A why is made only by makeWhy",
    file: "packages/view/why.ts",
    passes: [
      "await host.engine.call(METHOD.hover, params, { by: event });",
      "const a = { document: { text: code } };",
      "type W = { why: Why; document: { provenance: Provenance } };",
      "const b = { by, why() {} };",
    ],
    refused: [
      "const c = { why: makeWhy(me, by) };",
      "const d = { why };",
      'const e = { by: "site", document: { provenance: "site", since: 0, text } };',
      'call(row, params, { why: { by: "site" } } as never);',
      "const f = { by, document: { provenance, since, text } };",
      'const g = { ["why"]: made };',
    ],
  },
};

let findings: Finding[];

beforeAll(() => {
  if (skipped) return;
  findings = lint(
    Object.fromEntries(
      Object.values(rules).flatMap(({ file, also = [], passes, refused }) =>
        [file, ...also].map((path) => [path, `${[...passes, ...refused].join("\n")}\n`]),
      ),
    ),
  );
});

test("every rule is here", () => {
  const files = readdirSync(import.meta.dirname).filter((name) => name.endsWith(".grit"));
  expect(Object.keys(rules).map((name) => `${name}.grit`)).toEqual(files.sort());
});

describe.skipIf(skipped).each(Object.entries(rules))(
  `%s${skipped}`,
  (_, { message, file, also = [], passes, refused }) => {
    test.each([file, ...also])("refuses each line it is for in %s, once, and no other", (path) => {
      const found = findings
        .filter((finding) => finding.path === path && finding.message.includes(message))
        .map(({ line }) => [...passes, ...refused][line - 1]);
      expect(found.sort()).toEqual([...refused].sort());
    });
  },
);
