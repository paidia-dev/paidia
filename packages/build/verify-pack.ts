/**
 * The check of a finished pack (docs/plan.md D251), which `paidia verify` (./cli.ts) runs where it is given one: the
 * folder that `paidia pack` wrote, a site of pages that load it, or one HTML file.
 *
 * - The folder: each file is there and as it was written (`files.json`).
 * - A page: what keeps its playgrounds from running where it is opened as a file, though they may run on the
 *   server of whoever wrote it. The pack's script is a classic one, and before it stands no module script and no
 *   import map; no module script is a file of its own, which no browser reads from a disk; no script and no sheet is on
 *   another host, at an address that starts at the root, or missing; and no policy of the page limits its scripts.
 *   An import map of the page's own is a warning: not every browser takes a second one.
 *
 * The site's other files are not looked at: a pack needs none of them.
 */
import { readFile, stat } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import type { Finding } from "../protocol/finding.ts";
import { changesSince, FILES, filesIn, PACK } from "./built-files.ts";
import { count, some } from "./count.ts";
import { headOf, policyOf } from "./head.ts";
import { type ElementNode, parse, Unreadable } from "./html.ts";
import {
  ENTRIES,
  folderScripts,
  importsOf,
  isAddress,
  loadedBy,
  loadingIn,
  PACK_MARK,
  pathOf,
  typeOf,
} from "./pack-page.ts";
import { holdsPlayground, parsePolicy } from "./verify.ts";

/** The directives of a policy that would stop a pack's scripts, or the frame that has the page's policy too. */
const LIMITS = [
  "default-src",
  "script-src",
  "script-src-elem",
  "worker-src",
  "child-src",
  "require-trusted-types-for",
];

const isThere = (path: string): Promise<boolean> =>
  stat(path).then(
    (found) => found.isFile(),
    () => false,
  );

/** Whether each file of the pack in `folder` is as it was written. */
async function folderFinding(folder: string): Promise<Finding> {
  const check = `pack ${folder}`;
  const since = await changesSince(folder);
  if (since === undefined) return { check, ok: false, message: `it has no ${FILES}` };
  const { written, missing, changed, added, headers } = since;
  const problems = Object.entries({ missing, "changed since": changed })
    .filter(([, paths]) => paths.length > 0)
    .map(([what, paths]) => `${what}: ${some(paths)}`);
  if (problems.length > 0) return { check, ok: false, message: problems.join("; ") };
  const others = [...added, ...headers];
  return others.length > 0
    ? { check, ok: true, warning: true, message: `no pack wrote ${some(others)}` }
    : { check, ok: true, message: `${count(written.size, "file")}, each as it was written` };
}

/** What is wrong with the address of a script or a sheet, for a page that is opened as `file`. */
async function addressProblem(address: string, file: string): Promise<string | undefined> {
  if (/^(?:[a-z][a-z\d+.-]*:|[\\/]{2})/i.test(address))
    return `loads ${address}, which is not there without a network: keep a copy beside the page`;
  if (/^[\\/]/.test(address))
    return `loads ${address}, which a page on a disk looks for at the disk's root: write the address from the page on, such as ../${address.slice(1)}`;
  const path = pathOf(address);
  return (await isThere(join(dirname(file), path)))
    ? undefined
    : `loads ${address}, which is not there`;
}

