import { readFileSync } from "node:fs";
import { join } from "node:path";
import { EditorState } from "@codemirror/state";
import { afterEach, describe, expect, test } from "vitest";
import { english } from "../../protocol/messages.ts";
import { clearLocales, createTranslator, registerLocale } from "../i18n.ts";
import { pseudoLatin } from "../testing-locales.ts";
import { EDITOR_PHRASES, editorPhrases, PANEL_PHRASES } from "./phrases.ts";

afterEach(clearLocales);

const root = join(import.meta.dirname, "..", "..", "..");

describe("the editor's phrases", () => {
  test("each is a message of the English catalogue, and English says the phrase itself", () => {
    const t = createTranslator("en");
    for (const [phrase, key] of Object.entries({ ...EDITOR_PHRASES, ...PANEL_PHRASES })) {
      expect(english).toHaveProperty(key);
      expect(t(key).toLowerCase()).toBe(phrase.toLowerCase());
    }
  });

  test("each is a phrase a CodeMirror package asks for", () => {
    const sources = ["view", "autocomplete", "commands", "lint"].map((name) =>
      readFileSync(join(root, "node_modules/@codemirror", name, "dist/index.js"), "utf8"),
    );
    for (const phrase of Object.keys(EDITOR_PHRASES))
      expect(
        sources.some(
          (source) =>
            source.includes(`phrase("${phrase}")`) || source.includes(`phrase(view, "${phrase}")`),
        ),
        phrase,
      ).toBe(true);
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
