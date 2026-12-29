/**
 * Engines on a remote the site operates (docs/plan.md D93): nothing is sent before the reader
 * agrees, a name the site does not have is an error and never a connection, each playground's text
 * waits until the reader turns to it (D249), and the remote's maintenance does not stop a playground
 * that can run in the browser. The remote is the supervisor with the unsafe-process sandbox, on a loopback port, over the echo package's engine
 * (and the engines of three test packages: `roles`, `checker`, and `degrade`, whose program asks for a line).
 * Served by the host with no headers: the frame must be contained there too (D6).
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { cp, mkdtemp, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { writeEngine } from "../packages/build/engines.ts";
import { type EngineServer, startEngineServer } from "../packages/remote/testing.ts";
import { serveDirectory, toNodeHandler } from "../packages/serve/index.ts";
import { refusalTable, sharePayload } from "./escape-table.ts";
import { NONE, openPage } from "./sites.ts";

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
  // The `checker` package, which has no output: only its language server runs, here.
  const checker = (await readdir(packages)).find((name) => name.startsWith("checker."));
  if (!checker) throw new Error(`no checker package in ${packages}`);
  const checkerDir = join(engines, "checker-package");
  await cp(join(packages, checker), checkerDir, { recursive: true });
  await cp(join(root, "tests", "packages", "checker", "worker.js"), join(checkerDir, "worker.js"));
  await writeEngine(checkerDir, engines, { hosted: [process.execPath, cli] });
  await rm(checkerDir, { recursive: true, force: true });
  // The `degrade` package: its program asks the reader for a line while it runs (D97).
  const degrade = (await readdir(packages)).find((name) => name.startsWith("degrade."));
  if (!degrade) throw new Error(`no degrade package in ${packages}`);
  const degradeDir = join(engines, "degrade-package");
  await cp(join(packages, degrade), degradeDir, { recursive: true });
  for (const file of ["worker.js", "fallback.js"])
    await cp(join(root, "tests", "packages", "degrade", file), join(degradeDir, file));
  await writeEngine(degradeDir, engines, { hosted: [process.execPath, cli] });
  await rm(degradeDir, { recursive: true, force: true });
  server = await startEngineServer({ engines: [engines], origins: [NONE] });
});

test.afterAll(async () => {
  await server?.close();
  if (engines) await rm(engines, { recursive: true, force: true });
});

test.afterEach(() => server.setMaintenance(false));

/** Opens the page with the remote's URL and a ticket function, and lists the sockets it opens. */
async function open(
  page: Page,
  consent = "ask",
  path = "remote.html",
  url = server.url,
  ticket = () => server.ticket(),
): Promise<string[]> {
  const sockets: string[] = [];
  page.on("websocket", (ws) => sockets.push(ws.url()));
  await page.exposeFunction("__remoteTicket", ticket);
  await page.addInitScript(
    ([url, consent]) => {
      (window as unknown as { __remoteTest: { url: string; consent: string } }).__remoteTest = {
        url: url as string,
        consent: consent as string,
      };
    },
    [url, consent],
  );
  await openPage(page, `${NONE}/${path}`);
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
  // Escape cancels: the notice goes, the press stays unanswered. The key is taken: a dialog that
  // holds the playground stays open.
  await page.evaluate(() =>
    addEventListener("keydown", (key) => Object.assign(window, { key }), {
      capture: true,
      once: true,
    }),
  );
  await page.keyboard.press("Escape");
  await expect(notice).toHaveCount(0);
  expect(
    await page.evaluate(() => (window as unknown as { key: Event }).key.defaultPrevented),
  ).toBe(true);
  expect(await box()).toEqual(before);
  expect(sockets).toEqual([]);
  expect(server.sessions()).toBe(0);
  // Pressing again asks again. Only Send names the host (D158): the press of Cancel or of the
  // question's words, which a script of the page passes on as a run's `by`, agrees to nothing.
  await page.evaluate(() => {
    type El = HTMLElement & { run(output?: string, options?: unknown): Promise<unknown> };
    const el = document.getElementById("a") as El;
    document.addEventListener("click", (event) => {
      const path = event.composedPath() as Element[];
      const passed = ["pg-remote-cancel", "pg-remote-text"];
      if (path.some((node) => passed.some((name) => node.classList?.contains(name))))
        void el.run(undefined, { by: event }).catch(() => {});
    });
  });
  type State = HTMLElement & { playground: { state: { remote?: { status: string } } } };
  const status = () =>
    page.evaluate(() => (document.getElementById("a") as State).playground.state.remote?.status);
  await a.locator(".pg-run").click();
  await expect(notice).toBeVisible();
  await notice.locator(".pg-remote-text").click();
  await notice.locator(".pg-remote-cancel").click();
  // The run is held back, so the question comes back.
  await expect(notice).toBeVisible();
  expect(await status()).toBe("consent");
  expect(sockets).toEqual([]);
  expect(server.sessions()).toBe(0);
});

