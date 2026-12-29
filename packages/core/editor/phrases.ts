/**
 * The editor's own words (docs/plan.md D103): CodeMirror says a few things itself (a screen
 * reader hears them), each through a "phrase" that is the English text, `$` where a value goes. This
 * maps the phrases the editor can reach to message keys, so a catalogue translates them.
 */
import type { MessageKey, Translator } from "../i18n.ts";

/** CodeMirror's English phrase, and the message that says it in the page's language. */
export const EDITOR_PHRASES = {
  "Control character": "phraseControlCharacter",
  Completions: "phraseCompletions",
  "Selection deleted": "phraseSelectionDeleted",
  close: "phraseClose",
  // The search (`search.ts`).
  Find: "phraseFind",
  next: "phraseNext",
  previous: "phrasePrevious",
  "match case": "phraseMatchCase",
  regexp: "phraseRegexp",
  "by word": "phraseByWord",
  Replace: "phraseReplace",
  replace: "phraseReplace",
  "replace all": "phraseReplaceAll",
  "current match": "phraseCurrentMatch",
  "on line": "phraseOnLine",
  "replaced match on line $": "phraseReplacedLine",
  "replaced $ matches": "phraseReplacedAll",
} as const satisfies Record<string, MessageKey>;

/**
 * The words of the editor's own panels (docs/plan.md D94: rename, references, code actions) and of
 * a problem (D169), asked for with `state.phrase()` as CodeMirror's are, so one translator says all
 * of them.
 */
export const PANEL_PHRASES = {
  "New name": "phraseRenameTo",
  "This name was not accepted": "phraseNameRefused",
  References: "phraseReferences",
  "No references found": "phraseNoReferences",
  "Code actions": "phraseCodeActions",
  "No code actions here": "phraseNoCodeActions",
  "Nothing changed: this would also change code you cannot edit": "phraseRefused",
  Problems: "phraseProblems",
  "No problems": "phraseNoProblems",
  "Error: $": "phraseError",
  "Warning: $": "phraseWarning",
  "Information: $": "phraseInformation",
  "Hint: $": "phraseHint",
  "other places: $": "phraseOtherPlaces",
} as const satisfies Record<string, MessageKey>;

/** The value of `EditorState.phrases`: each phrase as the translator says it. */
export function editorPhrases(t: Translator): Record<string, string> {
  return Object.fromEntries(
    Object.entries({ ...EDITOR_PHRASES, ...PANEL_PHRASES }).map(([phrase, key]) => [
      phrase,
      t(key, { text: "$", line: "$", n: "$" }),
    ]),
  );
}
