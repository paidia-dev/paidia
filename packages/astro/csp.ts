/**
 * What a page with playgrounds needs of Astro's own policy (`security.csp`), added to the site's
 * (docs/plan.md D214): the sources `headers.json` lists for pages, which `verify` asks for. They are the
 * site's own origin, `blob:` for images, and the origins that the directory was built to connect to
 * (`connectSrc`), if any; a list of `sources` is never replaced, and no other directive changes.
 */
import { mergeCsp } from "@paidia/core/headers";

type Kind = "default" | "element" | "attribute";
/** Astro's `security.csp` where it is an object, as far as the integration reads it. */
export interface AstroCsp {
  directives?: string[];
  scriptDirective?: { resources?: (string | { resource: string; kind: Kind })[] };
}

/** The directives of a policy, each with its sources, by name. */
const directivesOf = (policy: readonly string[]) =>
  new Map(policy.map((one) => [one.split(/\s/, 1)[0] as string, one]));

/**
 * `csp` with the sources of `page`, and what was added, for the log: `frame-src 'self'`. Astro writes
 * `script-src` from lists of its own, with `'self'` where they are empty.
 */
export function withPageSources(
  csp: AstroCsp,
  page: Record<string, string[]>,
): { directives: string[]; resources: { resource: string; kind: Kind }[]; added: string[] } {
  const { "script-src": script = [], ...others } = page;
  const given = csp.directives ?? [];
  const directives = mergeCsp(given.join("; "), others).split("; ").filter(Boolean);
  const before = directivesOf(mergeCsp(given.join("; "), {}).split("; "));
  const added = [...directivesOf(directives)].flatMap(([name, one]) =>
    before.get(name) === one ? [] : [one],
  );
  const written = (csp.scriptDirective?.resources ?? []).map((one) =>
    typeof one === "string" ? { resource: one, kind: "default" as const } : one,
  );
  const resources = (["default", "element"] as const).flatMap((kind) => {
    const own = written.filter((one) => one.kind === kind).map(({ resource }) => resource);
    return own.length === 0
      ? []
      : script.filter((source) => !own.includes(source)).map((resource) => ({ resource, kind }));
  });
  for (const { resource, kind } of resources)
    added.push(`script-src${kind === "element" ? "-elem" : ""} ${resource}`);
  return { directives, resources, added };
}
