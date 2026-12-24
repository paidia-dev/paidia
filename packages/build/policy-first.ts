/**
 * The policy of a page on a host that sends no headers (docs/plan.md D75, D214): a
 * `<meta http-equiv="Content-Security-Policy">`, which governs only what follows it. A generator may
 * write it further down (Astro writes it at the end of the `<head>`), and `verify` refuses the page.
 *
 * What is moved is a whole element that a browser reads as a policy, or as the page's encoding, in the
 * head (./head.ts, which `verify` judges by too), from the place where the parser found it: never a piece
 * of text that looks like one.
 */
import { isUtf8 } from "node:buffer";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { headOf } from "./head.ts";
import { parse, Unreadable } from "./html.ts";
import { holdsPlayground } from "./verify.ts";

/**
 * The page with its meta policies first in the head, each element as it was and in its order; before them
 * only the `<meta>` that names the encoding, which a browser looks for in the first 1024 bytes and which
 * comes along if it stood further down. A page whose policy is first already, and one with no policy,
 * stays as it is. One that is not read (./html.ts) is an error.
 */
export function policyFirst(html: string): string {
  const { policies, encoding, first } = headOf(parse(html));
  if (first === undefined || policies.length === 0 || policies[0] === first) return html;
  const start = first.outer.from;
  const moved = encoding && encoding.outer.from > start ? [encoding, ...policies] : policies;
  let front = "";
  for (const { outer } of moved) front += html.slice(outer.from, outer.to);
  let rest = "";
  let at = start;
  for (const { outer } of moved.toSorted((a, b) => a.outer.from - b.outer.from)) {
    rest += html.slice(at, outer.from);
    at = outer.to;
  }
  return html.slice(0, start) + front + rest + html.slice(at);
}

/** What `policiesFirst` did, by the pages' paths below the site. */
export interface PoliciesFirst {
  /** The pages whose policy it moved. */
  moved: string[];
  /** Those whose policy is not first and stays there, since the page is not UTF-8. */
  notUtf8: string[];
}

/**
 * `policyFirst` for each page under `site` that holds a playground. A page in another encoding is left as
 * it is, since writing it as UTF-8 would lose its letters: the caller says so, and `verify` fails it. A
 * page that is not read ends it, with an error that names the page.
 */
export async function policiesFirst(site: string): Promise<PoliciesFirst> {
  const done: PoliciesFirst = { moved: [], notUtf8: [] };
  for (const entry of await readdir(site, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".html")) continue;
    const file = join(entry.parentPath, entry.name);
    const bytes = await readFile(file);
    const html = bytes.toString("utf8");
    const page = relative(site, file);
    let moved = html;
    try {
      if (holdsPlayground(html)) moved = policyFirst(html);
    } catch (error) {
      throw error instanceof Unreadable ? new Error(`${page} ${error.message}`) : error;
    }
    if (moved === html) continue;
    if (isUtf8(bytes)) {
      await writeFile(file, moved);
      done.moved.push(page);
    } else done.notUtf8.push(page);
  }
  return done;
}
