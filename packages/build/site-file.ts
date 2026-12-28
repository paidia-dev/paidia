/**
 * The JSON file of a whole site that holds its header rules on Vercel and on Firebase Hosting (`SITE_FILES`,
 * docs/plan.md D254): a playgrounds directory's rules joined into it, and the file read as its host reads it.
 *
 *   joinRules(site, text, rules)   the file with the directory's rules last in its list
 *   readSiteFile(site)             the file on the disk, joined
 *   joinInto(site)                 the same, written (`paidia headers --into`)
 *   readRules(host, settings)      its rules for `header-readings.ts`, and those that cannot be read surely
 *   siteFileFindings(file)         whether it holds what the build gives (`verify`, the Vite plugin)
 *
 * **The join** changes the file's value and writes it as npm and the hosts' own tools write such a file: in its
 * indentation, with its line breaks. One whose value stays the same is not written, so a second run leaves every byte,
 * also where a formatter changed the file in between. A file that is no JSON is left alone: the Firebase CLI reads
 * comments too, and a file written anew would lose them.
 */
import { chmod, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  headerBase,
  type HeadersData,
  type RenderOptions,
  rulesFor,
  SITE_FILES,
  type SiteFileHost,
  type SiteRule,
  siteRules,
} from "../headers/index.ts";
import type { Finding } from "../protocol/finding.ts";
import { count } from "./count.ts";
import type { ReadRule } from "./header-readings.ts";

/** A playgrounds directory of a built site, and the site's file that is to hold its rules. */
export interface InSite {
  host: SiteFileHost;
  /** Default: its usual name (`SITE_FILES`), in the working directory. */
  file?: string | undefined;
  dir: string;
  data: HeadersData;
  render: RenderOptions;
}

type Settings = Readonly<Record<string, unknown>>;

export interface Joined {
  text: string;
  /**
   * What each site that holds the directory is served with, as `text` has it: `vercel.json` itself, or an entry of
   * Firebase's `hosting`, with its name where there are several.
   */
  sites: { name?: string; settings: Settings }[];
}

/** The site's file as it is, and joined with the directory's rules, or why it cannot be. */
export interface SiteFile extends InSite {
  file: string;
  /** Undefined where there is no such file. */
  text: string | undefined;
  rules: SiteRule[];
  joined?: Joined;
  problem?: string;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
const isObject = (value: unknown): value is Settings =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const objectsIn = (value: unknown): Settings[] =>
  Array.isArray(value) ? value.filter(isObject) : [];

// ---- The join ---------------------------------------------------------------------------------

/**
 * Whether an entry is an earlier run's. No mark can say so: JSON has no comments, and Vercel refuses a name that it does
 * not know. So it is known by what it is: it is for a path that the build writes a rule for, has no condition, and sets
 * each header that all rules of the build set and none that no rule does. An entry to which somebody added a header is
 * the site's own and stays. If the build stops setting a header, name it here, or the entries that have it stay too.
 */
function ownBy(host: SiteFileHost, base: string, rules: readonly SiteRule[]) {
  // The build may have written other frames before, and the embed's page.
  const [frames = "", ...embed] = ["frame/", "embed/*"]
    .flatMap((path) => siteRules(host, [{ pattern: `${base}${path}`, detach: [], set: {} }]))
    .map(({ source }) => source);
  const sources = new Set([...embed, ...rules.map(({ source }) => source)]);
  const names: unknown[][] = rules.map(({ headers }) => headers.map(({ key }) => key));
  const some = new Set(names.flat());
  const all = [...some].filter((name) => names.every((one) => one.includes(name)));
  return (entry: unknown): boolean => {
    if (!isObject(entry) || Object.keys(entry).length !== 2) return false;
    const { source, headers } = entry;
    if (typeof source !== "string" || !Array.isArray(headers)) return false;
    if (!sources.has(source) && !source.startsWith(frames)) return false;
    const sets = headers.map((header) => (isObject(header) ? header["key"] : undefined));
    return all.every((name) => sets.includes(name)) && sets.every((name) => some.has(name));
  };
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(
      `it is no JSON (${messageOf(error)}), or has comments, which a join would lose`,
    );
  }
}

/**
 * The site's file with the directory's `rules` last in its list of headers, in place of those of an earlier run; a new
 * one for no text. Of several Firebase sites each that has the directory in its folder gets them, and one that stands
 * alone is meant. It throws where it finds no list to join them into.
 */