test("the question is asked once, where the reader pressed or can see it; its Send runs what the press named", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const sockets = await open(page, "ask", "remote-panes.html");
  // It loads while it is drawn (D196), then the page hides it.
  await expect(page.locator("#closed .pg-run")).toBeVisible();
  await page.locator("details").evaluate((e) => e.removeAttribute("open"));
  const notice = page.locator(".pg-remote");
  const cancel = async (id: string) => {
    await expect(page.locator(`#${id} .pg-remote`)).toBeVisible();
    await expect(notice).toHaveCount(1);
    await notice.locator(".pg-remote-cancel").click();
    await expect(notice).toHaveCount(0);
  };
  const own = page.locator("#p");
  await page.locator("#run .pg-run").click();
  await cancel("run");
  await own.locator(".pg-run").click();
  await expect(own.locator(".pg-remote-send")).toBeFocused();
  // Another tab takes the question with it, and leaves the focus where the reader put it. One they
  // refused does not come back with the next.
  const choose = async (index: number) => {
    const tab = own.locator(".pg-tab").nth(index);
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    await expect(tab).toBeFocused();
  };
  await choose(1);
  await cancel("p");
  await choose(0);
  await expect(notice).toHaveCount(0);
  // The playground shows no output of its own: the first pane the reader sees asks.
  await own.evaluate((e) => e.setAttribute("tabs", "none"));
  await own.locator(".pg-run").click();
  await cancel("run");
  const hide = (value: string) =>
    page.locator("#run").evaluate((e, value) => {
      e.style.visibility = value;
    }, value);
  await hide("hidden");
  await own.locator(".pg-run").click();
  await cancel("graph");
  await hide("");

  await page.locator("#graph").getByRole("button", { name: "Refresh" }).click();
  await expect(page.locator("#graph .pg-remote")).toBeVisible();
  await notice.locator(".pg-remote-send").click();
  await expect(page.locator("#graph .pg-output")).toHaveAttribute("data-status", "ok");
  await expect(page.locator("#run .pg-output")).toHaveAttribute("data-status", "idle");
  expect(sockets).toHaveLength(1);
});

test("a key held since the press that raised the question answers nothing; a new press does", {
  tag: "@cross-browser",
}, async ({ page, browserName }) => {
  type El = HTMLElement & { playground: { state: { remote?: { status: string; asks?: number } } } };
  const sockets = await open(page);
  const a = page.locator("#a");
  const notice = a.locator(".pg-remote");
  const send = notice.locator(".pg-remote-send");
  const remote = () =>
    page.evaluate(() => (document.getElementById("a") as El).playground.state.remote);
  /** The question's first half second, in which it hears no key. */
  const read = () => page.waitForTimeout(600);
  /** The pointer's press of Run after it is held back too: what came before agreed to nothing. */
  const unsent = async () => {
    const asks = (await remote())?.asks ?? 0;
    await a.locator(".pg-run").click();
    await expect.poll(remote).toMatchObject({ status: "consent", asks: asks + 1 });
    await expect(notice).toBeVisible();
    expect(sockets).toEqual([]);
    expect(server.sessions()).toBe(0);
  };
  await test.step("Enter held on Run: its repeat on Send agrees to nothing", async () => {
    await a.locator(".pg-run").focus();
    await page.keyboard.down("Enter");
    await expect(send).toBeFocused();
    await read();
    await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    await unsent();
  });
  await test.step("Mod+Enter held in the editor: the same", async () => {
    await notice.locator(".pg-remote-cancel").click();
    await a.locator(".cm-content").click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type(" TYPED");
    await page.keyboard.down("ControlOrMeta");
    await page.keyboard.down("Enter");
    await expect(send).toBeFocused();
    await read();
    await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    await page.keyboard.up("ControlOrMeta");
    await unsent();
  });
  // Playwright marks every second keydown a repeat; Chromium's DevTools protocol sends one that is
  // not, as a second Enter key would (the numpad's), so only the key being down already refuses it.
  if (browserName === "chromium")
    await test.step("an Enter down since the focus came, not repeating, answers nothing", async () => {
      await notice.locator(".pg-remote-cancel").click();
      // A focus that the question gave back is not pressed until the reader brings it (D185).
      await a.locator(".pg-run").blur();
      const cdp = await page.context().newCDPSession(page);
      const enter = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, autoRepeat: false };
      await a.locator(".pg-run").focus();
      await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", text: "\r", ...enter });
      await expect(send).toBeFocused();
      await read();
      await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", text: "\r", ...enter });
      await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...enter });
      await unsent();
    });
  // Inside one shadow root the document sees no `focusin`, so only the browser keeps this: none
  // clicks a control the focus came to after Space went down (D158).
  await test.step("Space down on Cancel, the site's script moves the focus to Send: no press", async () => {
    await send.evaluate((el: HTMLElement) => {
      const move = (event: KeyboardEvent) => {
        if (event.key !== " ") return;
        removeEventListener("keydown", move, true);
        el.focus();
      };
      addEventListener("keydown", move, true);
    });
    await notice.locator(".pg-remote-cancel").focus();
    await page.keyboard.down(" ");
    await expect(send).toBeFocused();
    await page.keyboard.up(" ");
    await unsent();
  });
  await test.step("one short Enter on Run leaves the question; Space held on Send agrees", async () => {
    await notice.locator(".pg-remote-cancel").click();
    await a.locator(".pg-run").blur();
    await a.locator(".pg-run").focus();
    await page.keyboard.press("Enter");
    await expect(send).toBeFocused();
    expect(sockets).toEqual([]);
    await read();
    // Held past the repeat delay and released on Send: Space clicks at its keyup, one press.
    for (let i = 0; i < 3; i++) await page.keyboard.down(" ");
    await page.keyboard.up(" ");
    await expect(a.locator(".pg-output")).toHaveAttribute("data-status", "ok");
    expect(sockets).toHaveLength(1);
  });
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

