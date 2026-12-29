// What a site's code may write about features, against the packed package's public entry only
// (docs/plan.md D117, D137): every feature the core loads has its API typed for `feature(name)`,
// a site's feature is `install(host)` with the host alone, and the core's port reaches no type a
// site sees. Compiled by the type check, never run.
import {
  createModel,
  createPlayground,
  type DiffApi,
  type Feature,
  type FeatureApis,
  type FeatureHost,
  type SessionApi,
} from "@paidia/core";
import type { Control } from "@paidia/core/controls";

declare module "@paidia/core" {
  interface FeatureSlices {
    "acme.points": { points: number };
  }
}

/** A site's control reads its own feature's keys, and what the page's tests came to. */
export const submit: Control = {
  name: "acme.submit",
  state: ({ ext, checks }) => {
    const points: number = ext?.["acme.points"]?.points ?? 0;
    const passed: boolean = checks?.ok === true;
    return { label: `Submit for ${points}`, disabled: !passed };
  },
};

/** Every feature of the core's table: a name missing here or added there fails to compile. */
const NAMES: Record<keyof FeatureApis, true> = {
  abbreviations: true,
  argv: true,
  autorun: true,
  canvas: true,
  cells: true,
  checks: true,
  degradations: true,
  diff: true,
  examples: true,
  follow: true,
  hints: true,
  input: true,
  "input-live": true,
  "linked-files": true,
  lsp: true,
  marks: true,
  notes: true,
  preload: true,
  remote: true,
  session: true,
  share: true,
  steps: true,
  storage: true,
};

export async function reach(): Promise<readonly string[]> {
  // The published types bring `Symbol.dispose`: this project's `lib` does not name it.
  using pg = createPlayground({ language: "toy" });
  const diff: DiffApi = await pg.feature("diff");
  const session: SessionApi = await pg.feature("session");
  await Promise.all(Object.keys(NAMES).map((name) => pg.feature(name as keyof FeatureApis)));

  const model = createModel({ language: "toy" });
  const own: Feature<number> = { name: "acme.count", install: (_host: FeatureHost) => 1 };
  const count: number = model.use(own);
  // A site's feature takes the host alone: nothing hands it a second argument.
  // @ts-expect-error `install` has one parameter.
  model.use({ name: "acme.two", install: (_host: FeatureHost, _core: unknown) => 1 });
  return [typeof diff, typeof session, String(count)];
}
