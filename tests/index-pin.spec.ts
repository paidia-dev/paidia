/**
 * The pin of an `index.json` as `configure()` keeps it (docs/plan.md D109 row 19, D134): the kernel
 * hands it to `fetch` and checks nothing itself, so every spelling it keeps must be one by which the
 * browser refuses other bytes. A browser checks nothing for a spelling it does not read.
 */
import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import { FULL, openPage } from "./sites.ts";

/** Each spelling of a pin that `configure()` keeps (`config.test.ts`), for `bytes`. */
function spellings(bytes: Buffer): string[] {
  const [h256, h384, h512] = ["sha256", "sha384", "sha512"].map(
    (algorithm) => `${algorithm}-${createHash(algorithm).update(bytes).digest("base64")}`,
  ) as [string, string, string];
  const bare = (hash: string) => hash.replace(/=+$/, "");
  const url = (hash: string) => hash.replaceAll("+", "-").replaceAll("/", "_");
  return [h256, h384, h512, bare(h256), bare(h512), url(h384), `${h256} ${h384} ${h512}`];
}

test("a pin refuses other bytes in every spelling that is kept", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${FULL}/static.html`);
  const bytes = await (await page.request.get(`${FULL}/index.json`)).body();
  const passes = (pins: string[]) =>
    page.evaluate(
      (each) =>
        Promise.all(
          each.map((integrity) =>
            fetch("/index.json", { integrity }).then(
              () => true,
              () => false,
            ),
          ),
        ),
      pins,
    );
  const right = spellings(bytes);
  expect(await passes(right)).toEqual(right.map(() => true));
  expect(await passes(spellings(Buffer.from("other")))).toEqual(right.map(() => false));
});