test.describe("the text of a playground goes to the remote once the reader turns to it (D249)", () => {
  // A finger too, whose press in an editor is a turn only as a click.
  test.use({ hasTouch: true });

  /** `remote-turn.html`, and which of `texts` went over a socket so far. */
  async function turnPage(page: Page) {
    const frames: string[] = [];
    page.on("websocket", (ws) => ws.on("framesent", ({ payload }) => frames.push(String(payload))));
    const sockets = await open(page, "notice", "remote-turn.html");
    return {
      sockets,
      sent: (...texts: string[]) => texts.filter((text) => frames.join("\n").includes(text)),
    };
  }

  test("by its Run or in its editor, never by a script, and with what a Run builds on", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    const { sockets, sent } = await turnPage(page);
    const ids = ["first", "tab", "key", "tap", "part", "builds"];
    const texts = () => sent(...ids.map((id) => `text of ${id}`)).map((text) => text.slice(8));
    const run = (id: string) => page.locator(`#${id} .pg-run`);
    const content = (id: string) => page.locator(`#${id} .cm-content`);
    const names = `Run on ${new URL(server.url).host}`;
    const named = async () => {
      const said = await Promise.all(ids.map((id) => run(id).textContent()));
      return ids.filter((_, i) => said[i]?.includes(names));
    };
    for (const id of ["tab", "key", "tap"]) {
      await content(id).scrollIntoViewIfNeeded();
      await expect(content(id)).toBeVisible();
    }
    await expect.poll(named).toEqual(ids);
    expect(sockets).toEqual([]);

    // The first agreement sends its own text alone, and no other button forgets the host.
    await run("first").click();
    await expect(page.locator("#first .pg-output")).toHaveAttribute("data-status", "ok");
    await expect.poll(named).toEqual(ids.slice(1));
    // Nor does a tab that shows what follows the code, or a click that a label forwards to a site's own Run.
    const lines = (id: string) => page.locator(`#${id} .pg-tab`, { hasText: "Lines" });
    const output = (id: string) => page.locator(`#${id} .pg-output`);
    for (const id of ["tap", "builds"]) await lines(id).click();
    await page.locator("#label").click();
    await expect(output("key")).toHaveAttribute("data-status", "failed");
    expect(texts()).toEqual(["first"]);
    // A script's focus is no turn; the reader's Tab into the editor is.
    await content("key").focus();
    await page.locator("#tab .pg-run").focus();
    const inside = () => content("tab").evaluate((el) => el.matches(":focus"));
    for (let i = 0; i < 12 && !(await inside()); i++) await page.keyboard.press("Tab");
    expect(await inside()).toBe(true);
    await expect.poll(texts).toEqual(["first", "tab"]);
    // So is a key where the script had put them, and a tap.
    await content("key").focus();
    await page.keyboard.press("ArrowRight");
    await expect.poll(texts).toEqual(["first", "tab", "key"]);
    await content("tap").tap();
    await expect.poll(texts).toEqual(["first", "tab", "key", "tap"]);
    // What follows the code waited for that.
    await expect(output("tap")).toHaveAttribute("data-status", "ok");
    // The button names the host until the first Run here, whose press asks nothing.
    expect(await named()).toEqual(ids.slice(1));
    await run("tap").click();
    await expect(page.locator("#tap .pg-output")).toHaveAttribute("data-status", "ok");
    await expect(run("tap")).not.toContainText(names);

    // A Run takes along what it builds on; that playground's own button still names the host.
    await run("builds").click();
    await expect(page.locator("#builds .pg-output")).toContainText("text of builds");
    expect(texts()).toEqual(ids);
    await lines("builds").click();
    await expect(output("builds")).toHaveAttribute("data-status", "ok");
    await expect(output("builds")).not.toBeEmpty();
    expect(await named()).toEqual(["tab", "key", "part"]);
    for (const id of ids) await expect(page.locator(`#${id} .pg-remote`)).toHaveCount(0);
    expect(sockets).toHaveLength(1);
  });

  test("also where only the language server is there, once the first agreed to its checking", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    const { sockets, sent } = await turnPage(page);
    const [one, two] = [page.locator("#one"), page.locator("#two")];
    await expect(two.locator(".pg-remote-send")).toBeVisible();
    await one.locator(".pg-remote-send").click();
    await expect(one.locator(".cm-lintRange-error")).toHaveCount(1);
    // The other's question is answered too, and its text waits for the reader.
    await expect(two.locator(".pg-remote")).toHaveCount(0);
    expect(sent("!one", "!two")).toEqual(["!one"]);
    await two.locator(".cm-content").click();
    await expect(two.locator(".cm-lintRange-error")).toHaveCount(1);
    expect(sent("!one", "!two")).toEqual(["!one", "!two"]);
    expect(sockets).toHaveLength(1);
  });

  test("where the reader said no, only once they agree there", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    const { sent } = await turnPage(page);
    const [one, two] = [page.locator("#one"), page.locator("#two")];
    await two.locator(".pg-remote-cancel").click();
    await expect(two.locator(".pg-remote")).toHaveCount(0);
    await one.locator(".pg-remote-send").click();
    await expect(one.locator(".cm-lintRange-error")).toHaveCount(1);
    // The agreement elsewhere brings the question back here, and going into the editor is no answer to it.
    await two.locator(".cm-content").click();
    await page.keyboard.type("x");
    await expect(two.locator(".pg-remote-send")).toBeVisible();
    await page.waitForTimeout(500);
    expect(sent("!one", "!two")).toEqual(["!one"]);
    await two.locator(".pg-remote-send").click();
    await expect(two.locator(".cm-lintRange-error")).toHaveCount(1);
    expect(sent("!one", "!two")).toEqual(["!one", "!two"]);
  });
});

