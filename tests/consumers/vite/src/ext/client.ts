// A third party's extensions on a strict page, written against the npm package's public entries
// only: its own control (with a view of its own), its own item view and its own feature
// (docs/plan.md D124), its own words in two languages (D136), a shipped catalogue registered
// from the package (D103) under a word of its own (D204), and a playground's notes set from the script (D96). No framework, no
// markup written as a string: the DOM is made with the DOM's own calls.
import { createPlayground } from "@paidia/core";
import { defineControl } from "@paidia/core/controls";
import { defineItemView, type PaidiaPlaygroundElement } from "@paidia/core/element";
import { configure } from "@paidia/core/element/define";
import { registerLocale, registerMessages } from "@paidia/core/i18n";
import { schema } from "@paidia/core/items";
import de from "@paidia/core/locales/de";

registerLocale({ $lang: "de", reset: "Neu" });
registerLocale(de);

const words = registerMessages(
  "acme",
  { shout: "Shout" },
  { tag: "de", texts: { shout: "Rufen" } },
);

configure({
  base: "/paidia/",
  features: {
    "acme.mark": {
      when: { option: ({ attributes }) => attributes.has("data-acme-mark") },
      load: () => import("./count.ts"),
    },
  },
});

defineControl({
  name: "acme.shout",
  state: (snapshot, t) => ({
    label: t(words.key("shout")),
    disabled: snapshot.state.running.length > 0,
  }),
  press: (pg, event) => void pg.run("rich", { by: event as Event }),
  view(host, control, context) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "acme-shout";
    button.addEventListener("click", (event) => void control.press(event));
    host.append(button);
    const draw = () => {
      const state = control.state(context.translator());
      button.textContent = state.label ?? "";
      button.disabled = state.disabled === true;
    };
    draw();
    return { update: draw, destroy: () => button.remove() };
  },
});

defineItemView({
  kind: "application/vnd.echo.shout+json",
  schema: schema.object({ text: schema.string() }),
  view(host, item, ctx) {
    const line = document.createElement("p");
    line.className = "acme-item";
    // The view reaches a feature of the playground through its context, as a built-in view does
    // (D152): here the language server's hover at the start of the document.
    const hover = document.createElement("p");
    hover.className = "acme-hover";
    host.append(line, hover);
    const draw = (text: string) => {
      line.textContent = `acme|${ctx.language}|${text}`;
    };
    draw(item.data.text);
    const lsp = ctx.feature("lsp");
    hover.textContent = lsp ? "" : "no lsp";
    void lsp?.hover(0).then((answer) => {
      hover.textContent = `${ctx.output}|${answer?.text ?? "none"}`;
    });
    return {
      update: (next) => draw(next.data.text),
      destroy: () => {
        line.remove();
        hover.remove();
      },
    };
  },
});

// Playgrounds made in script, which have no attributes: one names the feature in its options
// (D153), the other does not get it.
Object.assign(window, {
  scripted: [true, false].map((named) =>
    createPlayground({
      language: "echo",
      code: 'echo "scripted"',
      ...(named ? { features: ["acme.mark"] } : {}),
    }),
  ),
});

// A control the site defines after its playground mounted: the toolbar draws it then (D124).
Object.assign(window, {
  defineLate: () =>
    defineControl({
      name: "acme.late",
      state: () => ({ label: "Late" }),
      press: (pg, event) => void pg.run("rich", { by: event as Event }),
    }),
});

// Notes a build answered, a file beside the code and hidden text after it, set from the site's
// script as properties (D96, D152): the element draws the note, and a run reads the rest.
const at = { line: 0, character: 4 };
const completion = (label: string) => [
  { kind: "completion" as const, range: { start: at, end: at }, items: [label] },
];
const noted = document.querySelector<PaidiaPlaygroundElement>("paidia-playground#noted");
if (noted) {
  noted.noteList = completion("from-the-build");
  noted.files = [{ name: "lib.echo", text: "x" }];
  noted.afterCode = "# after the code";
}
// The page's notes without the `notes` attribute: the content's templates still do not count.
const gated = document.querySelector<PaidiaPlaygroundElement>("paidia-playground#gated");
if (gated) gated.noteList = completion("gated");

document.documentElement.setAttribute("data-ready", "");
