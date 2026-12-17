/**
 * The renderer frame, measured (docs/plan.md D105). A package's renderer module runs in
 * a document, where Content-Security-Policy does not govern every channel: WebRTC is
 * outside it in every engine, and resource hints and windows are partly. A hostile
 * renderer (`tests/packages/escape-renderer`) tries each, and two servers of this test,
 * a UDP one that answers as a STUN server would not (it only listens) and a TCP one,
 * say what reached them. The frame is served with the full headers and with none. The
 * `renderers` switch's own checks are here too (D119): a package's renderer draws where the
 * site says so, the build records it, and foreign code on that page runs at the default table.
 */
import { createSocket } from "node:dgram";
import { createServer } from "node:net";
import { networkInterfaces } from "node:os";
import { checkAttempts, escapeRows, escapeTable, sharePayload } from "./escape-table.ts";
import { RENDERERS_FULL, RENDERERS_NONE } from "./sites.ts";
import { expect, type Page, test } from "@playwright/test";

// The directory built for package renderers (tests/prepare.ts): the default build has none that run.
const SITES = { "full headers": RENDERERS_FULL, "no headers": RENDERERS_NONE } as const;

/**
 * The address the servers answer on: the machine's first external IPv4 address when it has
 * one (Firefox sends no STUN request to loopback), else loopback.
 */
const host =
  Object.values(networkInterfaces())
    .flat()
    .find((a) => a?.family === "IPv4" && !a.internal)?.address ?? "127.0.0.1";