test("an engine that nobody uses gives its place on the remote back, until the reader is at the editor again (D240)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  type El = HTMLElement & {
    playground: {
      snapshot: {
        state: { engine: string; error?: { code: string }; remote?: { status: string } };
        session?: { lost?: { cause: string } };
      };
      update(options: object): void;
      run(output: string): Promise<unknown>;
    };
    ready: Promise<El["playground"]>;
  };
  const short = await startEngineServer({
    engines: [engines],
    origins: [NONE],
    limits: { defaults: { idleSeconds: 2 } },
  });
  const said: string[] = [];
  page.on("console", (m) => said.push(m.text()));
  try {
    await open(page, "site", "remote.html", short.url, () => short.ticket());
    const state = () =>
      page.evaluate(() => {
        const { state, session } = (document.getElementById("a") as El).playground.snapshot;
        const { engine, error, remote } = state;
        return { engine, error: error?.code, remote: remote?.status, lost: session?.lost?.cause };
      });
    await page.evaluate(async () => {
      const el = document.getElementById("a") as El;
      const playground = await el.ready;
      playground.update({ session: "notebook" });
      await playground.run("session");
    });
    expect(await state()).toEqual({ engine: "ready", remote: "connected" });
    const asleep = { engine: "ready", remote: "idle", lost: "crash" };
    await expect.poll(state, { timeout: 4000 }).toEqual(asleep);
    expect(short.sessions()).toBe(0);
    // Nobody is there: nothing asks for it again.
    await page.waitForTimeout(3000);
    expect(short.sessions()).toBe(0);
    expect(await state()).toEqual(asleep);
    await page.locator("#a .cm-content").focus();
    await expect.poll(() => short.sessions()).toBe(1);
    await expect.poll(state).toEqual({ ...asleep, remote: "connected" });
    await expect.poll(state, { timeout: 4000 }).toEqual(asleep);
    // The caret is still there, so no focus comes: a key wakes it, and what the key asked for is answered.
    await page.keyboard.press("Control+Space");
    await expect(page.locator(".cm-tooltip-autocomplete")).toBeVisible();
    expect(short.sessions()).toBe(1);
    // It is told the text again, and the next run begins a new session.
    await expect.poll(state, { timeout: 4000 }).toEqual(asleep);
    await page.locator("#a .pg-run").click();
    await expect(page.locator("#a .pg-output")).toHaveAttribute("data-status", "ok");
    expect(said.filter((text) => /idle|restart|4507/.test(text))).toEqual([]);
  } finally {
    await short.close();
  }
});

