import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Every `sed` of `docs/migrating.md` (docs/plan.md D102): run with GNU sed on a sample of the old
 * text, it gives the new one. A `sed` added to the page needs its samples here.
 */
const page = readFileSync(join(import.meta.dirname, "../../docs/migrating.md"), "utf8");

/** A shell word list: single and double quotes, as the page prints a command. */
function words(command: string): string[] {
  const out: string[] = [];
  let word: string | undefined;
  for (let i = 0; i < command.length; i++) {
    const c = command[i] as string;
    if (c === "'") {
      const end = command.indexOf("'", i + 1);
      if (end < 0) throw new Error(`no closing ' in ${command}`);
      word = (word ?? "") + command.slice(i + 1, end);
      i = end;
    } else if (c === '"') {
      let s = "";
      for (i++; command[i] !== '"'; i++) {
        if (i >= command.length) throw new Error(`no closing " in ${command}`);
        if (command[i] === "\\" && '"\\$`'.includes(command[i + 1] ?? "")) i++;
        s += command[i];
      }
      word = (word ?? "") + s;
    } else if (/\s/.test(c)) {
      if (word !== undefined) out.push(word);
      word = undefined;
    } else word = (word ?? "") + c;
  }
  if (word !== undefined) out.push(word);
  return out;
}

/** sed's arguments for a command of the page, without `-i` and the files. */
function sedArguments(command: string): string[] {
  const [sed, ...rest] = words(command);
  if (sed !== "sed") throw new Error(`not a sed command: ${command}`);
  const args: string[] = [];
  let script = false;
  for (let i = 0; i < rest.length; i++) {
    const w = rest[i] as string;
    if (w === "-i") continue;
    if (w === "-E") args.push(w);
    else if (w === "-e") {
      args.push(w, rest[++i] as string);
      script = true;
    } else if (!script) {
      args.push("-e", w);
      script = true;
    }
  }
  return args;
}