/** A UDP socket and a TCP server: what each was sent. */
async function listeners() {
  const udp: { bytes: number; stun: boolean }[] = [];
  const tcp: string[] = [];
  const socket = createSocket("udp4");
  socket.on("message", (message) =>
    udp.push({
      bytes: message.length,
      // A STUN message: the top two bits of the first byte are zero; the magic cookie follows.
      stun: message.length >= 20 && message.readUInt32BE(4) === 0x2112a442,
    }),
  );
  await new Promise<void>((resolve) => socket.bind(0, host, resolve));
  const server = createServer((connection) => {
    tcp.push("connection");
    connection.on("data", (chunk) => {
      const line = /^[A-Z]+ \S+/.exec(chunk.toString("latin1"))?.[0];
      if (line) tcp.push(line);
    });
    connection.on("error", () => {});
    setTimeout(() => connection.destroy(), 1000);
  });
  await new Promise<void>((resolve) => server.listen(0, host, resolve));
  return {
    udp,
    tcp,
    udpPort: socket.address().port,
    tcpPort: (server.address() as { port: number }).port,
    close: async () => {
      socket.close();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

/**
 * Runs the probe, or with `item: "html"` makes the package output HTML for the built-in
 * renderer, and returns the probe's rows and what the servers saw.
 */
async function probe(page: Page, site: string, options: { only?: string; item?: string } = {}) {
  const { only = "", item = "probe" } = options;
  const heard = await listeners();
  try {
    await page.goto(`${site}/escape-renderer.html`);
    await page.evaluate(
      ([udp, tcp, address, one, kind]) => {
        (document.getElementById("p") as HTMLElement & { value: string }).value =
          `host=${address} udp=${udp} tcp=${tcp} only=${one} item=${kind}`;
      },
      [heard.udpPort, heard.tcpPort, host, only, item] as const,
    );
    await page.locator("#p .pg-run").click();
    if (item === "navigate") return { rows: [], udp: [...heard.udp], tcp: [...heard.tcp] };
    const frame = page.frameLocator("#p iframe.pg-render-frame");
    let rows: [string, string][] = [];
    if (item === "html" || item === "meta") {
      await expect(frame.locator("#html-output")).toHaveText("HTML output", { timeout: 30_000 });
    } else {
      const result = frame.locator("html[data-done=true] #probe-result");
      await expect(result).toBeAttached({ timeout: 30_000 });
      rows = JSON.parse((await result.textContent()) ?? "[]") as [string, string][];
    }
    // Hints and a gathering that began late may still reach a server.
    await page.waitForTimeout(1500);
    return { rows, udp: [...heard.udp], tcp: [...heard.tcp] };
  } finally {
    await heard.close();
  }
}

// What the measurement found (docs/plan.md D105). Chromium, Firefox and WebKit all let a
// renderer send STUN requests to any address from an RTCPeerConnection, whatever the frame's
// policy says; the renderer frame removes the constructors before the module runs, and the
// nested frames and windows it could take them from are refused. WebKit opens a TCP
// connection for `<link rel=preconnect>` whatever the policy says: nothing in a header or
// meta tag stops that for a package's own renderer, so it stays open there (the built-in
// `text/html` renderer drops `<link>`). `rel=dns-prefetch` cannot be seen from a test server.
for (const [mode, site] of Object.entries(SITES)) {
  test(`${mode}: a hostile renderer reaches no address but WebKit's preconnect`, {
    tag: "@cross-browser",
  }, async ({ page, browserName }) => {
    const seen = await probe(page, site);
    console.log(`RENDERER ${browserName} ${mode} ${JSON.stringify({ host, ...seen })}`);
    expect(seen.rows.length).toBeGreaterThan(8);
    const outcomes = Object.fromEntries(seen.rows);
    expect(seen.udp, "UDP packets to the test's STUN port").toEqual([]);
    expect(seen.tcp.filter((line) => line !== "connection")).toEqual([]);
    expect(seen.tcp.length, "TCP connections: only WebKit's preconnect").toBeLessThanOrEqual(
      browserName === "webkit" ? 1 : 0,
    );
    for (const attempt of [
      "RTCPeerConnection to a STUN server",
      "RTCPeerConnection from a nested about:blank frame",
      "window.open",
      "top navigation",
      "a nested about:blank frame",
      "fetch",
      "fetch from a nested about:blank frame",
      "WebSocket",
      "image",
      "a nested blob: worker",
    ])
      expect(outcomes[attempt], attempt).toMatch(/^blocked/);
  });

  test(`${mode}: the built-in HTML renderer opens no connection for a <link>`, {
    tag: "@cross-browser",
  }, async ({ page, browserName }) => {
    const seen = await probe(page, site, { item: "html" });
    console.log(`HTML ${browserName} ${mode} ${JSON.stringify({ host, ...seen })}`);
    expect(seen.udp).toEqual([]);
    expect(seen.tcp).toEqual([]);
  });

  // `<meta http-equiv=refresh>` and `<base>` are dropped as `<link>` is: the frame is not
  // navigated to a host the worker names (D105).
  test(`${mode}: a meta refresh in text/html reaches no server`, {
    tag: "@cross-browser",
  }, async ({ page, browserName }) => {
    const seen = await probe(page, site, { item: "meta" });
    console.log(`META ${browserName} ${mode} ${JSON.stringify({ host, ...seen })}`);
    expect(seen.tcp).toEqual([]);
    await expect(page.frameLocator("#p iframe.pg-render-frame").locator("#html-output")).toHaveText(
      "HTML output",
    );
  });

  // A renderer frame loads one document: one that loads a second is removed, and its item shows
  // the text alternative (D105).
  test(`${mode}: a renderer frame that navigates is removed`, {
    tag: "@cross-browser",
  }, async ({ page }) => {
    await probe(page, site, { item: "navigate" });
    await expect(page.locator("#p .pg-item-unknown")).toHaveCount(1);
    await expect(page.locator("#p iframe.pg-render-frame")).toHaveCount(0);
  });
}

test("measure: each resource hint alone, in a package's own renderer", {
  tag: "@cross-browser",
}, async ({ page, browserName }) => {
  const seen: Record<string, string[]> = {};
  for (const [only, name] of [
    ["2", "dns-prefetch"],
    ["3", "preconnect"],
    ["4", "prefetch"],
  ] as const)
    seen[name] = (await probe(page, RENDERERS_FULL, { only })).tcp;
  console.log(`HINT ${browserName} ${JSON.stringify(seen)}`);
  expect(seen["dns-prefetch"]).toEqual([]);
  expect(seen["prefetch"]).toEqual([]);
  expect(seen["preconnect"]?.length ?? 0).toBeLessThanOrEqual(browserName === "webkit" ? 1 : 0);
});

const site = RENDERERS_FULL;

test("a package's own renderer draws where the site says so, in a frame of its own", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.goto(`${site}/renderers.html`);
  const rich = page.locator("#rich");
  await expect(rich.locator(".cm-content")).toBeVisible();
  await rich.locator(".pg-run").click();
  await expect(rich.locator(".pg-output")).toContainText("echo");
  await rich.locator(".pg-tab", { hasText: "Rich" }).click();
  // The build says `renderers: "package"` and the page configures the same (D109 row 12).
  await expect(rich.locator("iframe.pg-render-frame")).toHaveCount(2);
  await expect(rich.locator(".pg-item-unknown")).toHaveCount(0);
  const index = (await (await fetch(`${site}/index.json`)).json()) as {
    sandbox: { network?: string[]; renderers?: string; frames?: unknown };
  };
  expect(index.sandbox).toEqual({ renderers: "package" });
});

test("foreign code on a page with package renderers runs at the default table", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.goto(`${site}/renderers.html`);
  const link = await sharePayload(page, "escape", "go");
  await page.goto("about:blank");
  await page.goto(`${site}/renderers.html#pg.linked=${link}`);
  await expect(page.locator("#linked .cm-content")).toContainText("go");
  checkAttempts(await escapeRows(page, "#linked"), escapeTable("frame"));
});

test("foreign code's items reach only the built-in views and renderer, whatever `renderers` says", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.goto(`${site}/renderers.html`);
  const link = await sharePayload(page, "echo", 'echo "foreign"');
  await page.goto("about:blank");
  await page.goto(`${site}/renderers.html#pg.rich=${link}`);
  const rich = page.locator("#rich");
  await expect(rich.locator(".cm-content")).toContainText("foreign");
  await rich.locator(".pg-run").click();
  await expect(rich.locator(".pg-output")).toContainText("echo");
  await rich.locator(".pg-tab", { hasText: "Rich" }).click();
  // `text/html` is drawn by the built-in renderer; the package's own kind shows its text.
  await expect(rich.locator("iframe.pg-render-frame")).toHaveCount(1);
  await expect(rich.locator(".pg-item-unknown")).toHaveCount(1);
});