export function joinRules(
  { host, file = SITE_FILES[host], dir, render }: Omit<InSite, "data">,
  text: string | undefined,
  rules: readonly SiteRule[],
): Joined {
  const root = text === undefined ? {} : parsed(text);
  if (!isObject(root)) throw new Error("it holds no object");
  const { hosting = {} } = root;
  const all: unknown[] = host === "vercel" ? [root] : Array.isArray(hosting) ? hosting : [hosting];
  if (all.length === 0 || !all.every(isObject))
    throw new Error('its "hosting" is neither the settings of a site nor a list of them');
  const nameOf = ({ site, target }: Settings, i: number) =>
    String(site ?? target ?? `hosting[${i}]`);
  const holds = ({ public: folder }: Settings) =>
    all.length === 1 ||
    (typeof folder === "string" &&
      `${resolve(dir)}${sep}`.startsWith(`${resolve(dirname(file), folder)}${sep}`));
  const isOwn = ownBy(host, headerBase(render.base), rules);
  const sites: Joined["sites"] = [];
  const next = all.map((site, i) => {
    if (!holds(site)) return site;
    const { headers = [] } = site;
    if (!Array.isArray(headers)) throw new Error('its "headers" is no list');
    const settings = { ...site, headers: [...headers.filter((one) => !isOwn(one)), ...rules] };
    sites.push({ ...(all.length > 1 ? { name: nameOf(site, i) } : {}), settings });
    return settings;
  });
  if (sites.length === 0) {
    const folders = all.map((site, i) => `${nameOf(site, i)} (${site["public"] ?? "no folder"})`);
    throw new Error(
      `no site of "hosting" has ${dir} in its "public" folder: ${folders.join(", ")}. Name the directory where it lies in the built site`,
    );
  }
  const [first = {}] = next;
  const value =
    host === "vercel" ? first : { ...root, hosting: Array.isArray(hosting) ? next : first };
  if (text !== undefined && isDeepStrictEqual(value, root)) return { text, sites };
  const indent = /\n([ \t]+)\S/.exec(text ?? "")?.[1] ?? "  ";
  const end = text === undefined || text.endsWith("\n") ? "\n" : "";
  const written = JSON.stringify(value, null, indent) + end;
  return { text: text?.includes("\r\n") ? written.replaceAll("\n", "\r\n") : written, sites };
}

/** The command that joins the rules into the file `into`, or without one prints them. */
function commandOf({ host, dir, render }: InSite, into?: string): string {
  const { base, threads, ...others } = render;
  const options = { base, host, ...others, threads: threads === "off" ? threads : undefined, into };
  const words = Object.entries(options).flatMap(([name, value]) =>
    value === undefined
      ? []
      : [`--${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`, value],
  );
  return ["paidia", "headers", dir, ...words]
    .map((word) => (/^[\w./:@%+-]+$/.test(word) ? word : `"${word}"`))
    .join(" ");
}

/** Reads the site's file, and what it is once the directory's rules are in it. */
export async function readSiteFile(site: InSite): Promise<SiteFile> {
  const { host, data, render, file = SITE_FILES[host] } = site;
  const read = { ...site, file, rules: siteRules(host, rulesFor(data, render)) };
  let text: string | undefined;
  try {
    text = await readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    });
    return { ...read, text, joined: joinRules(read, text, read.rules) };
  } catch (error) {
    const problem = `${messageOf(error)}. Put in by hand what ${commandOf(site)} prints`;
    return { ...read, text, problem };
  }
}

/** Joins the rules into the site's file, unless it holds them: a new file beside it, then renamed. */
export async function joinInto(
  site: InSite,
): Promise<SiteFile & { joined: Joined; did: "started" | "changed" | "kept" }> {
  const read = await readSiteFile(site);
  const { file, text, joined, problem } = read;
  if (joined === undefined) throw new Error(`${file}: ${problem}`);
  if (joined.text === text) return { ...read, joined, did: "kept" };
  // A link stays one, and the file its mode.
  const target = text === undefined ? file : await realpath(file);
  const beside = `${target}.${process.pid}.tmp`;
  try {
    await writeFile(beside, joined.text, { flag: "wx" });
    if (text !== undefined) await chmod(beside, (await stat(target)).mode);
    await rename(beside, target);
  } catch (error) {
    await rm(beside, { force: true });
    throw error;
  }
  return { ...read, joined, did: text === undefined ? "started" : "changed" };
}

// ---- The rules as the host reads them ----------------------------------------------------------

const escaped = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");

/**
 * A `source` of Vercel as an expression, which compiles it with path-to-regexp 6, strict and case-sensitive:
 * characters, those after a `\`, `(.*)`, and a segment that begins with `:name` or is `:name*`.
 */
