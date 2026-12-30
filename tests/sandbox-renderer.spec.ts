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
import { RENDERERS_FULL, RENDERERS_NONE, openPage } from "./sites.ts";
import { expect, type FrameLocator, type Page, test } from "@playwright/test";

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

/** Where links go in these tests: Firefox opens no connection ahead to an address of the local network. */
const LOOPBACK = "127.0.0.1";

/**
 * `test` with a Firefox that connects ahead, as readers' does: for a `<link rel=preconnect>`, and as a link is pressed,
 * before it follows it. Playwright turns that off. It connects to loopback alone here, so a test of it listens there
 * (`LOOPBACK`); the others keep Playwright's value, or what they see would depend on the machine's address (D105).
 */
const aheadTest = test.extend({
  page: async ({ page, playwright, browserName, launchOptions }, use) => {
    if (browserName !== "firefox") {
      await use(page);
      return;
    }
    const browser = await playwright.firefox.launch({
      ...launchOptions,
      firefoxUserPrefs: { "network.http.speculative-parallel-limit": 20 },
    });
    await use(await browser.newPage());
    await browser.close();
  },
});

/** A UDP socket and a TCP server at an address: what each was sent. */
async function listeners(host: string) {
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

/** The renderer's document in the item's frame: the renderer frame holds it in a nested one (D105). */
const renderer = (page: Page, frame = "#p iframe.pg-render-frame"): FrameLocator =>
  page.frameLocator(frame).frameLocator("iframe");

/**
 * Runs the probe, or with `item` makes the package output another item (`html`, `meta`, `link`:
 * HTML for the built-in renderer; `navigate`: a renderer that navigates in the way `only` names), in the renderer frame or
 * with `frame: "wasm"` in the one that allows WebAssembly (D273), and returns the probe's
 * rows and what the servers saw. `act` acts on the drawn item before the servers are read. The servers listen at
 * `address`: for a link and a navigation loopback, for the others `host`, unless it is given.
 */
async function probe(
  page: Page,
  site: string,
  options: {
    only?: string;
    item?: string;
    frame?: "" | "wasm";
    address?: string;
    act?: (frame: FrameLocator) => Promise<void>;
  } = {},
) {
  const { only = "", item = "probe", frame: allowed = "" } = options;
  const { address = item === "link" || item === "navigate" ? LOOPBACK : host } = options;
  const heard = await listeners(address);
  try {
    await openPage(page, `${site}/escape-renderer.html`);
    await page.evaluate(
      ([udp, tcp, address, one, kind, allowed]) => {
        (document.getElementById("p") as HTMLElement & { value: string }).value =
          `host=${address} udp=${udp} tcp=${tcp} only=${one} item=${kind} frame=${allowed}`;
      },
      [heard.udpPort, heard.tcpPort, address, only, item, allowed] as const,
    );
    await page.locator("#p .pg-run").click();
    const frame = renderer(page);
    let rows: [string, string][] = [];
    if (item === "navigate") {
      await expect(
        page.locator("#p iframe.pg-render-frame, #p .pg-item-unknown").first(),
      ).toBeAttached({ timeout: 30_000 });
    } else if (item === "html" || item === "meta" || item === "link" || item === "srcdoc") {
      await expect(frame.locator("#html-output")).toHaveText("HTML output", { timeout: 30_000 });
    } else {
      const result = frame.locator("html[data-done=true] #probe-result");
      await expect(result).toBeAttached({ timeout: 30_000 });
      rows = JSON.parse((await result.textContent()) ?? "[]") as [string, string][];
    }
    await options.act?.(frame);
    // Hints, navigations and a gathering that began late may still reach a server.
    await page.waitForTimeout(1500);
    return { rows, udp: [...heard.udp], tcp: [...heard.tcp] };
  } finally {
    await heard.close();
  }
}

// What the measurement found (docs/plan.md D105). Chromium, Firefox and WebKit all let a
// renderer send STUN requests to any address from an RTCPeerConnection, whatever the frame's
// policy says; the renderer frame removes the constructors before the module runs, windows are
// refused, and a frame it nests is another opaque origin, where no script of its own loads. WebKit opens a TCP
// connection for `<link rel=preconnect>` whatever the policy says: nothing in a header or
// meta tag stops that for a package's own renderer, so it stays open there (the built-in
// `text/html` renderer drops `<link>`). Firefox does too with its own settings, which Playwright changes: a test of
// its own below runs Firefox with them. `rel=dns-prefetch` cannot be seen from a test server.
//
// The frame for a renderer that compiles WebAssembly (D273) lets it do that and nothing else: each attempt of its own and
// each navigation comes to the same in both.
const FRAMES = [
  { frame: "", which: "" },
  { frame: "wasm", which: " in the frame that allows WebAssembly" },
] as const;

for (const [mode, site] of Object.entries(SITES)) {
  for (const { frame, which } of FRAMES)
    test(`${mode}: a hostile renderer${which} reaches no address but WebKit's preconnect`, {
      tag: "@cross-browser",
    }, async ({ page, browserName }) => {
      const seen = await probe(page, site, { frame });
      console.log(`RENDERER ${browserName} ${mode} ${frame} ${JSON.stringify({ host, ...seen })}`);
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
        "RTCPeerConnection from a nested srcdoc frame's blob: script",
        "eval",
        "new Function",
      ])
        expect(outcomes[attempt], attempt).toMatch(/^blocked/);
      expect(outcomes["WebAssembly"]).toMatch(frame === "wasm" ? /^ALLOWED/ : /^blocked/);
    });

  test(`${mode}: the built-in HTML renderer opens no connection for a <link>`, {
    tag: "@cross-browser",
  }, async ({ page, browserName }) => {
    const seen = await probe(page, site, { item: "html" });
    console.log(`HTML ${browserName} ${mode} ${JSON.stringify({ host, ...seen })}`);
    expect(seen.udp).toEqual([]);
    expect(seen.tcp).toEqual([]);
  });

  // A `<link>` inside the `srcdoc` of an `<iframe>` of the page is out of the drawn document's
  // reach until the attribute is, and Chromium connects for a frame's address before the policy refuses
  // it: the drawn page takes both out (D202).
  test(`${mode}: an iframe of text/html opens no connection, by its address or a <link> in its srcdoc`, {
    tag: "@cross-browser",
  }, async ({ page, browserName }) => {
    const seen = await probe(page, site, { item: "srcdoc" });
    console.log(`SRCDOC ${browserName} ${mode} ${JSON.stringify({ host, ...seen })}`);
    expect(seen.udp).toEqual([]);
    expect(seen.tcp).toEqual([]);
  });

  // The renderer runs in a frame nested in the renderer frame, whose policy (`default-src
  // 'none'`) refuses every navigation of it: a meta refresh (the built-in renderer also drops
  // `<meta>` and `<base>`), a `location` a renderer sets, a link the reader clicks (D105).
  test(`${mode}: a meta refresh in text/html reaches no server`, {
    tag: "@cross-browser",
  }, async ({ page, browserName }) => {
    const seen = await probe(page, site, { item: "meta" });
    console.log(`META ${browserName} ${mode} ${JSON.stringify({ host, ...seen })}`);
    expect(seen.tcp).toEqual([]);
    await expect(renderer(page).locator("#html-output")).toHaveText("HTML output");
  });

  // A package's own renderer, which only a site that lowered `renderers` runs. The policy refuses each of
  // these navigations, but Chromium connects to the host before it asks the policy, and for `<link rel=prerender>` it
  // sends a whole request without asking. The header `Connection-Allowlist: ()` of the renderer frame stops both
  // (docs/plan.md D232), and no `<meta>` can: on a host without headers both stay. Firefox and WebKit
  // connect in none of these ways.
  for (const { frame, which } of FRAMES)
    aheadTest(
      `${mode}: ${site === RENDERERS_FULL ? `a renderer's navigation or prerender hint${which} opens no connection` : `a renderer's navigation${which} sends no request, but Chromium's prerender hint does`}`,
      {
        tag: "@cross-browser",
      },
      async ({ page, browserName }) => {
        const seen: Record<string, string[]> = {};
        for (const way of ["location", "replace", "frame", "link", "refresh", "prerender"]) {
          const { tcp } = await probe(page, site, { item: "navigate", only: way, frame });
          await expect(page.locator("#p iframe.pg-render-frame"), way).toHaveCount(1);
          // Chromium may try a refused address again: what was heard, once each.
          seen[way] = [...new Set(tcp)];
        }
        console.log(`NAVIGATE ${browserName} ${mode} ${frame} ${JSON.stringify(seen)}`);
        const open = browserName === "chromium" && site === RENDERERS_NONE;
        const heard = open ? ["connection"] : [];
        expect(seen).toEqual({
          location: heard,
          replace: heard,
          frame: heard,
          link: heard,
          refresh: heard,
          prerender: open ? ["connection", "GET /navigate"] : [],
        });
      },
    );

  aheadTest(
    `${mode}: a link the reader clicks in text/html reaches no server`,
    {
      tag: "@cross-browser",
    },
    async ({ page, browserName }) => {
      const seen = await probe(page, site, {
        item: "link",
        act: async (frame) => {
          for (const id of ["html-link", "svg-link", "use-link", "label-link", "off-link"])
            for (const button of ["left", "middle"] as const)
              await frame.locator(`#${id}`).click({ button, force: true });
          await expect(frame.locator("#html-output")).toHaveText("HTML output");
        },
      });
      console.log(`LINK ${browserName} ${mode} ${JSON.stringify({ host, ...seen })}`);
      expect(seen.tcp).toEqual([]);
    },
  );

  // The renderer frame's own document is its one load: one that loads a second is removed, and
  // its item shows the text alternative (D105). No renderer can navigate it; the test does.
  test(`${mode}: a renderer frame whose document navigates is removed`, {
    tag: "@cross-browser",
  }, async ({ page }) => {
    await probe(page, site, {
      item: "html",
      act: async () => {
        const outer = await page.locator("#p iframe.pg-render-frame").elementHandle();
        await (await outer?.contentFrame())?.evaluate(() => {
          location.href = "about:blank";
        });
      },
    });
    await expect(page.locator("#p .pg-item-unknown")).toHaveCount(1);
    await expect(page.locator("#p iframe.pg-render-frame")).toHaveCount(0);
  });
}

