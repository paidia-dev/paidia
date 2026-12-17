/**
 * Engines on a remote the site operates (docs/plan.md D93): nothing is sent before the reader
 * agrees, a name the site does not have is an error and never a connection, and the remote's
 * maintenance does not stop a playground that can run in the browser. The remote is the
 * supervisor with the unsafe-process sandbox, on a loopback port, over the echo package's engine.
 * Served by the host with no headers: the frame must be contained there too (D6).
 */
import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { writeEngine } from "../packages/build/engines.ts";
import { type EngineServer, startEngineServer } from "../packages/remote/testing.ts";
import { NONE } from "./sites.ts";

const root = join(import.meta.dirname, "..");
const cli = join(root, "packages", "build", "cli.ts");
let engines: string;
let server: EngineServer;

test.beforeAll(async () => {
  engines = await mkdtemp(join(tmpdir(), "e2e-remote-"));
  // The page reads this package's manifest from the served directory: its build is the engine's.
  const packages = join(process.env["E2E_DIR"] ?? join(root, ".cache", "e2e"), "packages");
  const echo = (await readdir(packages)).find((name) => name.startsWith("echo."));
  if (!echo) throw new Error(`no echo package in ${packages}`);
  // The served directory keeps worker files in `blobs/`; the engine wants them in the package's
  // directory, and they are the fixture's bytes (the manifest's hashes say so).
  const dir = join(engines, "package");
  await cp(join(packages, echo), dir, { recursive: true });
  const fixture = join(root, "packages", "conformance", "fixtures", "echo");
  await cp(join(fixture, "server.js"), join(dir, "server.js"));
  await cp(join(fixture, "data"), join(dir, "data"), { recursive: true });
  await writeEngine(dir, engines, { hosted: [process.execPath, cli] });
  // The `roles` package too: its language server runs here for the split placement (D125).
  const roles = (await readdir(packages)).find((name) => name.startsWith("roles."));
  if (!roles) throw new Error(`no roles package in ${packages}`);
  const rolesDir = join(engines, "roles-package");
  await cp(join(packages, roles), rolesDir, { recursive: true });
  const source = join(root, "tests", "packages", "roles");
  for (const file of ["outputs.js", "lsp.js", "shared"])
    await cp(join(source, file), join(rolesDir, file), { recursive: true });
  await writeEngine(rolesDir, engines, { hosted: [process.execPath, cli] });
  await rm(rolesDir, { recursive: true, force: true });
  server = await startEngineServer({ engines: [engines], origins: [NONE] });
});

test.afterAll(async () => {
  await server?.close();
  if (engines) await rm(engines, { recursive: true, force: true });
});

test.afterEach(() => server.setMaintenance(false));

/** Opens the page with the remote's URL and a ticket function, and lists the sockets it opens. */
async function open(page: Page, consent = "ask"): Promise<string[]> {
  const sockets: string[] = [];
  page.on("websocket", (ws) => sockets.push(ws.url()));
  await page.exposeFunction("__remoteTicket", () => server.ticket());
  await page.addInitScript(
    ([url, consent]) => {
      (window as unknown as { __remoteTest: { url: string; consent: string } }).__remoteTest = {
        url: url as string,
        consent: consent as string,
      };
    },
    [server.url, consent],
  );
  await page.goto(`${NONE}/remote.html`);
  return sockets;
}

test("nothing is sent before the reader agrees; the notice names the host and Cancel sends nothing", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const sockets = await open(page);
  const a = page.locator("#a");
  // The code's box must not move when the notice shows or leaves (D106).
  const box = () => a.locator(".pg-editor").boundingBox();
  const before = await box();
  await a.locator(".pg-run").click();
  const notice = a.locator(".pg-remote");
  await expect(notice).toBeVisible();
  expect(await box()).toEqual(before);
  // It sits in the output pane, below the code.
  await expect(a.locator(".pg-output .pg-remote")).toHaveCount(1);
  await expect(notice).toContainText(new URL(server.url).host);
  await expect(notice.locator(".pg-remote-send")).toBeFocused();
  // Escape cancels: the notice goes, the press stays unanswered.
  await page.keyboard.press("Escape");
  await expect(notice).toHaveCount(0);
  expect(await box()).toEqual(before);
  expect(sockets).toEqual([]);
  expect(server.sessions()).toBe(0);
  // Pressing again asks again.
  await a.locator(".pg-run").click();
  await expect(notice).toBeVisible();
  await notice.locator(".pg-remote-cancel").click();
  await expect(notice).toHaveCount(0);
  expect(sockets).toEqual([]);
});

