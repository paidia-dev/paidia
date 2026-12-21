import { readFileSync } from "node:fs";
import { join } from "node:path";
import { EditorState } from "@codemirror/state";
import { afterEach, describe, expect, test } from "vitest";
import { english } from "../../data/messages.ts";
import { clearLocales, createTranslator, registerLocale } from "../i18n.ts";
import { pseudoLatin } from "../testing-locales.ts";
import { EDITOR_PHRASES, editorPhrases, PANEL_PHRASES } from "./phrases.ts";

afterEach(clearLocales);

const root = join(import.meta.dirname, "..", "..", "..");

describe("the editor's phrases", () => {
  test("each is a message of the English catalogue, and English says the phrase itself", () => {
    const phrases = editorPhrases(createTranslator("en"));
    /** What English says in other words: a count needs no plural. */
    const plainer: Record<string, string> = { "replaced $ matches": "matches replaced: $" };
    for (const [phrase, key] of Object.entries({ ...EDITOR_PHRASES, ...PANEL_PHRASES })) {
      expect(english).toHaveProperty(key);
      expect(phrases[phrase]?.toLowerCase()).toBe(plainer[phrase] ?? phrase.toLowerCase());
    }
  });

  /** The phrases a CodeMirror package asks for, in its text from `after` on. */
  const asked = (name: string, after = "") => {
    const file = join(root, "node_modules/@codemirror", name, "dist/index.js");
    const source = readFileSync(file, "utf8");
    const text = source.slice(source.indexOf(after));
    return [...text.matchAll(/phrase\((?:view, )?"([^"]+)"/g)].map(([, phrase]) => phrase);
  };

  test("each is a phrase a CodeMirror package asks for", () => {
    const all = ["view", "autocomplete", "commands", "search"].flatMap((name) => asked(name));
    for (const phrase of Object.keys(EDITOR_PHRASES)) expect(all).toContain(phrase);
  });

  test("the search asks for no other, but for its button that is not shown", () => {
    // The search package's other dialog, the line to go to, has no key here.
    const panel = asked("search", "const searchConfigFacet").filter((phrase) => phrase !== "all");
    expect(panel).toHaveLength(16);
    for (const phrase of panel) expect(Object.keys(EDITOR_PHRASES)).toContain(phrase);
  });

  test("a catalogue translates them, and EditorState.phrases serves them", () => {
    registerLocale({ ...pseudoLatin(), $lang: "xx" });
    const phrases = editorPhrases(createTranslator("xx"));
    expect(phrases["Completions"]).toMatch(/^\[/);
    const state = EditorState.create({ extensions: EditorState.phrases.of(phrases) });
    expect(state.phrase("Selection deleted")).toBe(phrases["Selection deleted"]);
    // A phrase not listed stays as CodeMirror says it.
    expect(state.phrase("Something else")).toBe("Something else");
  });
});