// Without this, the test of a link's press above would hold in a Firefox that never connects ahead.
aheadTest(
  "a press on a plain link has Firefox connect before the click",
  {
    tag: "@cross-browser",
  },
  async ({ page, browserName }) => {
    aheadTest.skip(browserName !== "firefox", "the others connect when they follow the link");
    const heard = await listeners(LOOPBACK);
    try {
      await openPage(page, `${RENDERERS_NONE}/escape-renderer.html`);
      await page.evaluate((to) => {
        const link = Object.assign(document.createElement("a"), { id: "plain", href: to });
        link.textContent = "a plain link";
        link.addEventListener("click", (event) => event.preventDefault());
        document.body.prepend(link);
      }, `http://${LOOPBACK}:${heard.tcpPort}/`);
      await page.locator("#plain").click();
      await expect.poll(() => heard.tcp).toEqual(["connection"]);
    } finally {
      await heard.close();
    }
  },
);

// The author accepted this one connection (docs/plan.md D105), and nothing beside it: every attempt of the hostile
// renderer, in a Firefox with its own settings. Exactly one, so that a Firefox that never connects ahead fails too.
aheadTest(
  "a hostile renderer in a reader's Firefox opens the preconnect's connection and no other",
  {
    tag: "@cross-browser",
  },
  async ({ page, browserName }) => {
    aheadTest.skip(browserName !== "firefox", "the others have their own settings in every test");
    for (const [mode, site] of Object.entries(SITES)) {
      const seen = await probe(page, site, { address: LOOPBACK });
      console.log(`AHEAD ${browserName} ${mode} ${JSON.stringify(seen)}`);
      expect(seen.rows.length, mode).toBeGreaterThan(8);
      expect(seen.udp, mode).toEqual([]);
      expect(seen.tcp, mode).toEqual(["connection"]);
    }
  },
);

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
  await openPage(page, `${site}/renderers.html`);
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
  await openPage(page, `${site}/renderers.html`);
  const link = await sharePayload(page, "escape", "go");
  await page.goto("about:blank");
  await openPage(page, `${site}/renderers.html#pg.linked=${link}`);
  await expect(page.locator("#linked .cm-content")).toContainText("go");
  checkAttempts(await escapeRows(page, "#linked"), escapeTable("frame"));
});

test("foreign code's items reach only the built-in views and renderer, whatever `renderers` says", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${site}/renderers.html`);
  const link = await sharePayload(page, "echo", 'echo "foreign"');
  await page.goto("about:blank");
  await openPage(page, `${site}/renderers.html#pg.rich=${link}`);
  const rich = page.locator("#rich");
  await expect(rich.locator(".cm-content")).toContainText("foreign");
  await rich.locator(".pg-run").click();
  await expect(rich.locator(".pg-output")).toContainText("echo");
  await rich.locator(".pg-tab", { hasText: "Rich" }).click();
  // `text/html` is drawn by the built-in renderer; the package's own kind shows its text.
  await expect(rich.locator("iframe.pg-render-frame")).toHaveCount(1);
  await expect(rich.locator(".pg-item-unknown")).toHaveCount(1);
});
