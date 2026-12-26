/**
 * Proof states in a static page (docs/plan.md D199) on the steps test package: the build wrote the
 * goals after each sentence into a file beside the page (`tests/prepare.ts`, `goals/`). The
 * reader's presses of Step are answered from it, with the same controls and view, and no engine
 * starts while the code is as published; after an edit the engine answers as for any text.
 */
import { readFile, readdir, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { echoEngines, echoPackage } from "../packages/build/fixtures.ts";
import { startEngineServer } from "../packages/remote/testing.ts";
import { openPage, startTestServer } from "../packages/testing/index.ts";
import { FULL } from "./sites.ts";

test.use({ actionTimeout: 15_000 });

/** The end of the checked code, an offset of the reader's code; null while nobody steps. */
const checkedEnd = (el: Locator) =>
  el.evaluate(async (e) => {
    type Pg = { snapshot: { checked?: { to: number } } };
    const pg = await (e as unknown as { ready: Promise<Pg> }).ready;
    return pg.snapshot.checked?.to ?? null;
  });

/** What the page asks of its site, by the part of the address that tells. */
function watching(page: Page) {
  const asked: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (/paidia-states\/|\/blobs\//.test(url)) asked.push(url.slice(url.lastIndexOf("/") + 1));
  });
  return {
    states: () => asked.filter((name) => name.endsWith(".json")).length,
    // The package's files are `/blobs/<hash>.js`, the worker among them.
    workers: () => asked.filter((name) => name.endsWith(".js")).length,
  };
}

test("a step is answered from the published states with no engine; an edit leaves it to the engine", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const seen = watching(page);
  await openPage(page, `${FULL}/goals/`);
  const g = page.locator("#g");
  const step = g.getByRole("button", { name: "Step", exact: true });
  await expect(step).toBeEnabled();
  // The page costs nothing more until the first press: the file is not fetched, no engine started.
  expect(seen.states()).toBe(0);

  await step.click();
  await expect.poll(() => checkedEnd(g)).toBe(8);
  await expect(g.locator(".pg-item-goals")).toBeVisible();
  await step.click();
  await expect.poll(() => checkedEnd(g)).toBe(17);
  await expect(g.locator(".pg-item-goals")).toContainText("n : nat");
  await expect(g.locator(".pg-item-goals")).toContainText("m : nat");
  await g.getByRole("button", { name: "Step back" }).click();
  await expect.poll(() => checkedEnd(g)).toBe(8);
  await expect(g.locator(".pg-item-goals")).not.toContainText("m : nat");
  expect(seen.states()).toBe(1);
  expect(seen.workers()).toBe(0);

  // The code is no longer the published one: the engine answers, as for any text.
  await g.locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("intro k.\n");
  await step.click();
  await expect.poll(() => checkedEnd(g)).toBe(17);
  await expect.poll(() => seen.workers()).toBeGreaterThan(0);
  await step.click();
  await step.click();
  await expect(g.locator(".pg-item-goals")).toContainText("k : nat");
});

test("states of another origin are not read, and with no engine an edited proof says so", async ({
  page,
}) => {
  const foreign: string[] = [];
  page.on("request", (request) => {
    if (request.url().startsWith("http://127.0.0.1:9/")) foreign.push(request.url());
  });
  await page.route(/\/goals\/$/, async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(
      /"src":"[^"]*"/,
      '"src":"http://127.0.0.1:9/s.json"',
    );
    await route.fulfill({ response, body });
  });
  const seen = watching(page);
  await openPage(page, `${FULL}/goals/`);
  const g = page.locator("#g");
  await g.getByRole("button", { name: "Step", exact: true }).click();
  // The engine answers: it is the only one that can.
  await expect.poll(() => checkedEnd(g)).toBe(8);
  expect(seen.workers()).toBeGreaterThan(0);
  expect(foreign).toEqual([]);
});

test("a proof with no engine to answer after an edit says what the reader has", async ({
  page,
}) => {
  await page.route("**/blobs/**", (route) => route.abort());
  await openPage(page, `${FULL}/goals/`);
  const g = page.locator("#g");
  const step = g.getByRole("button", { name: "Step", exact: true });
  await step.click();
  await expect.poll(() => checkedEnd(g)).toBe(8);
  await g.locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("intro k.\n");
  await step.click();
  await expect(g.locator(".pg-status")).toBeVisible();
  await expect(g.locator(".pg-dated")).toContainText("out of date");
});

