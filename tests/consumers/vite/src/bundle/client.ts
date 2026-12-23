// A bundled page that uses the model and the elements of the npm package together, with the site's
// own CodeMirror (docs/plan.md D135): its bundle must hold one kernel and one editor.
import { EditorView } from "@codemirror/view";
import { configure, createPlayground } from "@paidia/core";
import "@paidia/core/element/define";
import { bindShared } from "@paidia/core/shared";

// Set through `paidia`, read by the elements: the Run button of #remote names the host.
configure({
  remotes: { school: { url: "wss://run.example.org/", prefer: "remote" } },
  sandbox: { consent: "notice" },
  editorExtensions: [
    // An extension made with the site's copy of CodeMirror: it writes typed text in capitals.
    EditorView.inputHandler.of((view, from, to, text) => {
      view.dispatch({
        changes: { from, to, insert: text.toUpperCase() },
        selection: { anchor: from + text.length },
        userEvent: "input.type",
      });
      return true;
    }),
  ],
});

// A model with no view, on the same kernel as the elements.
const pg = createPlayground({ language: "echo", code: 'echo "model"' });
// Its outputs go into a map of the shape that Yjs has (D192).
const outputs = Object.assign(new Map<string, unknown>(), {
  doc: { transact: (change: () => void) => change() },
  observe() {},
  unobserve() {},
});
bindShared(pg, { outputs });
const done = await pg.run("run");
const model = document.getElementById("model");
if (model) model.textContent = done.outputs["run"]?.status ?? "none";
if (model) model.dataset["shared"] = [...outputs.keys()].join(" ");