test("the reader agrees once: the code runs on the remote, over one socket, then runs without asking", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const sockets = await open(page);
  const a = page.locator("#a");
  await a.locator(".pg-run").click();
  await a.locator(".pg-remote-send").click();
  await expect(a.locator(".pg-output")).toHaveAttribute("data-status", "ok");
  expect(sockets).toHaveLength(1);
  expect(sockets[0]).toBe(server.url);
  await a.locator(".pg-run").click();
  await expect(a.locator(".pg-remote")).toHaveCount(0);
  await expect(a.locator(".pg-output")).toHaveAttribute("data-status", "ok");
});

test("a foreign text runs as the editor holds it: held back until agreed, then sent", async ({
  page,
}) => {
  await open(page);
  type Changes = HTMLElement & { ready: Promise<{ applyChanges(changes: unknown[]): void }> };
  const change = (id: string, insert: string) =>
    page.evaluate(
      async ([id, insert]) =>
        (await (document.getElementById(id as string) as Changes).ready).applyChanges([
          { from: 0, to: 0, insert },
        ]),
      [id, insert],
    );
  const typeAtEnd = async (at: ReturnType<Page["locator"]>, text: string) => {
    await at.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(text);
  };
  // On the remote: the reader agrees to another's text, then types on its line, a new text the
  // remote may not have until they agree again; once they do, the run is of what they typed.
  const a = page.locator("#a");
  await expect(a.locator(".pg-run")).toBeVisible();
  await change("a", 'echo "F"\n');
  await a.locator(".pg-run").click();
  await a.locator(".pg-remote-send").click();
  await expect(a.locator(".pg-output")).toHaveAttribute("data-status", "ok");
  await typeAtEnd(a, " TYPED");
  await a.locator(".pg-run").click();
  await a.locator(".pg-remote-send").click();
  await expect(a.locator(".pg-output")).toContainText('echo "a" TYPED');
  // In the browser: another's change after the reader's run reaches the worker with their next Run.
  const c = page.locator("#c");
  await change("c", 'echo "F"\n');
  await c.locator(".pg-run").click();
  await expect(c.locator(".pg-output")).toContainText('echo "F"');
  await change("c", 'echo "G"\n');
  await c.locator(".pg-run").click();
  await expect(c.locator(".pg-output")).toContainText('echo "G"');
});

test("typing in a foreign text the reader agreed to send asks again, and takes no focus from the editor", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await open(page);
  type El = HTMLElement & {
    value: string;
    ready: Promise<{ applyChanges(changes: unknown[]): void }>;
    playground: { state: { remote?: { status: string } } };
  };
  const a = page.locator("#a");
  await expect(a.locator(".pg-run")).toBeVisible();
  await page.evaluate(async () => {
    const el = document.getElementById("a") as El;
    const runs: string[] = [];
    Object.assign(window, { runs });
    el.addEventListener("playground-items", (event) => {
      const detail = (event as CustomEvent<{ final?: boolean; run?: { id: string } }>).detail;
      if (detail.final) runs.push(detail.run?.id ?? "");
    });
    (await el.ready).applyChanges([{ from: 0, to: 0, insert: 'echo "F"\n' }]);
  });
  await a.locator(".pg-run").click();
  await a.locator(".pg-remote-send").click();
  await expect(a.locator(".pg-output")).toHaveAttribute("data-status", "ok");
  const ran = await page.evaluate(() => (window as unknown as { runs: string[] }).runs.length);
  // The reader types slowly: the question comes back while they type, and a space or Enter must
  // not answer it.
  await a.locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" one two three", { delay: 250 });
  await page.keyboard.press("Enter");
  await page.keyboard.type("four five", { delay: 250 });
  await expect(a.locator(".pg-remote")).toBeVisible();
  const facts = await page.evaluate(() => {
    const el = document.getElementById("a") as El;
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    return {
      value: el.value,
      remote: el.playground.state.remote?.status,
      inEditor: Boolean(active?.closest(".cm-content")),
      runs: (window as unknown as { runs: string[] }).runs.length,
    };
  });
  expect(facts).toEqual({
    value: expect.stringMatching(/ one two three\nfour five$/),
    remote: "consent",
    inEditor: true,
    runs: ran,
  });
});

test("notice: the drawn Run names the host and its press sends; a site's button asks", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const sockets = await open(page, "notice");
  const a = page.locator("#a");
  const host = new URL(server.url).host;
  await expect(a.locator(".pg-run")).toContainText(`Run on ${host}`);
  await expect(page.locator("#drawn button")).toContainText(`Run on ${host}`);
  // A site's own button is not the framework's: it asks.
  await page.locator("#wrapped button").click();
  await expect(a.locator(".pg-remote")).toBeVisible();
  expect(sockets).toEqual([]);
  await a.locator(".pg-remote-cancel").click();
  // The drawn Run's press is the agreement: no question, one socket.
  await page.locator("#drawn button").click();
  await expect(a.locator(".pg-output")).toHaveAttribute("data-status", "ok");
  await expect(a.locator(".pg-remote")).toHaveCount(0);
  expect(sockets).toHaveLength(1);
  await expect(a.locator(".pg-run")).toHaveText("Run");
});