test("a language that runs on a remote only shows its proof on a site with none, and says so after an edit", async ({
  page,
}) => {
  const seen = watching(page);
  const asked: string[] = [];
  page.on("dialog", (dialog) => asked.push(dialog.message()));
  await openPage(page, `${FULL}/goals-remote/`);
  const g = page.locator("#g");
  const step = g.getByRole("button", { name: "Step", exact: true });
  await expect(step).toBeEnabled();
  // At rest the page says nothing of a language that cannot run here: the proof can be read.
  await expect(g.locator(".pg-status")).toHaveCount(0);
  await step.click();
  await expect.poll(() => checkedEnd(g)).toBe(8);
  await step.click();
  await expect.poll(() => checkedEnd(g)).toBe(17);
  await expect(g.locator(".pg-item-goals")).toContainText("m : nat");
  await g.getByRole("button", { name: "Step back" }).click();
  await expect.poll(() => checkedEnd(g)).toBe(8);
  // The cursor is at the start of the code.
  await g.getByRole("button", { name: "Step to cursor" }).click();
  await expect.poll(() => checkedEnd(g)).toBe(0);
  await step.click();
  await expect.poll(() => checkedEnd(g)).toBe(8);
  await expect(g.locator(".pg-status")).toHaveCount(0);
  await expect(g.locator(".pg-dated")).not.toContainText("out of date");
  expect(seen.states()).toBe(1);
  expect(seen.workers()).toBe(0);
  expect(asked).toEqual([]);
  // After an edit nothing can check the text: the page says what the reader has.
  await g.locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("k");
  await step.click();
  await expect(g.locator(".pg-status")).toContainText("cannot run here");
  await expect(g.locator(".pg-dated")).toContainText("out of date");
  // The text is the page's again: the file answers, and both words go.
  await g.locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Backspace");
  await step.click();
  await expect(g.locator(".pg-status")).toHaveCount(0);
  await expect(g.locator(".pg-dated")).not.toContainText("out of date");
  await expect(g.locator(".pg-item-goals")).toContainText("n : nat");
});

/** A port no server listens on now. */
const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });

test("on a site with a remote an edited proof asks the reader, and never says the language cannot run here", async ({
  page,
}) => {
  const dir = process.env["E2E_DIR"] ?? join(import.meta.dirname, "..", ".cache", "e2e");
  const [name] = await readdir(join(dir, "goals-remote", "paidia-states"));
  const html = await readFile(join(dir, "goals-remote", "index.html"), "utf8");
  const documentHash = /"documentHash":"([^"]*)"/.exec(html)?.[1] ?? "";
  // It holds another package's engine: the page asks before it finds that out.
  const engines = await echoEngines(await echoPackage());
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const remote = await startEngineServer({ engines: [engines], origins: [origin] });
  const server = await startTestServer({
    dir,
    port,
    remote: { url: remote.url, ticket: () => remote.ticket() },
  });
  try {
    const sockets: string[] = [];
    page.on("websocket", (ws) => sockets.push(ws.url()));
    await openPage(page, `${server.url}/`);
    const code = "intro n.\nintro m.\nsimpl.";
    await page.evaluate(
      async ([code, src, documentHash]) => {
        await window.harness.playground("steps-remote", "a", {
          code,
          remote: true,
          toolbar: ["step-back", "step", "step-to", "run"],
        });
        window.harness.publish("a", { states: 1, src, documentHash: documentHash as string });
      },
      [code, `${server.url}/goals-remote/paidia-states/${name}`, documentHash] as const,
    );
    const pane = page.locator("#a");
    const step = pane.getByRole("button", { name: "Step", exact: true });
    await step.click();
    await expect(pane.locator(".pg-item-goals")).toContainText("n : nat");
    await expect(pane).not.toContainText("cannot run here");
    // The text is edited: the engine would answer, on the remote, and the reader is asked first.
    await pane.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("k");
    await step.click();
    await expect(pane.getByRole("button", { name: /Run on 127\.0\.0\.1/ })).toBeVisible();
    // A step runs nothing, and the question's button says so.
    await expect(pane.locator(".pg-remote-send")).toHaveText(/^Check code on 127\.0\.0\.1/);
    await expect(pane).not.toContainText("cannot run here");
    expect(sockets).toEqual([]);
  } finally {
    await server.close();
    await remote.close();
    await rm(engines, { recursive: true, force: true });
  }
});