/** Every `sed` of the page, as it prints it, with the arguments GNU sed runs. */
function seds(): { command: string; args: string[] }[] {
  const out: { command: string; args: string[] }[] = [];
  for (const line of page.split("\n")) {
    if (!line.startsWith("|")) continue;
    // A cell's `|` is written `\|` in a table.
    for (const m of line.matchAll(/`([^`]+)`/g)) {
      const code = (m[1] as string).replaceAll("\\|", "|");
      if (code.startsWith("sed ")) out.push({ command: code, args: sedArguments(code) });
      else if (/^s([/#,])/.test(code)) {
        const extended = line.includes("(with `-E`");
        out.push({ command: code, args: [...(extended ? ["-E"] : []), "-e", code] });
      }
    }
  }
  for (const block of page.matchAll(/```sh\n(sed [\s\S]*?)```/g)) {
    const command = (block[1] as string).replace(/\\\n/g, " ").replace(/\s\$\(.*$/s, "");
    out.push({ command: command.trim(), args: sedArguments(command) });
  }
  return out;
}

describe("the tables of docs/migrating.md", () => {
  it("write a `|` inside a cell as `\\|`: every row has the cells of its table's head", () => {
    const wrong: string[] = [];
    let head: number | undefined;
    for (const line of page.split("\n")) {
      const cells = line.startsWith("|") ? line.split(/(?<!\\)\|/).length : undefined;
      head = cells === undefined ? undefined : (head ?? cells);
      if (cells !== head) wrong.push(line);
    }
    expect(wrong).toEqual([]);
  });
});

const ready = (method: string) => [`el.${method}(x)`, `(await el.ready).${method}(x)`] as const;
const scoped = (old: string, now: string) => [`import "${old}";`, `import "${now}";`] as const;

/** Old text and new, by the command as the page prints it. */
const SAMPLES: Record<string, readonly (readonly [string, string])[]> = {
  "s/solutionUsed/codeReplaced/g": [
    ['messages={{ solutionUsed: "Ersetzt." }}', 'messages={{ codeReplaced: "Ersetzt." }}'],
  ],
  's/precomputeAll: true/precompute: "all"/g': [
    [
      "remarkPlugins: [[remark, { precomputeAll: true }]]",
      'remarkPlugins: [[remark, { precompute: "all" }]]',
    ],
  ],
  "s/\\bpg\\.(setup|prelude|tests|dependsOn|live) = ([^;]*);/pg.update({ \\1: \\2 });/": [
    ['pg.prelude = "let x = 1";', 'pg.update({ prelude: "let x = 1" });'],
    ['pg.live = ["run"];', 'pg.update({ live: ["run"] });'],
    ["element.setup = text;", "element.setup = text;"],
  ],
  "s/\\.setKeymap(\\([^)]*\\))/.update({ keymap: \\1 })/g": [
    ['playground.setKeymap("vim");', 'playground.update({ keymap: "vim" });'],
  ],
  's/by: "host"/by: "site"/g': [
    ['pg.run("run", { by: "host" });', 'pg.run("run", { by: "site" });'],
  ],
  's/provenance: "page"/provenance: "site"/g': [
    ['pg.loadText(text, { provenance: "page" });', 'pg.loadText(text, { provenance: "site" });'],
  ],
  's/{ as: "reader" }/{ provenance: "reader" }/g': [
    [
      'pg.applyChanges(edits, { as: "reader" });',
      'pg.applyChanges(edits, { provenance: "reader" });',
    ],
  ],
  "s/\\bexpectedOutputs\\b/expected/g": [
    ['"expectedOutputs": { "run": "a" }', '"expected": { "run": "a" }'],
  ],
  "s/\\bprintedText\\b/itemsToText/g": [["printedText(run.items)", "itemsToText(run.items)"]],
  "s/\\bctx\\.files\\b/ctx.document.files/g": [["ctx.files.map(f)", "ctx.document.files.map(f)"]],
  "s/\\bctx\\.firstLine\\b/ctx.document.firstLine/g": [["ctx.firstLine", "ctx.document.firstLine"]],
  "sed -i -E 's/\\bpaidia-items\\b/paidia-output/g; s/\\bPlaygroundItems\\b/PlaygroundOutput/g; s/\\bPaidiaItems/PaidiaOutput/g'":
    [
      ['<paidia-items for="p"></paidia-items>', '<paidia-output for="p"></paidia-output>'],
      ['<PlaygroundItems for="p" />', '<PlaygroundOutput for="p" />'],
      ["let items: PaidiaItemsElement;", "let items: PaidiaOutputElement;"],
    ],
  "sed -i -E 's/\\b(sign|verify)RemoteToken\\b/\\1RemoteTicket/g; s/\\bToken(Claims|Result)\\b/Ticket\\1/g'":
    [
      [
        "await signRemoteToken(secret, o) as TokenClaims",
        "await signRemoteTicket(secret, o) as TicketClaims",
      ],
    ],
  "s/--secret-file\\b/--ticket-secret-file/g": [
    ["paidia check dir --secret-file f", "paidia check dir --ticket-secret-file f"],
  ],
  "sed -i -E 's/\\bpaidia remote status\\b/paidia-remote status/g; s/\\bpaidia remote drain\\b/paidia-remote maintenance on/g; s/\\bpaidia remote resume\\b/paidia-remote maintenance off/g'":
    [
      ["paidia remote status", "paidia-remote status"],
      ["paidia remote drain", "paidia-remote maintenance on"],
      ["paidia remote resume", "paidia-remote maintenance off"],
    ],
  "s/--sandbox (bubblewrap|unsafe-process)/--jail \\1/g; s/--control([ =])/--control-socket\\1/g": [
    ["--sandbox unsafe-process --control /run/s", "--jail unsafe-process --control-socket /run/s"],
  ],
  "s/\\bPLAYGROUND_WORK\\b/PAIDIA_WORK/g": [["cd $PLAYGROUND_WORK", "cd $PAIDIA_WORK"]],
  "s/el\\.state\\b/el.playground?.state/g": [["el.state === 1", "el.playground?.state === 1"]],
  "s/el\\.outputs\\b/el.playground?.outputs/g": [["el.outputs", "el.playground?.outputs"]],
  "s/el\\.diagnostics\\b/el.playground?.snapshot.diagnostics/g": [
    ["el.diagnostics", "el.playground?.snapshot.diagnostics"],
  ],
  "s/el\\.selection\\b/el.playground?.selection/g": [["el.selection", "el.playground?.selection"]],
  "s/el\\.marked\\b/el.playground?.snapshot.marked/g": [
    ["el.marked", "el.playground?.snapshot.marked"],
  ],
  "s/el\\.linked\\b/el.playground?.snapshot.linked/g": [
    ["el.linked", "el.playground?.snapshot.linked"],
  ],
  "s/el\\.output(/el.playground?.output(/g": [["el.output(id)", "el.playground?.output(id)"]],
  "s/el\\.isLive(/(await el.ready).isCurrent(/g": [
    ["el.isLive(id)", "(await el.ready).isCurrent(id)"],
  ],
  "s/pg\\.isLive(/pg.isCurrent(/g": [["pg.isLive(id)", "pg.isCurrent(id)"]],
  "s/el\\.isStale(/(await el.ready).isStale(/g": [ready("isStale")],
  "s/el\\.tokens(/(await el.ready).tokens(/g": [ready("tokens")],
  "s/el\\.progressOf(/(await el.ready).progressOf(/g": [ready("progressOf")],
  "s/el\\.act(/(await el.ready).act(/g": [ready("act")],
  "s/el\\.insertText(/(await el.ready).insertText(/g": [ready("insertText")],
  "s/el\\.seed(/(await el.ready).seed(/g": [ready("seed")],
  "s/el\\.cancel(/el.stop(/g": [["el.cancel(id)", "el.stop(id)"]],
  "s/pg\\.cancel(/pg.stop(/g": [["pg.cancel(id)", "pg.stop(id)"]],
  "s/el\\.applyChanges(/(await el.ready).applyChanges(/g": [ready("applyChanges")],
  "s/\\.loadFeature(/.feature(/g": [["model.loadFeature(name)", "model.feature(name)"]],
  "s/host\\.document(/host.document.contribute(/g": [
    ["host.document(get)", "host.document.contribute(get)"],
  ],
  "s/host\\.onCode(/host.document.onCode(/g": [["host.onCode(l)", "host.document.onCode(l)"]],
  's/\\bpg\\.(hover|complete|format|rename)\\(/(await pg.feature("lsp")).\\1(/g': [
    ["pg.hover(at)", '(await pg.feature("lsp")).hover(at)'],
  ],
  "s/\\.hasFeature(\\([^)]*\\))/.installed(\\1) !== undefined/g": [
    ["model.hasFeature(name)", "model.installed(name) !== undefined"],
  ],
  "s/\\bpg\\.(diagnostics|capabilities|marked|linked|hovered|uses)\\b/pg.snapshot.\\1/g": [
    ["pg.diagnostics", "pg.snapshot.diagnostics"],
  ],
  "s#node_modules/paidia/(testing|conformance|build|core)/#node_modules/paidia/dist/\\1/#": [
    ["node_modules/paidia/testing/serve.js", "node_modules/paidia/dist/testing/serve.js"],
  ],
  "s/\\.pg-item-frame > \\.pg-item/.pg-item-frame .pg-item/": [
    [".pg-item-frame > .pg-item {", ".pg-item-frame .pg-item {"],
  ],
  "sed -i -E 's/([A-Za-z_$][A-Za-z0-9_$]*)\\.highlighter\\b/highlighterOf(\\1)/g'": [
    ["entry.highlighter.tokenize(code)", "highlighterOf(entry).tokenize(code)"],
  ],
  "sed -i 's/\\.registry\\b/.packages/g'": [["pg.registry", "pg.packages"]],
  "sed -i 's/registry={/packages={/g'": [
    ["<ItemView registry={r} />", "<ItemView packages={r} />"],
  ],
  "s/\\bpg\\.shown(/pg.showing(/g": [['pg.shown("run")', 'pg.showing("run")']],
  "s/\\bctx\\.translator\\b/ctx.translator()/g": [
    ['ctx.translator("run")', 'ctx.translator()("run")'],
  ],
  "s/\\bstate\\.progress\\b/state.download/g": [["pg.state.progress", "pg.state.download"]],
  "s/\\bstate\\.variant?*\\.runtime\\b/state.runtime/g; s/\\bstate\\.variant?*\\.fallback\\b/state.fallback/g":
    [
      ["pg.state.variant?.fallback", "pg.state.fallback"],
      ["pg.state.variant.runtime", "pg.state.runtime"],
    ],
  's/\\bstate\\.editor === "ready"/state.editorReady/g': [
    ['pg.state.editor === "ready"', "pg.state.editorReady"],
  ],
  "s/\\bPlaygroundCore\\b/Model/g": [["press(pg: PlaygroundCore)", "press(pg: Model)"]],
  "s/\\bPlaygroundCoreSnapshot\\b/ModelSnapshot/g; s/\\bCoreSnapshot\\b/ModelSnapshot/g": [
    ["(s: PlaygroundCoreSnapshot, t: CoreSnapshot)", "(s: ModelSnapshot, t: ModelSnapshot)"],
  ],
  "s/\\btype Document\\b/type TextDocument/; s/: Document\\b/: TextDocument/g": [
    [
      'import { type Document, serve } from "@paidia/worker"; const hover = (open: Document) => open.text;',
      'import { type TextDocument, serve } from "@paidia/worker"; const hover = (open: TextDocument) => open.text;',
    ],
  ],
  "s/\\brunTimeout\\b/runTimeoutMs/g": [
    ["pg.update({ runTimeout: 5 });", "pg.update({ runTimeoutMs: 5 });"],
  ],
  "s/\\bfollowDelay\\b/followDelayMs/g": [["el.followDelay = 100;", "el.followDelayMs = 100;"]],
  "s/paidia pages\\(.*\\) --timeout /paidia pages\\1 --timeout-ms /": [
    ["paidia pages dist play --timeout 9000", "paidia pages dist play --timeout-ms 9000"],
  ],
  "s/ --tabs / --tab-groups /": [
    ["paidia pages dist play --tabs Language", "paidia pages dist play --tab-groups Language"],
  ],
  "s/:state(bound)/:state(mounted)/g": [
    ["paidia-output:not(:state(bound)) {}", "paidia-output:not(:state(mounted)) {}"],
  ],
  "s/--pg-marked\\b/--pg-pointed/g": [
    ["--pg-marked: gold; --pg-mark: tan;", "--pg-pointed: gold; --pg-mark: tan;"],
  ],
  "s/\\bEditorFeature\\b/EditorAid/g": [["let f: EditorFeature;", "let f: EditorAid;"]],
  "s/\\bcatalog(/packageIndex(/g": [["catalog(base)", "packageIndex(base)"]],
  "s/\\.catalog\\b/.packages/g": [["pg.catalog", "pg.packages"]],
  "s/\\bCatalogView\\b/PackageIndex/g; s/\\bCatalogEntry\\b/PackageEntry/g": [
    ["(c: CatalogView, e: CatalogEntry)", "(c: PackageIndex, e: PackageEntry)"],
  ],
  "s/\\bCatalog\\b/PackageIndex/g": [["let c: Catalog;", "let c: PackageIndex;"]],
  "sed -i 's/by: \"reader\"/by: event/g'": [['run(o, { by: "reader" })', "run(o, { by: event })"]],
  'sed -i \'s/renderers: "default"/renderers: "built-in"/\'': [
    ['renderers: "default"', 'renderers: "built-in"'],
  ],
  'sed -i \'s#type { Launcher } from "paidia/core"#type { Launcher } from "paidia/conformance"#\'':
    [
      [
        'import type { Launcher } from "paidia/core";',
        'import type { Launcher } from "paidia/conformance";',
      ],
    ],
  'sed -i -E \'s#(Highlighter|highlighterOf|escapeHtml|Grammar)(.*) from "paidia/core"#\\1\\2 from "paidia/highlight"#\'':
    [
      [
        'import { highlighterOf } from "paidia/core";',
        'import { highlighterOf } from "paidia/highlight";',
      ],
    ],
  "sed -i 's/\\.code\\b/.value/g'": [["el.code", "el.value"]],
  "sed -i -E 's#(^|[^-./@[:alnum:]_])paidia/types/vue#\\1@paidia/vue/types#g'": [
    scoped("paidia/types/vue", "@paidia/vue/types"),
  ],
  "sed -i -E 's#(^|[^-./@[:alnum:]_])paidia/types/svelte#\\1@paidia/svelte/types#g'": [
    scoped("paidia/types/svelte", "@paidia/svelte/types"),
  ],
  "sed -i -E 's#(^|[^-./@[:alnum:]_])paidia/types/solid#\\1@paidia/solid/types#g'": [
    scoped("paidia/types/solid", "@paidia/solid/types"),
  ],
  'sed -i -E \'s#\\{ (Engine|readerToken)(, (Engine|readerToken))? \\} from "paidia/testing"#{ \\1\\2 } from "@paidia/core/testing/node"#\'':
    [
      [
        'import { Engine, readerToken } from "paidia/testing";',
        'import { Engine, readerToken } from "@paidia/core/testing/node";',
      ],
    ],
  "sed -i -E 's#(^|[^-./@[:alnum:]_])paidia/react/server#\\1@paidia/react/server#g'": [
    scoped("paidia/react/server", "@paidia/react/server"),
  ],
  "sed -i -E 's#(^|[^-./@[:alnum:]_])paidia/react#\\1@paidia/react#g'": [
    scoped("paidia/react", "@paidia/react"),
    scoped("@paidia/react", "@paidia/react"),
  ],
  "sed -i -E 's#(^|[^-./@[:alnum:]_])paidia/preact/signals#\\1@paidia/preact/signals#g'": [
    scoped("paidia/preact/signals", "@paidia/preact/signals"),
  ],
  "sed -i -E 's#(^|[^-./@[:alnum:]_])paidia/preact#\\1@paidia/preact#g'": [
    scoped("paidia/preact", "@paidia/preact"),
  ],
  "sed -i -E 's#(^|[^-./@[:alnum:]_])paidia/vue#\\1@paidia/vue#g'": [
    scoped("paidia/vue", "@paidia/vue"),
  ],
  "sed -i -E 's#(^|[^-./@[:alnum:]_])paidia/svelte#\\1@paidia/svelte#g'": [
    scoped("paidia/svelte", "@paidia/svelte"),
  ],
  "sed -i -E 's#(^|[^-./@[:alnum:]_])paidia/solid#\\1@paidia/solid#g'": [
    scoped("paidia/solid", "@paidia/solid"),
  ],
  "sed -i -E 's#(^|[^-./@[:alnum:]_])paidia/angular#\\1@paidia/angular#g'": [
    scoped("paidia/angular", "@paidia/angular"),
  ],
  "sed -i -E 's#(^|[^-./@[:alnum:]_])paidia/astro/Playground\\.astro#\\1@paidia/astro/Playground.astro#g'":
    [scoped("paidia/astro/Playground.astro", "@paidia/astro/Playground.astro")],
  "sed -i -E 's#(^|[^-./@[:alnum:]_])paidia/astro#\\1@paidia/astro#g'": [
    scoped("paidia/astro", "@paidia/astro"),
  ],
  "sed -i -E 's#(^|[^-./@[:alnum:]_])paidia/core#\\1@paidia/core#g'": [
    scoped("paidia/core", "@paidia/core"),
  ],
  "sed -i -E 's#\\bjoinBase\\b#joinUrlPath#g'": [["joinBase(a, b)", "joinUrlPath(a, b)"]],
  "sed -i 's/host\\.outputs\\.produce(/host.model.run(/'": [
    ["void host.outputs.produce(id, { range });", "void host.model.run(id, { range });"],
  ],
  "sed -i -E 's/\\bhtmlFor=/for=/g; s/\\breadOnly=/readonly=/g'": [
    ['<PaidiaControl htmlFor="p" readOnly={true} />', '<PaidiaControl for="p" readonly={true} />'],
  ],
  "sed -i -E 's#(node node_modules/@paidia/core/dist/testing/serve\\.js|(node_modules/\\.bin/)?paidia-test-server) ([^ \"]+) ([0-9]+) (full|none|site)#npx paidia test-server \\3 --port \\4 --mode \\5#'":
    [
      [
        'command: "node node_modules/@paidia/core/dist/testing/serve.js dist 4310 full",',
        'command: "npx paidia test-server dist --port 4310 --mode full",',
      ],
      [
        'command: "node_modules/.bin/paidia-test-server dist 4310 full",',
        'command: "npx paidia test-server dist --port 4310 --mode full",',
      ],
    ],
  "s#cdn/element\\b#cdn#": [
    [
      "--element node_modules/@paidia/core/cdn/element out",
      "--element node_modules/@paidia/core/cdn out",
    ],
  ],
  "sed -i -E '/paidia\\/cdn\\//!s#(^|[^-./@[:alnum:]_])paidia/#\\1@paidia/core/#g'": [
    scoped("paidia/element/define", "@paidia/core/element/define"),
    [
      'import.meta.resolve("paidia/cdn/element/index.js")',
      'import.meta.resolve("paidia/cdn/element/index.js")',
    ],
  ],
  'sed -i -E "s#(from |import\\(? ?)([\\"\'])paidia([\\"\'])#\\1\\2@paidia/core\\3#g"': [
    ['import { createModel } from "paidia";', 'import { createModel } from "@paidia/core";'],
    ["await import('paidia')", "await import('@paidia/core')"],
  ],
  "sed -i -E 's#node_modules/paidia([/\"])#node_modules/@paidia/core\\1#g'": [
    ["node_modules/paidia/dist/core/index.js", "node_modules/@paidia/core/dist/core/index.js"],
  ],
  "sed -i 's#/npm/paidia@#/npm/@paidia/core@#g'": [
    [
      "https://cdn.jsdelivr.net/npm/paidia@1.0.0/cdn/element/define.js",
      "https://cdn.jsdelivr.net/npm/@paidia/core@1.0.0/cdn/element/define.js",
    ],
  ],
  "sed -i -E 's,(packages\\.|paidia#)npm([^-[:alnum:]_]|$),\\1npm-core\\2,g'": [
    ["nix build paidia#npm --out-link .paidia", "nix build paidia#npm-core --out-link .paidia"],
    ["packages.npm-protocol", "packages.npm-protocol"],
  ],
  "sed -i -E 's,file:\\.paidia\",file:.paidia-core\",g; s,--out-link \\.paidia$,--out-link .paidia-core,'":
    [
      ['"paidia": "file:.paidia",', '"paidia": "file:.paidia-core",'],
      [
        "nix build paidia#npm-core --out-link .paidia",
        "nix build paidia#npm-core --out-link .paidia-core",
      ],
    ],
  "sed -i -E '/paidia serve/s/ --precompressed//'": [
    ["paidia serve dist --precompressed --port 8000", "paidia serve dist --port 8000"],
    ["paidia site --precompress", "paidia site --precompress"],
  ],
  "sed -i -E '/paidia headers/s/--for (cloudflare|netlify|nginx|caddy)/--host \\1/'": [
    [
      "paidia headers dist --base /p/ --for nginx > conf",
      "paidia headers dist --base /p/ --host nginx > conf",
    ],
  ],
  "sed -i '/paidia headers/s/--for json/--json/'": [
    ["paidia headers dist --base /p/ --for json", "paidia headers dist --base /p/ --json"],
  ],
  'sed -i \'s#"paidia": "#"@paidia/core": "#\' package.json': [
    ['"paidia": "file:.paidia-core",', '"@paidia/core": "file:.paidia-core",'],
  ],
  "sed -i 's/\\bINPUT_TEXT_MAX\\b/MAX_INPUT_TEXT_LENGTH/g'": [
    ["text.length > INPUT_TEXT_MAX", "text.length > MAX_INPUT_TEXT_LENGTH"],
    ["MY_INPUT_TEXT_MAX", "MY_INPUT_TEXT_MAX"],
  ],
  "sed -i 's/\\bINPUT_PROMPT_MAX\\b/MAX_INPUT_PROMPT_LENGTH/g'": [
    ["prompt.slice(-INPUT_PROMPT_MAX)", "prompt.slice(-MAX_INPUT_PROMPT_LENGTH)"],
  ],
  "sed -i 's/\\bVENDOR_KIND_MAX\\b/MAX_VENDOR_KIND_LENGTH/g'": [
    ["import { VENDOR_KIND, VENDOR_KIND_MAX }", "import { VENDOR_KIND, MAX_VENDOR_KIND_LENGTH }"],
  ],
  "s/\\bMETHODS\\.\\([A-Za-z]*\\)/METHOD.\\1.name/g": [
    ["client.notify(METHODS.release, {})", "client.notify(METHOD.release.name, {})"],
  ],
  "s/::part(run):disabled/:state(running)::part(run)/g": [
    [
      "paidia-playground::part(run):disabled { opacity: 0.5; }",
      "paidia-playground:state(running)::part(run) { opacity: 0.5; }",
    ],
  ],
};

/** The two rewrites in code blocks, by their first line. */
const BLOCKS: Record<string, readonly (readonly [string, string])[]> = {
  "sed -i -E -e 's#github": [
    [
      'inputs.playgrounds.url = "github:playgroundkit/code-playgrounds";',
      'inputs.paidia.url = "github:paidia-dev/paidia";',
    ],
    ['<code-playground language="python">', '<paidia-playground language="python">'],
    [
      'import { CodePlaygroundOutput } from "code-playgrounds/core";',
      'import { PaidiaOutput } from "paidia/core";',
    ],
    ["playgrounds check result", "paidia check result"],
    ["services.playgrounds-remote.enable = true;", "services.paidia-remote.enable = true;"],
  ],
  "sed -i -e 's#\"paidia/protocol": [
    ['import { serve } from "paidia/worker";', 'import { serve } from "@paidia/worker";'],
    [
      'import type { Item } from "paidia/protocol/outputs";',
      'import type { Item } from "@paidia/protocol/outputs";',
    ],
  ],
};

function samplesOf(command: string) {
  const flat = command.replace(/\s+/g, " ");
  const block = Object.keys(BLOCKS).find((k) => flat.startsWith(k));
  return block === undefined ? SAMPLES[command] : BLOCKS[block];
}

function sed(args: string[], input: string): string {
  const r = spawnSync("sed", args, { input: `${input}\n`, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`sed ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.replace(/\n$/, "");
}

describe("docs/migrating.md's sed lines", () => {
  const found = seds();

  it("are all here, and nothing here is not on the page", () => {
    expect(found.length).toBeGreaterThan(50);
    expect(found.filter((s) => samplesOf(s.command) === undefined).map((s) => s.command)).toEqual(
      [],
    );
    const printed = new Set(found.map((s) => s.command));
    expect(Object.keys(SAMPLES).filter((k) => !printed.has(k))).toEqual([]);
  });

  it.each(found.map((s) => [s.command, s] as const))("%s", (_, { args, command }) => {
    for (const [before, after] of samplesOf(command) ?? []) expect(sed(args, before)).toBe(after);
  });
});
