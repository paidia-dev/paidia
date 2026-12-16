/**
 * A Playwright reporter for the gate's runs (modules/dev/e2e.nix, D146): the run fails when a test
 * skipped for an input the run should have given it. A spec that needs a built directory or site
 * skips without it and names the variable in its reason (`E2E_CONSUMER`, `PLAYGROUND_PACKAGES`,
 * …). Each check sets every variable its specs read, so such a skip means a spec landed in a run
 * that lacks its input, and would otherwise pass unnoticed. Skips for a browser's missing feature
 * name no variable and stay skips.
 */
import type { Reporter, TestCase, TestResult } from "@playwright/test/reporter";

/** A reason that names an input variable of the browser tests. */
const INPUT = /\b(?:E2E_[A-Z_]+|PLAYGROUND_PACKAGES)\b/;

export default class MissingInputs implements Reporter {
  readonly #missing = new Set<string>();

  onTestEnd(test: TestCase, result: TestResult): void {
    if (result.status !== "skipped") return;
    for (const { type, description } of [...test.annotations, ...result.annotations])
      if (type === "skip" && description !== undefined && INPUT.test(description))
        this.#missing.add(`${test.titlePath().filter(Boolean).join(" › ")}: ${description}`);
  }

  async onEnd(): Promise<{ status: "failed" } | undefined> {
    if (this.#missing.size === 0) return undefined;
    console.error(
      `${this.#missing.size} test(s) skipped for an input this run does not give:\n  ${[...this.#missing].join("\n  ")}`,
    );
    return { status: "failed" };
  }
}
