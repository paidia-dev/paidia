import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { MAX_ELEMENTS } from "./html.ts";
import { policiesFirst, policyFirst } from "./policy-first.ts";

describe("a page's meta policy on a host with no headers", () => {
  const policy = `<meta http-equiv="content-security-policy" content="default-src 'none'; script-src 'self' 'sha256-a=';">`;
  const other = `<meta content="img-src 'self'" http-equiv='Content-Security-Policy' />`;

  test.each([
    [
      "goes before the head's other elements, after the encoding",
      `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><!-- a --><title>T</title><script>1</script>${policy}</head><body>x</body></html>`,
      `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><!-- a -->${policy}<title>T</title><script>1</script></head><body>x</body></html>`,
    ],
    [
      "takes the encoding with it, which counts only near the start",
      `<html><head><title>T</title><meta charset="utf-8">${policy}</head></html>`,
      `<html><head><meta charset="utf-8">${policy}<title>T</title></head></html>`,
    ],
    [
      "moves every policy, in order, each as it was",
      `<head><title>T</title>${policy}<style>a</style>${other}</head>`,
      `<head>${policy}${other}<title>T</title><style>a</style></head>`,
    ],
    [
      "in a page with no head tag",
      `<title>T</title>${policy}<p>x</p>`,
      `${policy}<title>T</title><p>x</p>`,
    ],
  ])("%s", (_, page, moved) => {
    expect(policyFirst(page)).toBe(moved);
    expect(policyFirst(moved)).toBe(moved);
  });

  test("a page stays as it is where its policy is first, and where it enforces none", () => {
    for (const page of [
      `<head>${policy}<meta charset="utf-8"><title>T</title>${other}</head>`,
      "<head><title>T</title></head>",
      `<head><title>T</title><!-- ${policy} --><template>${policy}</template><script>"${policy}"</script></head><body>${policy}</body>`,
      `<head><title>T</title><meta http-equiv="content-security-policy-report-only" content="x"></head>`,
    ])
      expect(policyFirst(page)).toBe(page);
  });

  /** A layout's `<meta name="description">` with a page's text in it: Astro escapes `&` and the quote. */
  const described = [
    (text: string) => `<meta name="description" content="${text.replaceAll('"', "&quot;")}">`,
    (text: string) => `<meta name='description' content='"${text.replaceAll("'", "&#39;")}'>`,
  ];
  const texts = [
    "Write http-equiv=content-security-policy content='base-uri x' >",
    "Lists with a > b. <meta http-equiv=refresh content='0;url=/evil/' title='http-equiv=content-security-policy '>",
    "How charset=utf-8 is written, and why a > b",
    "a > b <meta charset=x http-equiv=refresh content='0;url=/evil/'>",
    "see charset=x",
    "</style></script></template><meta http-equiv=content-security-policy content='img-src x;",
    "</style></script></template><meta http-equiv=content-security-policy content='img-src x'>",
  ];
  /** What a reader of its own rules loses its step at. */
  const before = [
    "",
    "<template><svg><style/></svg></template>",
    '<script>a="<!-- <!--> <script>"</script>',
  ];
  const pages = texts.flatMap((text) =>
    described.flatMap((write) => before.map((start) => [text, start + write(text)] as const)),
  );

  test.each(pages)("text in an attribute is no element: %s", (_, description) => {
    // The policy last, as Astro writes it: only the policy moves.
    const last = `<!doctype html><html><head><title>T</title>${description}<script>1</script>${policy}</head><body><p>x</p></body></html>`;
    expect(policyFirst(last)).toBe(last.replace(policy, "").replace("<title>", `${policy}<title>`));
    const first = `<html><head>${policy}<title>T</title>${description}</head><body><p>x</p></body></html>`;
    expect(policyFirst(first)).toBe(first);
  });

  test("a site's pages: one that is not UTF-8 stays as it is and is named, one that is not read is an error", async () => {
    const site = await mkdtemp(join(tmpdir(), "policies-"));
    const page = Buffer.from(
      `<title>caf\u00e9</title>${policy}<paidia-playground></paidia-playground>`,
      "latin1",
    );
    const files = {
      "latin1.html": page,
      "utf8.html": Buffer.from(page.toString("latin1")),
      // What an island of Astro has not shown yet: a script of the page brings it to life.
      "island.html": Buffer.from(
        `<title>T</title>${policy}<astro-island><template data-astro-template><paidia-playground></paidia-playground></template></astro-island>`,
      ),
      // Nothing would move: it holds no playground.
      "none.html": Buffer.from(`<title>caf\u00e9</title>${policy}`, "latin1"),
    };
    for (const [name, bytes] of Object.entries(files)) await writeFile(join(site, name), bytes);
    expect(await policiesFirst(site)).toEqual({
      moved: ["island.html", "utf8.html"],
      notUtf8: ["latin1.html"],
    });
    expect(await readFile(join(site, "latin1.html"))).toEqual(page);
    expect(await readFile(join(site, "utf8.html"), "utf8")).toMatch(
      /^<meta [^>]*><title>caf\u00e9</,
    );
    const many = `<title>T</title>${policy}<paidia-output></paidia-output>${"<br>".repeat(MAX_ELEMENTS)}`;
    await writeFile(join(site, "many.html"), many);
    await expect(policiesFirst(site)).rejects.toThrow(
      /^many\.html holds more than 500000 elements/,
    );
  });
});