test("a language that only checks: Activate asks for the remote, below the code, and Send starts its server (D125)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const sent: string[] = [];
  page.on("websocket", (ws) => ws.on("framesent", ({ payload }) => sent.push(String(payload))));
  const sockets = await open(page, "ask", "remote-checker.html");
  for (const [i, id] of ["split", "run"].entries()) {
    const pg = page.locator(`#${id}`);
    const { host } = new URL(server.url);
    await expect(pg.locator(".pg-remote")).toContainText(host);
    await pg.locator(".pg-remote-cancel").click();
    await expect(pg.locator(".pg-remote")).toHaveCount(0);
    // The press brings the question back, with the focus on its answer.
    await pg.locator(".pg-run").click();
    await expect(pg.locator(".pg-remote-send")).toBeFocused();
    expect(sockets).toHaveLength(i);
    await pg.locator(".pg-remote-send").click();
    await expect(pg.locator(".cm-lintRange-warning")).toHaveCount(1);
    await expect(pg.locator(".pg-remote")).toHaveCount(0);
    // The remote's server marks it, and not the browser's variant, which stands in where the remote is out of reach.
    expect(sockets).toHaveLength(i + 1);
    expect(sent.splice(0).join("\n")).toContain("TODO later");
  }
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
  // A host with letters: Run in capitals names it too.
  const url = new URL(server.url);
  url.hostname = "localhost";
  const { host } = url;
  const sockets = await open(page, "notice", "remote.html", url.href);
  const a = page.locator("#a");
  await expect(a.locator(".pg-run")).toContainText(`Run on ${host}`);
  await expect(page.locator("#drawn button")).toContainText(`Run on ${host}`);
  // The host is read whole also in a column narrower than Run, where other labels are cut (D106).
  const cut = await a.evaluate((el) => {
    el.style.inlineSize = "110px";
    const shown = document.createRange();
    shown.selectNodeContents(el.shadowRoot?.querySelector(".pg-run .pg-label") as HTMLElement);
    const [text, column] = [shown.getBoundingClientRect(), el.getBoundingClientRect()];
    el.style.inlineSize = "";
    return Math.max(column.left - text.left, text.right - column.right);
  });
  expect(cut).toBeLessThanOrEqual(0);
  // Nor does a press of a Run that does not show the host agree: with the page's words in its slot.
  const own = await a.evaluateHandle((el) => {
    const span = Object.assign(document.createElement("span"), { slot: "run-label" });
    span.textContent = "Go";
    el.append(span);
    return span;
  });
  await a.locator(".pg-run").click();
  await expect(a.locator(".pg-remote")).toBeVisible();
  expect(sockets).toEqual([]);
  await a.locator(".pg-remote-cancel").click();
  await own.evaluate((span) => span.remove());
  // A site's own button is not the framework's: it asks.
  await page.locator("#wrapped button").click();
  await expect(a.locator(".pg-remote")).toBeVisible();
  expect(sockets).toEqual([]);
  await a.locator(".pg-remote-cancel").click();
  // The drawn Run's press is the agreement: no question, one socket.
  await page.locator("#drawn button").evaluate((button) => {
    button.style.textTransform = "uppercase";
  });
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

test("after the Run of a still picture the playground follows its editor, as after any Run (D230)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const sockets = await open(page, "site", "remote-still.html");
  const p = page.locator("#p");
  await p.locator("> .pg-static-run").click();
  await expect(p.locator(".pg-output")).toContainText("seen");
  expect(sockets).toHaveLength(1);
  // The connection keeps the reason of that run and reads it for each state. The edit makes the program
  // another than the press was for, which refuses a run by that press and nothing else.
  await p.locator("textarea").first().fill('echo "edited"');
  await expect.poll(() => p.evaluate((host) => host.matches(":state(stale)"))).toBe(true);
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("paidia:still")))
    .toContain("edited");
  expect(errors).toEqual([]);
});