/** What is wrong with the imports of a page's modules, whose import `maps` are given as text. */
function importProblems(elements: readonly ElementNode[], maps: string): string[] {
  const held = Object.keys(ENTRIES).map((name) => `@paidia/core${name.slice(1)}`);
  return [...new Set(elements.flatMap(importsOf))].flatMap((name) => {
    if (/^(?:data|blob):/i.test(name)) return [];
    if (isAddress(name))
      return [
        `imports ${name}, which no browser reads from a disk: write it into the page's module, or bundle both as a classic script`,
      ];
    // A map may also name a package with all that is in it: `"solid-js/"`.
    const names = [name, ...[...name.matchAll(/\//g)].map(({ index }) => name.slice(0, index + 1))];
    if (held.includes(name) || names.some((one) => maps.includes(`"${one}"`))) return [];
    return [
      name.startsWith("@paidia/")
        ? `imports ${name}, which is not in the pack: it has ${held.join(", ")}`
        : `imports ${name}, a name that nothing on the page explains: bundle it into the page's module, or take the pack as a module for your bundler (--module)`,
    ];
  });
}

/** What is said of a page, each a sentence that goes on after its name. */
interface Judged {
  /** What keeps its playgrounds from running. */
  problems: string[];
  /** What may, in some browsers. */
  warnings: string[];
}

async function judge(file: string, html: string): Promise<Judged> {
  const page = parse(html);
  const elements = loadingIn(page);
  const inside = elements.filter(
    (element) =>
      element.tag === "script" &&
      html.slice(element.from, element.to).trimStart().startsWith(PACK_MARK),
  );
  const packs = [...folderScripts(elements).map(({ script }) => script), ...inside];
  const [pack] = packs;
  if (pack === undefined)
    return {
      problems: [
        'loads no pack: write <script src="…/pack.js"></script> in its head, before every module script',
      ],
      warnings: [],
    };
  const problems: string[] = [];
  if (packs.length > 1) problems.push("loads more than one pack: only the first counts");
  if (typeOf(pack) === "module")
    problems.push('loads the pack as a module: leave out type="module"');
  if (["async", "defer"].some((name) => pack.attributes.has(name)))
    problems.push(
      "loads the pack late, when its modules have looked for it: leave out async and defer",
    );
  const early = elements
    .slice(0, elements.indexOf(pack))
    .some((element) =>
      element.tag === "script"
        ? ["module", "importmap"].includes(typeOf(element) ?? "")
        : /(?:^|\s)modulepreload(?:\s|$)/i.test(element.attributes.get("rel")?.text ?? ""),
    );
  if (early)
    problems.push(
      "has a module script, a modulepreload or an import map before the pack: put the pack first",
    );
  for (const element of elements) {
    const address = loadedBy(element);
    if (address === undefined || !["script", "link"].includes(element.tag)) continue;
    if (element.tag === "script" && typeOf(element) === "module") {
      problems.push(
        `loads the module ${address}, which no browser reads from a disk: write the module in the page, or bundle it as a classic script`,
      );
      continue;
    }
    const problem = await addressProblem(address, file);
    if (problem !== undefined) problems.push(problem);
  }
  const maps = elements.filter((one) => one.tag === "script" && typeOf(one) === "importmap");
  const mapped = maps.map(({ from, to }) => html.slice(from, to)).join("\n");
  problems.push(...importProblems(elements, mapped));
  const limits = headOf(page)
    .policies.flatMap((meta) => [...parsePolicy(policyOf(meta) ?? "").keys()])
    .filter((directive) => LIMITS.includes(directive));
  if (limits.length > 0)
    problems.push(
      `has a policy with ${some([...new Set(limits)])}, which stops the pack's scripts: leave it out`,
    );
  // One before the pack is a problem already.
  const second = maps.length > 0 && !early;
  return {
    problems,
    warnings: second
      ? [
          "has an import map beside the pack's: browsers before Chrome 133, Safari 18.4 and Firefox 162 leave it out",
        ]
      : [],
  };
}

async function pageFindings(file: string, check: string, html: string): Promise<Finding[]> {
  let judged: Judged;
  try {
    judged = await judge(file, html);
  } catch (error) {
    if (!(error instanceof Unreadable)) throw error;
    judged = { problems: [error.message], warnings: [] };
  }
  const findings: Finding[] = [
    ...judged.problems.map((message) => ({ check, ok: false, message })),
    ...judged.warnings.map((message) => ({ check, ok: true, warning: true, message })),
  ];
  return findings.length === 0 ? [{ check, ok: true }] : findings;
}

/**
 * The findings on the pack at `path`: a folder, an HTML file with the folder that it loads, or with `base` a site
 * whose folder is there, with each page that shows a playground. Undefined where there is none.
 */
export async function verifyPack(path: string, base?: string): Promise<Finding[] | undefined> {
  if (base === undefined && path.endsWith(".html") && (await isThere(path))) {
    const html = await readFile(path, "utf8");
    const findings = await pageFindings(path, `page ${path}`, html);
    if (findings.some(({ ok }) => !ok)) return findings;
    const [beside] = folderScripts(loadingIn(parse(html)));
    if (beside === undefined) return findings;
    return [...findings, await folderFinding(join(dirname(path), beside.folder))];
  }
  const folder = join(path, base ?? "");
  if (!(await PACK.wrote(folder, []))) return undefined;
  const findings = [await folderFinding(folder)];
  if (base === undefined) return findings;
  const own = `${relative(resolve(path), resolve(folder)).split(sep).join("/")}/`;
  let pages = 0;
  for (const name of await filesIn(path)) {
    if (!name.endsWith(".html") || name.startsWith(own)) continue;
    const file = join(path, name);
    const html = await readFile(file, "utf8");
    if (!holdsPlayground(html)) continue;
    pages++;
    findings.push(...(await pageFindings(file, `page ${name}`, html)));
  }
  if (pages === 0)
    findings.push({
      check: "pages",
      ok: true,
      warning: true,
      message: "none shows a playground in its HTML, so none was checked",
    });
  return findings;
}
