import { describe, expect, it } from "vitest";
import { Admission, byReader, mintToken, type Why, type WhyDocument } from "./admit.ts";

const doc = (over: Partial<WhyDocument> = {}): WhyDocument => ({
  provenance: "page",
  since: 0,
  code: "a()",
  text: "a()",
  builds: "page",
  ...over,
});
const why = (by: Why["by"], over: Partial<WhyDocument> = {}): Why => ({ by, document: doc(over) });

describe("admission (D105, D111)", () => {
  it("lets the page's own code and the reader's run, whoever asks", () => {
    const a = new Admission();
    expect(() => a.run(why("host"))).not.toThrow();
    expect(() => a.run(why("host", { provenance: "reader" }))).not.toThrow();
    expect(() => a.produce(why("host"), "a()")).not.toThrow();
  });

  it("refuses the site's run of foreign code until the reader ran that code, under that provenance", () => {
    const a = new Admission();
    const foreign = { provenance: "foreign" as const, since: 1, code: "evil()" };
    expect(() => a.run(why("host", foreign))).toThrow(
      expect.objectContaining({ code: "foreign-code" }),
    );
    a.run(why("reader", foreign));
    expect(() => a.run(why("host", foreign))).not.toThrow();
    // Other code, or the same code after the provenance changed, needs the reader again.
    expect(() => a.run(why("host", { ...foreign, code: "other()" }))).toThrow(/share link/);
    expect(() => a.run(why("host", { ...foreign, since: 2 }))).toThrow(/share link/);
  });

  it("never gates an output that follows the code, an action, sync or the language server", () => {
    const a = new Admission();
    const foreign = why("auto", { provenance: "foreign", builds: "foreign" });
    expect(() => a.run(foreign)).not.toThrow();
    expect(() => a.produce(foreign, "x")).not.toThrow();
    const host = why("host", { provenance: "foreign", builds: "foreign" });
    expect(() => a.action(host)).not.toThrow();
    expect(() => a.sync(host)).not.toThrow();
    expect(() => a.lsp(host)).not.toThrow();
  });

  it("hashes the composed document of a cell that builds on foreign code, and what the worker holds", () => {
    const a = new Admission();
    const built = { builds: "foreign" as const, text: "evil()\nb()" };
    expect(() => a.run(why("host", built))).toThrow(/a cell this one builds on/);
    a.produce(why("reader", built), "evil()\nb()");
    expect(() => a.produce(why("host", built), "evil()\nb()")).not.toThrow();
    // The caller's document is the one the reader ran, the worker's is not: refused.
    expect(() => a.produce(why("host", built), "worse()\nb()")).toThrow(
      /a cell this one builds on/,
    );
    // Another composed document needs the reader's run.
    expect(() => a.run(why("host", { ...built, text: "worse()\nb()" }))).toThrow(
      /a cell this one builds on/,
    );
  });

  it("takes a minted token as the reader, and nothing that only looks like one", () => {
    const token = mintToken();
    expect(byReader(token)).toBe(true);
    expect(byReader("reader")).toBe(true);
    expect(byReader("host")).toBe(false);
    expect(byReader({ reader: true })).toBe(false);
    expect(Object.isFrozen(token)).toBe(true);
    const a = new Admission();
    const foreign = { provenance: "foreign" as const, code: "evil()" };
    expect(() => a.run(why({ reader: true }, foreign))).toThrow(/share link/);
    a.run(why(token, foreign));
    expect(() => a.run(why("host", foreign))).not.toThrow();
  });
});