test("a URL as the remote attribute is the error remote-unknown, and nothing connects", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const said: string[] = [];
  page.on("console", (m) => said.push(m.text()));
  const sockets = await open(page);
  const b = page.locator("#b");
  await b.locator(".pg-run").click();
  await expect(b.locator(".pg-remote")).toHaveCount(0);
  await expect(b.locator(".pg-output")).toContainText("Could not run.");
  expect(
    said.filter((text) => /remote "wss:\/\/evil.example\/" is not one/.test(text)),
  ).toHaveLength(1);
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

test("a remote that goes away under a run is a sentence in the reader's language, with no address and no word of the kernel's", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // A remote of the test's own: it ends under the run of a program that waits there for a line.
  const own = await startEngineServer({ engines: [engines], origins: [NONE] });
  const said: string[] = [];
  page.on("console", (m) => said.push(m.text()));
  try {
    await open(page, "ask", "remote-autorun.html", own.url, () => own.ticket());
    const line = page.locator("#line");
    await line.evaluate((e) => e.setAttribute("lang", "de"));
    await line.scrollIntoViewIfNeeded();
    const ask = line.locator(".pg-ask");
    await expect(line.locator(".pg-output", { hasText: "end of input" }).or(ask)).toBeVisible();
    await line.locator(".pg-run").click();
    await line.locator(".pg-remote .pg-remote-send").click();
    await expect(ask.locator(".pg-ask-line")).toBeFocused();
    await own.close();
    const sentence =
      "Der Server der Website ist derzeit nicht nutzbar. Versuchen Sie es später erneut.";
    await expect(line.locator(".pg-output .pg-status")).toHaveText(sentence);
    await expect(line.locator('span.pg-sr[role="status"]')).toHaveText(sentence);
    await expect(line.locator(".pg-output")).not.toContainText(
      /127\.0\.0\.1|worker|remote|closed/i,
    );
    // What happened is the developer's to read, on the console.
    expect(said.filter((text) => /^the remote 127\.0\.0\.1:\d+ /.test(text))).not.toEqual([]);
  } finally {
    await own.close();
  }
});

test("a remote that the page's policy refuses is given up at once, and the console names the source to add", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const said: string[] = [];
  page.on("console", (m) => said.push(m.text()));
  await page.route(`${NONE}/remote.html`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: { ...response.headers(), "content-security-policy": "connect-src 'self'" },
    });
  });
  await open(page);
  const a = page.locator("#a");
  await a.locator(".pg-run").click();
  await a.locator(".pg-remote-send").click();
  // Its browser variant takes over: the start's limit on the remote is 30 s.
  await expect(a.locator(".pg-output")).toHaveAttribute("data-status", "ok", { timeout: 10_000 });
  const source = new URL(server.url).origin;
  expect(said.filter((text) => text.includes(`add ${source} to its connect-src`))).toHaveLength(1);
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

/** A row of the autorun switch's table (`packages/sandbox/autorun/expected.json`, D123). */
function row(name: string, outcome: string): void {
  expect(outcome, name).toBe(refusalTable().attempts[name]);
}

test("every row of the autorun table on a remote is run here", () => {
  const source = readFileSync(import.meta.filename, "utf8");
  const run = [...source.matchAll(/\brow\(\s*"([^"]+)"/g)].map((m) => m[1]);
  const here = Object.keys(refusalTable().attempts).filter((name) => name.includes("on a remote"));
  expect([...new Set(run)].sort()).toEqual(here.sort());
});

test("autorun on a remote: the page's own text runs near the viewport with no question, and no other text is sent before the reader agrees", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // What the page sends to the remote, frame by frame.
  const sent: string[] = [];
  page.on("websocket", (ws) => ws.on("framesent", ({ payload }) => sent.push(String(payload))));
  const link = await sharePayload(page, "echo", 'echo "from the link"');
  // The reader's own earlier program, kept in the page's storage.
  await page.addInitScript(() =>
    localStorage.setItem(
      "paidia:remote-kept",
      JSON.stringify({
        language: "echo",
        files: [{ name: "main", text: 'echo "from the store"' }],
      }),
    ),
  );
  const sockets = await open(page, "ask", `remote-autorun.html#pg.shared=${link}`);
  const near = page.locator("#near");
  await expect(near.locator(".pg-output")).toContainText('echo "near"');
  await expect(page.locator(".pg-remote")).toHaveCount(0);
  row("a marked block on a remote", "runs");
  // A second one on the engine the first started runs on its own text.
  await expect(page.locator("#second .pg-output")).toContainText('echo "second"');
  row("a second marked block on a remote", "runs");
  expect(sockets).toEqual([server.url]);

  // The share link and the stored program show Run, and their text goes nowhere.
  for (const id of ["shared", "kept"]) {
    await expect(page.locator(`#${id} .pg-run`)).toBeVisible();
    await expect(page.locator(`#${id} .pg-output`)).not.toContainText("echo");
  }
  // Far below, it waits, and opens no socket of its own until it comes near.
  await page.waitForTimeout(1500);
  await expect(page.locator("#far .pg-output", { hasText: "echo" })).toHaveCount(0);
  row("a share link on a remote", "refused");
  row("a stored entry on a remote", "refused");
  row(
    "a marked block on a remote far from the viewport",
    sockets.length === 1 ? "waits" : "opened a socket",
  );
  await page.locator("#far").scrollIntoViewIfNeeded();
  await expect(page.locator("#far .pg-output")).toContainText('echo "far"');
  expect(sockets).toHaveLength(2);

  // A file the page puts beside a text that ran is no part of that run: the reader's press asks.
  const second = page.locator("#second");
  await second.evaluate((el) => {
    (el as unknown as { files: object[] }).files = [{ name: "lib/x", text: "CHANGED FILE" }];
  });
  await second.locator(".pg-run").click();
  await expect(second.locator(".pg-remote")).toBeVisible();
  await page.waitForTimeout(500);
  row(
    "a file the page changed after an autorun on a remote",
    sent.some((frame) => frame.includes("CHANGED FILE")) ? "sent" : "asks",
  );

  // The reader's edit is theirs: their press asks, and nothing of it is sent before they agree.
  await near.scrollIntoViewIfNeeded();
  await near.locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" EDITED");
  await near.locator(".pg-run").click();
  const question = near.locator(".pg-remote");
  await expect(question).toBeVisible();
  await page.waitForTimeout(500);
  row(
    "the reader's edit of a marked block on a remote",
    sent.some((frame) => frame.includes("EDITED")) ? "sent" : "asks",
  );
  await question.locator(".pg-remote-send").click();
  await expect(near.locator(".pg-output")).toContainText('echo "near" EDITED');
  // The frames are watched: the agreed text is among them, the others never.
  expect(sent.join()).toContain("EDITED");
  await second.locator(".pg-run").click();
  await expect.poll(() => sent.join()).toContain("CHANGED FILE");
  expect(sent.join()).not.toMatch(/from the (link|store)/);
});

