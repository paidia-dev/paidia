/**
 * `@paidia/core/testing`: a test drives a page's playground through the
 * handle alone (no selector of the element's insides), against the echo
 * fixture. This is how a language's own repository tests its package. And the
 * harness page (`packages.test-harness`) runs a playground through a remote the
 * test server names (`startTestServer({ remote })`, D162): the echo package's
 * engine on the unsafe-process supervisor, on loopback.
 */
import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { writeEngine } from "../packages/build/engines.ts";
import { startEngineServer } from "../packages/remote/testing.ts";
import { openPage, playground, startTestServer } from "../packages/testing/index.ts";
import { FULL, servePage } from "./sites.ts";

test("the handle waits for the editor, runs, reads the output, the model and the events", async ({
  page,
}) => {
  await openPage(page, `${FULL}/element.html`);
  const first = playground(page, "#first");
  await first.listen("playground-state");
  await first.ready();
  expect((await first.state()).editorReady).toBe(true);

  const run = await first.run("run");
  expect(run.status).toBe("ok");
  expect(JSON.stringify(run.items)).toContain("hello, ");

  // It does not touch the second playground.
  const second = playground(page, "#second");
  expect((await second.output("run")).status).toBe("idle");

  await first.setCode('echo "three"');
  expect(await first.code()).toBe('echo "three"');
  // `get` and `call` reach the model the element's `ready` resolves with.
  expect(await first.get("code")).toBe('echo "three"');
  expect((await first.call("output", "run")) as { status: string }).toMatchObject({ status: "ok" });
  expect(await first.diagnostics()).toEqual([]);
  const again = await first.run("run");
  expect(JSON.stringify(again.items)).toContain("three");
  expect((await first.events("playground-state")).length).toBeGreaterThan(0);
});

test("the guide's test of a program fails on a broken one, also where the server waits for the reader (D178)", async ({
  page,
}) => {
  await servePage(
    page,
    `${FULL}/broken.html`,
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>broken</title><script type="module" src="/element/define.js"></script></head><body><paidia-playground language="roles" base="/"></paidia-playground></body></html>`,
  );
  await openPage(page, `${FULL}/broken.html`);
  const p = playground(page);
  await p.ready();
  for (const [code, problems] of [
    ["!broken", ["a bang"]],
    ["fine", []],
    ["fine\n!broken", ["a bang"]],
  ] as const) {
    await p.setCode(code);
    expect((await p.run("run")).status).toBe("ok");
    expect(await p.diagnostics()).toEqual(
      problems.map((message) => expect.objectContaining({ message })),
    );
  }
});

test("a missing element is an error that names the selector", async ({ page }) => {
  await openPage(page, `${FULL}/element.html`);
  await expect(playground(page, "#nothing").code()).rejects.toThrow();
});

/** A port no server listens on now. */
const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });

test("the harness runs a playground through the remote its server names, once the reader agrees", async ({
  page,
}) => {
  const root = join(import.meta.dirname, "..");
  const dir = process.env["E2E_DIR"] ?? join(root, ".cache", "e2e");
  // The served echo package, with its worker files beside it, as an engine (tests/remote.spec.ts).
  const engines = await mkdtemp(join(tmpdir(), "e2e-testing-"));
  const packages = join(dir, "packages");
  const echo = (await readdir(packages)).find((name) => name.startsWith("echo."));
  if (!echo) throw new Error(`no echo package in ${packages}`);
  const pkg = join(engines, "package");
  await cp(join(packages, echo), pkg, { recursive: true });
  const fixture = join(root, "packages", "conformance", "fixtures", "echo");
  await cp(join(fixture, "server.js"), join(pkg, "server.js"));
  await cp(join(fixture, "data"), join(pkg, "data"), { recursive: true });
  await writeEngine(pkg, engines, {
    hosted: [process.execPath, join(root, "packages", "build", "cli.ts")],
  });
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
    await page.evaluate(() =>
      window.harness.playground("echo", "a", { code: "far", remote: true }),
    );
    // The default consent (D118): Run asks by naming the remote, and nothing went there yet.
    const host = `Run on ${new URL(remote.url).host}`;
    const run = page.locator("#a .pg-run");
    await expect(run).toHaveAccessibleName(host);
    expect(sockets).toEqual([]);
    // Its press is the reader's yes: the code runs there, and Run says Run again.
    await run.click();
    await expect(page.locator("#a .pg-output")).toHaveAttribute("data-status", "ok");
    await expect(page.locator("#a .pg-output")).toContainText("hello, far");
    expect(sockets).toEqual([remote.url]);
    expect(remote.sessions()).toBe(1);
    await expect(run).toHaveAccessibleName("Run");
    // A package with no browser variant asks the same on Run (a site's place for it, D162).
    await page.evaluate(() => window.harness.playground("remote-only", "b", { remote: true }));
    await expect(page.locator("#b .pg-run")).toHaveAccessibleName(host);
  } finally {
    await server.close();
    await remote.close();
    await rm(engines, { recursive: true, force: true });
  }
});
