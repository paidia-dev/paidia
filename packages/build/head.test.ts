import { describe, expect, test } from "vitest";
import { headOf, policyOf } from "./head.ts";
import { parse } from "./html.ts";

const P = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'">`;

describe("a page's head, as a browser builds it", () => {
  test.each([
    ["with no head tag", `${P}<p>x</p>`, 1, true],
    ["after the byte order mark a file keeps", `\ufeff<!doctype html>${P}`, 1, true],
    [
      "after the encoding, new and old",
      `<meta http-equiv=Content-Type content=x>${P}${P}`,
      2,
      true,
    ],
    ["after a title", `<head><title>T</title>${P}`, 1, false],
    ["after </head>, still in the head", `<head></head> ${P}<body>x`, 1, true],
    ["by a reference", `<meta http-equiv=content&#45;security-policy content=x>`, 1, true],
    [
      "that only reports",
      `<meta http-equiv=content-security-policy-report-only content=x>`,
      0,
      false,
    ],
    ["that is empty", `<meta http-equiv=content-security-policy content="">`, 0, false],
    ["after text", `<head>x${P}</head>`, 0, false],
    ["after text, with an end tag of nothing", `<head>x</undefined>${P}`, 0, false],
    [
      "in a comment, a script and a template",
      `<!--${P}--><script>${P}</script><template>${P}</template>`,
      0,
      false,
    ],
    ["in a <noscript>, text where scripts run", `<noscript><p>${P}</noscript>${P}`, 1, false],
    ["after whole elements of an <svg>", `<template><svg><title/></svg></template>${P}`, 1, false],
    ["after a script with two <!--", `<script>a="<!-- <!--> <script>"</script>${P}`, 1, false],
  ])("a policy %s", (_, page, policies, first) => {
    const head = headOf(parse(page));
    expect(head.policies).toHaveLength(policies);
    expect(head.first !== undefined && policyOf(head.first) !== undefined).toBe(first);
  });
});