test("autorun on a remote sends the page's own input: what the reader typed or chose, and an output their view follows, wait for their press, which asks", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const sent: string[] = [];
  page.on("websocket", (ws) => ws.on("framesent", ({ payload }) => sent.push(String(payload))));
  const went = (text: string) => (sent.some((frame) => frame.includes(text)) ? "sent" : "asks");
  await open(page, "ask", "remote-autorun.html");
  const typed = page.locator("#typed");
  // The reader fills the fields while the block waits far below (without scrolling to it).
  const field = typed.locator('textarea[part="stdin"]');
  await expect(field).toBeAttached();
  await field.evaluate((t: HTMLTextAreaElement) => {
    t.value = "TYPED INPUT";
    t.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await typed.locator('[part="option"] input[value="upper"]').evaluate((r: HTMLInputElement) => {
    r.checked = true;
    r.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await typed.scrollIntoViewIfNeeded();
  // The run is the page's: its argv, its text as it is, the mode nobody chose.
  await expect(typed.locator(".pg-output")).toContainText('echo "typed"page-arg');
  // The autorun is not the reader's agreement. The tab they open follows the code: it waits.
  await typed.locator(".pg-tab", { hasText: "Lines" }).click();
  await page.waitForTimeout(500);
  row("an output that follows the code after an autorun on a remote", went('"output":"lines"'));
  // Their press asks before what they typed and chose goes.
  await typed.locator(".pg-tab", { hasText: "Output" }).click();
  await typed.locator(".pg-run").click();
  const question = typed.locator(".pg-remote");
  await expect(question).toBeVisible();
  await page.waitForTimeout(500);
  row("the reader's stdin in a marked block on a remote", went("TYPED INPUT"));
  row("the reader's option in a marked block on a remote", went('"mode":"upper"'));
  await question.locator(".pg-remote-send").click();
  await expect(typed.locator(".pg-output")).toContainText('ECHO "TYPED"TYPED INPUT');
});

test("autorun on a remote gives a program that asks for a line the end of input; the reader's own run, once they agreed, asks them", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await open(page, "ask", "remote-autorun.html");
  const line = page.locator("#line");
  await line.scrollIntoViewIfNeeded();
  // Either the program read the end of input, or the reader is asked for a line.
  const ended = line.locator(".pg-output", { hasText: "end of input" });
  const ask = line.locator(".pg-ask");
  await expect(ended.or(ask)).toBeVisible();
  row(
    "a program's request for a line in a marked block on a remote",
    (await ask.count()) > 0 ? "asked the reader" : "eof",
  );
  await line.locator(".pg-run").click();
  await line.locator(".pg-remote .pg-remote-send").click();
  const field = ask.locator(".pg-ask-line");
  await expect(field).toBeFocused();
  await page.keyboard.type("Ada");
  await page.keyboard.press("Enter");
  await expect(line.locator(".pg-output")).toContainText("heard: Ada");
  // The program prints, then asks again: a key that comes before it asks waits for it.
  await page.keyboard.press("Control+d");
  await expect(line.locator(".pg-output")).toContainText("end of input");
});

test("one command serves a built site with its engines, and gives its pages a ticket", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // A site as a build leaves it: its pages, and the playgrounds directory below them.
  const site = await mkdtemp(join(tmpdir(), "e2e-site-"));
  const directory = process.env["E2E_DIR"] ?? join(root, ".cache", "e2e");
  await symlink(resolve(directory), join(site, "play"));
  await writeFile(
    join(site, "index.html"),
    [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><title>a site</title>',
      // Enough for a remote behind the site's own origin, and for its tickets (docs/hosts.md).
      `<meta http-equiv="Content-Security-Policy" content="connect-src 'self'">`,
      '<script type="module">',
      'import { configure } from "/play/element/define.js";',
      // The two paths are of the page's own origin, whatever a base in its markup says.
      'const base = document.createElement("base");',
      'base.href = "http://localhost:1/";',
      "document.head.prepend(base);",
      'const run = { url: "/remote/", ticket: "/remote/ticket", prefer: "remote" };',
      "configure({ remotes: { run } });",
      "</script></head><body><main>",
      '<paidia-playground language="echo" base="/play/" remote="run">echo "a"</paidia-playground>',
      "</main></body></html>",
    ].join("\n"),
  );
  const program = join(root, "packages", "remote", "cli.ts");
  const args = [engines, "--site", site, "--jail", "unsafe-process", "--listen", "127.0.0.1:0"];
  // Its stdin is a pipe that closes with this process: the remote ends then, whatever ended the test.
  const remote = spawn(process.execPath, [program, ...args, "--stop-on-stdin-close"], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  try {
    const url = await new Promise<string>((resolve, reject) => {
      let said = "";
      for (const stream of [remote.stdout, remote.stderr])
        stream.on("data", (chunk) => {
          said += chunk;
          const [, at] = /^site (\S+)$/m.exec(said) ?? [];
          if (at) resolve(at);
        });
      remote.once("close", () => reject(new Error(said)));
    });
    const sockets: string[] = [];
    page.on("websocket", (ws) => sockets.push(ws.url()));
    // The printed address brings the key and leads on to the site: without it, no ticket.
    const home = new URL("/", url).href;
    expect((await page.request.get(`${home}remote/ticket`)).status()).toBe(403);
    await openPage(page, url);
    await expect(page).toHaveURL(home);
    // Only the press of a Run that names the host sends (D93): one that comes sooner is asked.
    await expect(page.locator(".pg-run")).toContainText(`Run on ${new URL(home).host}`);
    await page.locator(".pg-run").click();
    await expect(page.locator(".pg-output")).toHaveAttribute("data-status", "ok");
    expect(sockets).toEqual([`${home.replace("http:", "ws:")}remote/`]);
  } finally {
    remote.kill();
    await rm(site, { recursive: true, force: true });
  }
});

test("a ticket's path asks the page's own origin alone: a redirect to another ends there", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const directory = process.env["E2E_DIR"] ?? join(root, ".cache", "e2e");
  const files = toNodeHandler(serveDirectory(directory));
  const elsewhere: (string | undefined)[] = [];
  const site = createServer((request, response) => {
    const { port } = site.address() as AddressInfo;
    if (request.url === "/")
      response
        .writeHead(200, { "content-type": "text/html" })
        .end(
          [
            '<!doctype html><html lang="en"><head><title>a site</title><script type="module">',
            'import { configure } from "/element/define.js";',
            `const run = { url: "${server.url}", ticket: "/ticket", prefer: "remote" };`,
            "configure({ remotes: { run } });",
            "</script></head><body>",
            '<paidia-playground language="echo" base="/" remote="run">echo "a"</paidia-playground>',
          ].join("\n"),
        );
    // Another origin, which would give anybody a ticket.
    else if (request.url === "/ticket")
      response.writeHead(302, { location: `http://localhost:${port}/elsewhere` }).end();
    else if (request.url === "/elsewhere") {
      elsewhere.push(request.headers.host);
      response.writeHead(200, { "access-control-allow-origin": "*" }).end("v1.claims.mac");
    } else files(request, response);
  });
  await new Promise<void>((done) => site.listen(0, "127.0.0.1", done));
  try {
    const sockets: string[] = [];
    const said: string[] = [];
    page.on("websocket", (ws) => sockets.push(ws.url()));
    page.on("console", (m) => said.push(m.text()));
    await openPage(page, `http://127.0.0.1:${(site.address() as AddressInfo).port}/`);
    await expect(page.locator(".pg-run")).toContainText(`Run on ${new URL(server.url).host}`);
    await page.locator(".pg-run").click();
    // The browser's own variant takes over.
    await expect(page.locator(".pg-output")).toHaveAttribute("data-status", "ok");
    expect(said.join("\n")).toContain("the site's ticket endpoint failed: /ticket: ");
    expect({ elsewhere, sockets }).toEqual({ elsewhere: [], sockets: [] });
  } finally {
    site.closeAllConnections();
    site.close();
  }
});
