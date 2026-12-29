// A page that a reader opens from a disk (docs/plan.md D251): Vite bundles the elements, the site's own
// CodeMirror extension and the languages into one classic script.
import { EditorView } from "@codemirror/view";
import { configure } from "@paidia/core/element";
import "@paidia/core/element/define";
import languages from "../../.paidia-pack/pack.js";

configure({
  ...languages,
  // Made with the site's copy of CodeMirror, which is Paidia's too.
  editorExtensions: [EditorView.editorAttributes.of({ "data-own": "yes" })],
});