test("notice: the drawn Run's press sends without the question though the engine's code takes 6 s", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // The press is inspected before the engine's code loads (D141): a slow chunk outlives the 5 s a
  // press counts for, and the press still holds.
  await page.route(/\/start-[\w-]{8}\.js$/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 6_000));
    await route.continue();
  });
  const sockets = await open(page, "notice");
  const a = page.locator("#a");
  await expect(a.locator(".pg-run")).toContainText(`Run on ${new URL(server.url).host}`);
  await a.locator(".pg-run").click();
  await expect(a.locator(".pg-output")).toHaveAttribute("data-status", "ok", { timeout: 20_000 });
  await expect(a.locator(".pg-remote")).toHaveCount(0);
  expect(sockets).toHaveLength(1);
});

test("site: the site asked the reader itself, so the element says and asks nothing", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const sockets = await open(page, "site");
  const a = page.locator("#a");
  await expect(a.locator(".pg-run")).toHaveText("Run");
  await a.locator(".pg-run").click();
  await expect(a.locator(".pg-output")).toHaveAttribute("data-status", "ok");
  await expect(a.locator(".pg-remote")).toHaveCount(0);
  expect(sockets).toHaveLength(1);
});

test("a URL as the remote attribute is the error remote-unknown, and nothing connects", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const sockets = await open(page);
  const b = page.locator("#b");
  await b.locator(".pg-run").click();
  await expect(b.locator(".pg-remote")).toHaveCount(0);
  await expect(b.locator(".pg-output")).toContainText(/remote "wss:\/\/evil.example\/" is not one/);
  expect(sockets).toEqual([]);
});

test("a playground that names no remote runs in the browser and opens no socket", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const sockets = await open(page);
  const c = page.locator("#c");
  await c.locator(".pg-run").click();
  await expect(c.locator(".pg-output")).toHaveAttribute("data-status", "ok");
  await expect(c.locator(".pg-remote")).toHaveCount(0);
  expect(sockets).toEqual([]);
});

test("a remote in maintenance is refused, and the playground runs in the browser", {
  tag: "@cross-browser",
}, async ({ page }) => {
  server.setMaintenance(true);
  const sockets = await open(page);
  const a = page.locator("#a");
  await a.locator(".pg-run").click();
  await a.locator(".pg-remote-send").click();
  await expect(a.locator(".pg-output")).toHaveAttribute("data-status", "ok");
  expect(sockets).toHaveLength(1);
});

test("a role on the remote: Run stays local, and the reader's own question connects the language server", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const sockets = await open(page);
  const d = page.locator("#d");
  const host = new URL(server.url).host;
  // The question is its own, in words that say what it does, and Run is the plain Run.
  const notice = d.locator(".pg-remote");
  await expect(notice).toContainText("Checking your code as you type");
  await expect(notice.locator(".pg-remote-send")).toHaveText(`Check code on ${host}`);
  await expect(d.locator(".pg-run")).toHaveText(/^Run( \(.*\))?$/);
  // Typing sends nothing, and "Not now" keeps the playground without a server.
  await d.locator(".cm-content").click();
  await page.keyboard.type("x");
  await notice.locator(".pg-remote-cancel").click();
  await expect(notice).toHaveCount(0);
  expect(sockets).toEqual([]);
  // Run alone runs in the page, opens no socket and asks nothing.
  await d.locator(".pg-run").click();
  await expect(d.locator(".pg-output")).toHaveAttribute("data-status", "ok");
  await expect(notice).toHaveCount(0);
  expect(sockets).toEqual([]);
  await expect(d.locator(".cm-lintRange-error")).toHaveCount(0);
});

test("a role on the remote: pressing the check button opens one socket, and its diagnostics arrive", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const sockets = await open(page);
  const d = page.locator("#d");
  await d.locator(".pg-remote-send").click();
  await expect(d.locator(".cm-lintRange-error")).toHaveCount(1);
  await expect(d.locator(".pg-remote")).toHaveCount(0);
  expect(sockets).toHaveLength(1);
  expect(server.sessions()).toBe(1);
  // Run is local: no second socket.
  await d.locator(".pg-run").click();
  await expect(d.locator(".pg-output")).toHaveAttribute("data-status", "ok");
  expect(sockets).toHaveLength(1);
});
