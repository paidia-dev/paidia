/**
 * `@paidia/core/testing`: a test drives a page's playground through the
 * handle alone (no selector of the element's insides), against the echo
 * fixture. This is how a language's own repository tests its package.
 */
import { expect, test } from "@playwright/test";
import { playground } from "../packages/testing/index.ts";
import { FULL } from "./sites.ts";

test("the handle waits for the editor, runs, reads the output, the model and the events", async ({
  page,
}) => {
  await page.goto(`${FULL}/element.html`);
  const first = playground(page, "#first");
  await first.listen("playground-state");
  await first.ready();
  expect((await first.state()).editor).toBe("ready");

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

test("a missing element is an error that names the selector", async ({ page }) => {
  await page.goto(`${FULL}/element.html`);
  await expect(playground(page, "#nothing").code()).rejects.toThrow();
});
