/**
 * The kernel's wall in real browsers (docs/plan.md D111): after a run in a real frame, no
 * `MessagePort`, `HTMLIFrameElement` or window is reachable from a connection or a model
 * through their properties and getters.
 */
import { expect, test } from "@playwright/test";
import { FULL } from "./sites.ts";

test("a connection and a model reach no port, frame or window", { tag: "@cross-browser" }, async ({
  page,
}) => {
  await page.goto(`${FULL}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  const walk = await page.evaluate(() => window.harness.wall("echo", 'echo "wall"'));
  expect(walk).toEqual({ found: [], produced: "ok", ran: "ok" });
});
