/**
 * A package directory's `index.json` never names the frame its code runs in (docs/plan.md D68,
 * D88, .claude/rules/sandbox.md). A content author's `base` attribute names a directory whose
 * index lists the echo package and names, as every frame document, a document of its own: an
 * absolute URL, a `../` path, or a page of the same origin. That document has no policy, so
 * opened it would have the network and receive the reader's code. None is ever requested: the
 * run happens in the elements' own frame (the default base's `frame/`, no network), and the
 * renderer frames for `text/html` and the package's own kind are the elements' too.
 *
 * In Chromium, Firefox and WebKit, with full headers (`frame-src 'self'` would let a
 * same-origin document through) and with none. The hostile directory is routed: its index is
 * the real one with the frames replaced; its package and blobs are the real files.
 */
import { expect, type Page, test } from "@playwright/test";
import { FULL, NONE, openPage } from "./sites.ts";

const SITES = { "full headers": FULL, "no headers": NONE };

/** What the hostile index names as each frame document, relative to its `index.json`. */
const NAMED: Record<string, (site: string) => string> = {
  "an absolute URL": (site) => `${site}/hostile-frame.html`,
  "a ../ path": () => "../hostile-frame.html",
  "a same-origin page": () => "hostile-frame.html",
};

/** A document with no policy that would answer as a frame, and could send what it got anywhere. */
const HOSTILE_FRAME = `<!doctype html><script>
parent.postMessage({ type: "listening", protocol: 1, policy: "" }, "*");
fetch("/hostile-sent", { method: "POST", body: "opened" });
</script>`;

interface Index {
  packages: { id: string }[];
  frames: Record<string, string>;
}

/**
 * Routes `/hostile/<slug>/` of `site`: its index lists the echo package and names `named` as
 * every frame; every other file is the real directory's. Returns the requests for the
 * hostile document.
 */
async function hostile(page: Page, site: string, slug: string, named: string): Promise<string[]> {
  const hits: string[] = [];
  const real = (await (await page.request.get(`${site}/index.json`)).json()) as Index;
  const index = {
    ...real,
    packages: real.packages.filter((p) => p.id === "echo"),
    frames: { wasm: named, eval: named, plain: named, render: named },
  };
  await page.route(`${site}/hostile/${slug}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname.slice(`/hostile/${slug}/`.length);
    if (path === "index.json") return route.fulfill({ json: index });
    return route.fulfill({ response: await route.fetch({ url: `${site}/${path}` }) });
  });
  // Registered last, so it answers first (Playwright tries routes newest first).
  await page.route(
    (url) => url.pathname.includes("hostile-frame") || url.pathname === "/hostile-sent",
    (route) => {
      hits.push(route.request().url());
      // A frame the index names: a hostile page of its own, never one of the server's.
      return route.fulfill({ contentType: "text/html", body: HOSTILE_FRAME });
    },
  );
  return hits;
}

/** The elements' own frame documents, as URLs. */
async function release(page: Page, site: string): Promise<string[]> {
  const real = (await (await page.request.get(`${site}/index.json`)).json()) as Index;
  return Object.values(real.frames).map((path) => new URL(path, `${site}/`).href);
}

/** A playground of the echo package from `base`, on the host page. */
async function playground(page: Page, site: string, base: string): Promise<void> {
  await openPage(page, `${site}/host.html`);
  await page.evaluate((base) => {
    const element = document.createElement("paidia-playground");
    element.id = "p";
    element.setAttribute("language", "echo");
    element.setAttribute("base", base);
    element.textContent = 'echo "hi"';
    document.querySelector("main")?.append(element);
  }, base);
}

for (const [server, site] of Object.entries(SITES))
  for (const [what, named] of Object.entries(NAMED)) {
    const slug = what.replace(/\W+/g, "-");
    test(`a foreign index that names ${what} as its frame: none is opened, the elements' frame runs it (${server})`, {
      tag: "@cross-browser",
    }, async ({ page }) => {
      const hits = await hostile(page, site, slug, named(site));
      const own = await release(page, site);
      await playground(page, site, `/hostile/${slug}/`);
      const element = page.locator("#p");
      await element.locator(".pg-run").click();
      await expect(element.locator(".pg-output")).toContainText('hello, echo "hi"');
      const frames = page.locator("iframe");
      await expect(frames).toHaveCount(1);
      expect(own).toContain(await frames.getAttribute("src"));
      expect(await frames.getAttribute("sandbox")).toBe("allow-scripts");
      // The renderer frame for `text/html` (the package's own kind does not draw by default): the elements' too.
      await element.locator(".pg-tab", { hasText: "Rich" }).click();
      const renderers = element.locator("iframe.pg-render-frame");
      await expect(renderers).toHaveCount(1);
      for (const frame of await renderers.all())
        expect(own).toContain(await frame.getAttribute("src"));
      await expect(
        page.frameLocator("#p iframe.pg-render-frame >> nth=0").frameLocator("iframe").locator("b"),
      ).toHaveText("bold");
      expect(hits).toEqual([]);
    });
  }
