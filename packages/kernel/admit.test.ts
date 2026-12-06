import { afterEach, describe, expect, it } from "vitest";
import { Admission, mintAutorun, mintToken, type Why, type WhyDocument } from "./admit.ts";
import { configure } from "./config.ts";

const doc = (over: Partial<WhyDocument> = {}): WhyDocument => ({
  provenance: "page",
  since: 0,
  text: "a()",
  ...over,
});
const why = (by: Why["by"], over: Partial<WhyDocument> = {}): Why => ({ by, document: doc(over) });
const foreign = (text: string, since = 0) => ({ provenance: "foreign" as const, text, since });

afterEach(() => configure({ sandbox: { autorun: "marked" } }));

describe("admission (D105, D111, D115)", () => {
  it("lets the page's and the reader's text run, whoever asks", () => {
    const a = new Admission();
    expect(() => a.admit("run", why("host"))).not.toThrow();
    expect(() => a.admit("run", why("host", { provenance: "reader" }))).not.toThrow();
    expect(() => a.admit("check", why("host"))).not.toThrow();
  });

  it("refuses the site's run of foreign text until the reader admitted that text", () => {
    const a = new Admission();
    const token = mintToken();
    const link = foreign("evil()");
    expect(() => a.admit("run", why("host", link))).toThrow(
      expect.objectContaining({ code: "foreign-code" }),
    );
    a.admit("run", why(token, link));
    expect(() => a.admit("run", why("host", link))).not.toThrow();
    // Other text needs the reader again, and so does the language server on it.
    expect(() => a.admit("run", why("host", foreign("other()")))).toThrow(/share link/);
    expect(() => a.admit("check", why("host", foreign("other()")))).toThrow(/Activate/);
  });

  it("admits per class: a check does not let the host run, a run includes a check", () => {
    const a = new Admission();
    const token = mintToken();
    const link = foreign("evil()");
    a.admit("check", why(token, link));
    expect(() => a.admit("check", why("host", link))).not.toThrow();
    expect(() => a.admit("run", why("host", link))).toThrow(/share link/);
    a.admit("run", why(token, link));
    expect(() => a.admit("check", why("host", link))).not.toThrow();
  });

  it("admits the text it hashes, not a name the caller gives it", () => {
    const a = new Admission();
    a.admit("run", why(mintToken(), foreign("evil()")));
    expect(a.admitted("run", "evil()")).toBe(true);
    expect(a.admitted("run", "evil() ")).toBe(false);
    expect(a.admitted("check", "evil()")).toBe(true);
  });

  it("refuses the old strings and anything that is not an event", () => {
    const a = new Admission();
    expect(() => a.admit("run", why("reader" as never, foreign("x")))).toThrow(/is gone/);
    expect(() => a.admit("run", why("auto" as never, foreign("x")))).toThrow(/is gone/);
    for (const forged of [
      {},
      { isTrusted: true, type: "click", timeStamp: 0 },
      { nativeEvent: { isTrusted: true } },
      { reader: true },
    ])
      expect(() => a.admit("run", why(forged as never, foreign("x")))).toThrow(/share link/);
    expect(a.reader(mintToken())).toBe(true);
    expect(a.reader("host")).toBe(false);
  });

  it("admits an autorun only for text the page wrote, while the site has not turned it off (D123)", () => {
    const a = new Admission();
    const by = mintAutorun();
    expect(() => a.admit("run", why(by))).not.toThrow();
    // The reader's edit and foreign text are not the page's, and no press is faked by the token.
    for (const provenance of ["reader", "foreign"] as const)
      expect(() => a.admit("run", why(by, { provenance }))).toThrow(
        expect.objectContaining({
          code: "foreign-code",
          message: expect.stringMatching(/autorun/),
        }),
      );
    expect(a.reader(by)).toBe(false);
    // A look-alike is no token: foreign text still waits for the reader.
    expect(() => a.admit("run", why({ autorun: true } as never, foreign("x")))).toThrow(
      /share link/,
    );
    configure({ sandbox: { autorun: "off" } });
    expect(() => a.admit("run", why(by))).toThrow(/autorun was refused/);
  });

  it("carries the admission to the reader's typing after their first press, from the text they admitted", () => {
    const a = new Admission();
    a.admit("run", why(mintToken(), foreign("a")));
    a.carry("a", "ab");
    expect(a.admitted("run", "ab")).toBe(true);
    a.carry("ab", "abc");
    expect(a.admitted("run", "abc")).toBe(true);
    // Text that did not follow the admitted text carries nothing, and ends the carrying.
    a.carry("zzz", "zzzz");
    expect(a.admitted("run", "zzzz")).toBe(false);
    a.carry("abc", "abcd");
    expect(a.admitted("run", "abcd")).toBe(false);
  });

  it("carries only what was admitted: a check does not become a run", () => {
    const a = new Admission();
    a.admit("check", why(mintToken(), foreign("a")));
    a.carry("a", "ab");
    expect(a.admitted("check", "ab")).toBe(true);
    expect(a.admitted("run", "ab")).toBe(false);
  });

  it("stops carrying on a change that is not the reader's typing", () => {
    const a = new Admission();
    a.admit("run", why(mintToken(), foreign("a")));
    a.dropCarry();
    a.carry("a", "ab");
    expect(a.admitted("run", "ab")).toBe(false);
    // Nothing carries before a first press.
    expect(new Admission().admitted("run", "a")).toBe(false);
  });
});
