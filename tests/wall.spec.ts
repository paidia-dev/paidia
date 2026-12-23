/**
 * The kernel's wall in real browsers (docs/plan.md D111, D137, D140): after a run in a real
 * frame, no `MessagePort`, `HTMLIFrameElement` or window is reachable through properties and
 * getters from a connection, a model, an element's `playground`, the host a site's feature gets,
 * the API of any feature, a region's context, the features an item view reaches (D152) or what a
 * site's handler of a run's request is given (D97); and from all but the connection, nothing of the kernel's: no connection, no `sync`,
 * `allowRemote`, `autorun`, admission or the core's port.
 */
import { expect, test } from "@playwright/test";
import { FRAMEWORKS, FULL, openPage } from "./sites.ts";

/**
 * Everything of the wall reachable from each root, by path. Runs in the page, so it holds all it
 * uses. Closures are out of reach, as for any script. Each root is walked whole, whatever another
 * root reached. The page's own DOM nodes and the view of a model's editor (CodeMirror's, which the
 * page made) are checked, not entered: they lead to the page's window by design.
 */
function walk(given: { roots: Record<string, unknown> }): string[] {
  /** Keys of the kernel's that only a connection has (D105, D111, D123). */
  const kernel = new Set(["sync", "allowRemote", "autorun", "admission"]);
  const found: string[] = [];
  let seen = new WeakSet<object>();
  const visit = (value: unknown, path: string, depth: number, walled: boolean): void => {
    if (value === null || (typeof value !== "object" && typeof value !== "function")) return;
    if (seen.has(value)) return;
    seen.add(value);
    let tag: string;
    try {
      tag = Object.prototype.toString.call(value);
    } catch {
      found.push(`${path}: a cross-origin object`);
      return;
    }
    if (value instanceof MessagePort || tag === "[object MessagePort]")
      return void found.push(`${path}: MessagePort`);
    if (value instanceof HTMLIFrameElement || tag === "[object HTMLIFrameElement]")
      return void found.push(`${path}: HTMLIFrameElement`);
    if (value === window || tag === "[object Window]") return void found.push(`${path}: Window`);
    if (value instanceof Node || depth > 12 || /\.editor\.view$/.test(path)) return;
    if (value instanceof Map)
      for (const [k, v] of value) {
        visit(k, `${path}.key`, depth + 1, walled);
        visit(v, `${path}[${String(k)}]`, depth + 1, walled);
      }
    if (value instanceof Set) for (const v of value) visit(v, `${path}.item`, depth + 1, walled);
    const keys = new Set<string | symbol>();
    for (
      let o: object | null = value;
      o && o !== Object.prototype && o !== Function.prototype && o !== EventTarget.prototype;
      o = Object.getPrototypeOf(o) as object | null
    )
      for (const key of Reflect.ownKeys(o)) keys.add(key);
    if (walled && keys.has("admission") && keys.has("sync")) found.push(`${path}: Connection`);
    // The core's port: only the core's own features get it (D137).
    if (walled && keys.has("source") && keys.has("loadStored") && keys.has("fallback"))
      found.push(`${path}: CorePort`);
    for (const key of keys) {
      if (key === "constructor" || key === "caller" || key === "arguments") continue;
      if (walled && typeof key === "string" && kernel.has(key)) found.push(`${path}.${key}`);
      let next: unknown;
      try {
        next = (value as Record<string | symbol, unknown>)[key];
      } catch {
        continue;
      }
      visit(next, `${path}.${String(key)}`, depth + 1, walled);
    }
  };
  for (const [name, root] of Object.entries(given.roots)) {
    seen = new WeakSet<object>();
    visit(root, name, 0, name !== "connection");
  }
  return found;
}

test("a connection, a model, a feature's host, every feature's API, a region's context, an item view's features and a run's request's context reach nothing of the wall", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // The asking package's first variant needs JSPI, which belongs to its runtime; the protocol is what is tested.
  await page.addInitScript(() => {
    if (typeof (WebAssembly as unknown as { Suspending?: unknown }).Suspending !== "function")
      Object.defineProperty(WebAssembly, "Suspending", { value: () => {}, configurable: true });
  });
  await openPage(page, `${FULL}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  const wall = await page.evaluateHandle(() => window.harness.wall("echo", 'echo "wall"'));
  const found = await wall.evaluate(walk);
  const { produced, ran, asked, context, roots, viewed } = await wall.evaluate((w) => ({
    produced: w.produced,
    ran: w.ran,
    asked: w.asked,
    context: w.context,
    roots: Object.keys(w.roots),
    viewed: w.viewed,
  }));
  await wall.evaluate((w) => w.close());
  expect({ found, produced, ran, asked }).toEqual({
    found: [],
    produced: "ok",
    ran: "ok",
    asked: "ok",
  });
  // An item view reaches each built-in feature's API, and only a frozen API (D152).
  expect(viewed.length).toBeGreaterThan(1);
  expect(viewed.filter(([, frozen]) => !frozen)).toEqual([]);
  // A site's frozen API too; its API that is not frozen, never.
  expect(viewed.map(([name]) => name)).toContain("acme.frozen");
  expect(viewed.map(([name]) => name)).not.toContain("acme.open");
  // A site's handler of a request for a line learns these four, frozen, and never the press (D97).
  expect(context).toEqual({ keys: ["kind", "output", "run", "signal"], frozen: true });
  // The walk went through the host, each row of the core's table, a region's context and a handler's.
  expect(roots).toEqual(
    expect.arrayContaining([
      "host",
      "feature(lsp)",
      "feature(storage)",
      "feature(input-live)",
      "region",
      "item(feature)",
      "serve(input)",
    ]),
  );
});

test("an element's playground and a site's feature on it reach nothing of the wall", {
  tag: "@cross-browser",
}, async ({ page }) => {
  test.skip(!process.env["E2E_FRAMEWORKS"], "no wrapper site (E2E_FRAMEWORKS)");
  await openPage(page, `${FRAMEWORKS}/ext/`);
  await expect(page.locator("html")).toHaveAttribute("data-ready", "");
  await page.locator("paidia-control[for=marked] button").click();
  await expect(page.locator("paidia-output[for=marked] .acme-item")).toHaveCount(1);
  const roots = await page.locator("paidia-playground#marked").evaluateHandle(async (el) => {
    type Model = { feature(name: string): Promise<unknown> };
    const model = (el as unknown as { playground: Model }).playground;
    return { roots: { element: model, "feature(acme.mark)": await model.feature("acme.mark") } };
  });
  expect(await roots.evaluate(walk)).toEqual([]);
});
