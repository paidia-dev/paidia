/**
 * Prints `docs/modules.md` (docs/plan.md D108) from `packages/element/modules.ts`:
 * every module a page can download, what declares it, when it loads, what it needs, its
 * budget and what it may reach; then the tested configurations with theirs.
 */
import {
  CONFIGURATIONS,
  type Configuration,
  MODULES,
  type ModuleSpec,
} from "../../element/modules.ts";

const kB = (bytes: number) => `${(bytes / 1000).toFixed(1)} kB`;
const cell = (text: string) => text.replace(/\|/g, "\\|");
const list = (items: readonly string[]) => (items.length > 0 ? items.join(", ") : "–");

export function modulesMarkdown(): string {
  const modules = Object.entries(MODULES as Record<string, ModuleSpec>);
  const configurations = Object.entries(CONFIGURATIONS as Record<string, Configuration>);
  return [
    "# Modules",
    "",
    "What a page can download, module by module, generated from `packages/element/modules.ts`",
    "(do not edit it by hand: `node packages/adapters/gen/write.ts --write`). A page downloads",
    "a module only when something declares it, and only when its phase comes. Why and how:",
    "[`docs/plan.md`](plan.md) D107, D108.",
    "",
    "## Every module",
    "",
    "**Size** is a ceiling, brotli: what the module adds to the modules it needs.",
    "`node packages/element/sizes.ts <element-dir>` prints what each measures;",
    "`checks.element-size` holds each within its ceiling.",
    "",
    "| Module | Holds | Declared by | Loads | Needs | Size | Reach |",
    "|---|---|---|---|---|---|---|",
    ...modules.map(
      ([name, m]) =>
        `| \`${name}\` | ${cell(m.holds)} | ${cell(list(m.by))} | ${m.loads} | ${list(m.needs.map((n) => `\`${n}\``))} | ${kB(m.budget)} | ${m.reach} |`,
    ),
    "",
    "**Loads:** `parse` with the page's script; `near` when its element comes within one",
    "viewport of the visible area; `mount` when the view draws; `edit` when the editor is",
    "made; `active` on Run or Activate; `item` with the first item of its kind; `use` on",
    "the first call or press that needs it.",
    "",
    "**Reach:** `kernel` touches frames, ports, settings or markup; `page` the public model",
    "only; `data` is a sheet.",
    "",
    "## Tested configurations",
    "",
    "Each runs in Chromium, Firefox and WebKit (`tests/configurations.spec.ts`,",
    "`checks.configurations`): it works, the files it fetches in each phase equal",
    "`tests/golden/configurations/<name>.json`, the code's box does not move, and its",
    "script is within the ceiling below (brotli, every phase).",
    "",
    "| Configuration | Page | Script | Also asserts |",
    "|---|---|---|---|",
    ...configurations.map(
      ([name, c]) =>
        `| \`${name}\` | ${cell(c.page)} | ${kB(c.budget)}${c.parse === undefined ? "" : `, ${kB(c.parse)} before a playground is near`} | ${c.asserts === "" ? "–" : cell(c.asserts)} |`,
    ),
    "",
  ].join("\n");
}