function vercelPaths(source: string): RegExp | undefined {
  const token = /\\(.)|\(\.\*\)(?![*+?])|\/:\w+(\*?)(?![\w*+?(])|[^\\(){}:*+?]/g;
  let read = 0;
  const paths = source.replace(token, (all: string, after?: string, many?: string) => {
    read += all.length;
    if (all === "(.*)") return ".*";
    if (all.startsWith("/:")) return many ? "(?:/[^/]+(?:/[^/]+)*)?" : "/[^/]+";
    return escaped(after ?? all);
  });
  return read === source.length ? new RegExp(`^${paths}$`) : undefined;
}

/** A segment that does not begin with a dot, which no wildcard of a glob takes. */
const VISIBLE = "(?!\\.)[^/]+";

/**
 * A glob of Firebase Hosting as an expression: characters, `*` in a segment, and `**` as a whole one. As minimatch
 * reads it, a path may end in a slash that the glob does not have.
 */
function globPaths(glob: string): RegExp | undefined {
  const segments = glob.replace(/^\//, "").split("/");
  const plain = /^(?!\.{1,2}$)(?:[^*?[\]{}()!|\\]|\*(?!\*))+$/;
  if (!segments.every((segment) => segment === "**" || plain.test(segment))) return undefined;
  const paths = segments.map((segment, i) => {
    const last = i === segments.length - 1;
    if (segment === "**") return last ? `/(?:${VISIBLE}(?:/${VISIBLE})*/?)?` : `(?:/${VISIBLE})*`;
    const start = segment.startsWith("*") ? "(?=[^./])" : "";
    const text = segment.split("*").map(escaped).join("[^/]*");
    return `/${start}${text}${last ? "/?" : ""}`;
  });
  return new RegExp(`^${paths.join("")}$`);
}

/** Firebase's `regex`, in RE2's syntax, found anywhere in the path; none where JavaScript does not take it. */
function regexPaths(regex: string): RegExp | undefined {
  try {
    return new RegExp(regex, "u");
  } catch {
    return undefined;
  }
}

/**
 * A site's rules in their order, for `readingsOf`, and those that cannot be read surely, since they have a condition or
 * paths in another form than those above. Each with the headers it sets, in lower case: of a name that stands twice in
 * one rule, the later value is sent.
 */
export function readRules(
  host: SiteFileHost,
  settings: Settings,
): { rules: ReadRule[]; unread: { rule: string; sets: string[] }[] } {
  const rules: ReadRule[] = [];
  const unread: { rule: string; sets: string[] }[] = [];
  for (const [i, entry] of objectsIn(settings["headers"]).entries()) {
    const { source, glob = source, regex, headers, ...condition } = entry;
    const pattern = String(glob ?? regex);
    const set = Object.fromEntries(
      objectsIn(headers).map(({ key, value }) => [String(key).toLowerCase(), String(value)]),
    );
    const read = host === "vercel" ? vercelPaths : glob === undefined ? regexPaths : globPaths;
    const paths = Object.keys(condition).length > 0 ? undefined : read(pattern);
    if (paths === undefined)
      unread.push({ rule: `headers[${i}], ${pattern}`, sets: Object.keys(set) });
    else rules.push({ pattern, paths, detach: [], set });
  }
  return { rules, unread };
}

/** The headers whose value on a page a check judges: a rule that cannot be read matters where it sets one. */
const JUDGED = [
  "content-security-policy",
  "cross-origin-embedder-policy",
  "cross-origin-opener-policy",
  "document-isolation-policy",
  "x-frame-options",
];

/**
 * Whether the site's file holds exactly the rules the build gives, which is that joining them changes nothing; and
 * what in it stands against them, or is not read here. With `live` the answers of the site say what is sent.
 */
export function siteFileFindings(read: SiteFile, live = false): Finding[] {
  const { host, file, text, data, render, rules, joined, problem } = read;
  const fail = (message: string): Finding => ({ check: file, ok: false, message });
  const warn = (message: string): Finding => ({ check: file, ok: true, warning: true, message });
  if (joined === undefined && live) return [warn(`was not read: ${problem}`)];
  if (joined === undefined)
    return [fail(`was not read: ${problem}. Then verify the live site: --online needs no file`)];
  const mend = `run ${commandOf(read, file)}, and commit the file`;
  if (text === undefined) return [fail(`there is no such file: ${mend}`)];
  const { base } = render;
  const findings: Finding[] = [];
  if (joined.text !== text)
    findings.push(fail(`does not hold the rules that headers.json gives for ${base}: ${mend}`));
  const embeds = data.rules.some(({ embed }) => embed);
  for (const { name, settings } of joined.sites) {
    const of = name === undefined ? "" : `${name} `;
    if (settings["trailingSlash"] === false && embeds)
      findings.push(
        fail(
          `${of}has "trailingSlash": false, which leads ${base}embed/ to ${base}embed, where the framed embed's page does not find its script: take the setting out, or build the directory without that page`,
        ),
      );
    if (live) continue;
    for (const { rule, sets } of readRules(host, settings).unread) {
      const judged = sets.filter((header) => JUDGED.includes(header));
      if (judged.length > 0)
        findings.push(
          warn(
            `${of}${rule} sets ${judged.join(", ")}, and is left out of what is judged below: it has a condition, or paths in a form that is not read here. --online reads what the live site sends`,
          ),
        );
    }
    if (host === "vercel" && "routes" in settings)
      findings.push(
        warn(
          "has `routes`, which come before `headers` and may end the search for one; they are not read here. --online reads what the live site sends",
        ),
      );
  }
  const [first, ...others] = joined.sites.map(({ settings: { cleanUrls, trailingSlash } }) =>
    [cleanUrls === true, trailingSlash].join(),
  );
  if (others.some((other) => other !== first))
    findings.push(
      warn(
        `its sites differ in cleanUrls or trailingSlash: the pages are judged at the paths of ${joined.sites[0]?.name}`,
      ),
    );
  if (findings.every(({ ok }) => ok))
    findings.push({
      check: file,
      ok: true,
      message: `holds the ${count(rules.length, "rule")} of the build, after the site's own`,
    });
  return findings;
}
