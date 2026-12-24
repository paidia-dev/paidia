// The page of `src/app/app.ts` with a site's item view, written as an Angular component (D124),
// a page of its own so that the size configuration measures the page that registers nothing.
// An Angular page that uses `@paidia/angular` as a site would: prerendered on a server, then
// hydrated, with no zone.js and no schema for the custom elements. `[(value)]` binds the code
// both ways, `[formField]` a signal form's field, `(items)` and the other outputs are typed, and
// `elementPlayground` and `playgroundSignal` read one slice of the model.
import { Component, signal, viewChild } from "@angular/core";
import { form, FormField } from "@angular/forms/signals";
import {
  elementPlayground,
  Playground,
  PlaygroundControl,
  PlaygroundOutput,
  PlaygroundTabs,
} from "@paidia/angular";
import { Engine } from "../app/engine";
import { THEME } from "../app/shout";

@Component({
  selector: "app-root",
  imports: [Playground, PlaygroundControl, PlaygroundOutput, PlaygroundTabs, FormField, Engine],
  providers: [{ provide: THEME, useValue: "ocean" }],
  template: `
    <main>
      <p id="mirror">{{ code() }}</p>
      <app-engine [model]="model()" />
      <paidia-playground
        #lesson
        id="lesson"
        language="echo"
        base="/paidia/"
        [(value)]="code"
        [messages]="messages"
        [setup]="setup"
        [stdin]="stdin"
        [inputs]="inputs()"
        [toolbar]="toolbar"
        [disable]="disabled"
        [markers]="markers"
        [storage]="store"
        storageKey="lesson"
        [examples]="examples"
        (edited)="heard('code:' + $event.by)"
        (state)="heard('state')"
        (items)="heard('items')"
        (diagnostics)="heard('diagnostics')"
        (link)="heard('link')"
      >
        <pre><code class="language-echo">{{ first }}</code></pre>
        <span slot="run-icon"><b>R</b></span>
      </paidia-playground>
      <paidia-output for="lesson" output="run" controls />
      <paidia-output for="lesson" output="rich" />
      <paidia-control for="lesson" name="site.rich" />
      <paidia-output id="given" [items]="given" provenance="site" />
      <!-- A press before the element has made its model would be lost: the button waits for it. -->
      <button type="button" id="rich" [disabled]="!model()" (click)="model()?.run('rich')">
        Rich
      </button>
      <button type="button" id="set" (click)="code.set('echo &quot;set by the page&quot;')">Set</button>
      <button type="button" id="run" (click)="run()">Run from the page</button>
      <button type="button" id="mark" (click)="mark()">Link</button>
      <ul id="events">
        @for (name of events(); track $index) {
          <li>{{ name }}</li>
        }
      </ul>
      <h2>A field of a signal form</h2>
      <p id="form-value">{{ account().code }}</p>
      <paidia-playground id="field" language="echo" base="/paidia/" [formField]="fields.code">
        <pre><code class="language-echo">{{ firstField }}</code></pre>
      </paidia-playground>
      <button type="button" id="set-field" (click)="account.set({ code: 'echo &quot;set by the form&quot;' })">
        Set the field
      </button>
      <paidia-tabs id="versions" label="Version">
        <paidia-playground language="echo" base="/paidia/" label="One">
          <pre><code class="language-echo">echo "one"</code></pre>
        </paidia-playground>
        <paidia-playground language="echo" base="/paidia/" label="Two">
          <pre><code class="language-echo">echo "two"</code></pre>
        </paidia-playground>
      </paidia-tabs>
    </main>
  `,
})
export class App {
  readonly messages = { downloadSize: "[{size}]" };
  readonly setup = "# setup <b>";
  /** The standard input of each run, an input as `setup` is. */
  readonly stdin = "|piped";
  /** The fields the page asks for, which the test changes: an input that is a flag with words. */
  readonly inputs = signal<boolean | string | undefined>(undefined);
  readonly examples = [{ id: "one", label: "One", code: 'echo "one"' }];
  /** What is no text goes to the element's property: marks as a list, and a store of the page's own. */
  readonly markers = [{ lines: [1, 1] as [number, number] }];
  readonly store = {
    list: async () => ({ entries: [] }),
    load: async () => {
      (globalThis as { __loads?: number }).__loads = 1;
      return undefined;
    },
    save: async (key: string | undefined) => ({ key: key ?? "one", updated: "" }),
    delete: async () => {},
  };
  readonly toolbar = ["run", "examples"] as const;
  readonly disabled = ["rename", "references"] as const;
  readonly given = [{ kind: "text/plain", data: "given by the page" }];

  readonly first = 'echo "angular"';
  readonly code = signal(this.first);
  readonly events = signal<string[]>([]);
  readonly lesson = viewChild("lesson", { read: Playground });
  readonly model = elementPlayground(() => this.lesson()?.element);

  readonly firstField = 'echo "field"';
  readonly account = signal({ code: this.firstField });
  readonly fields = form(this.account);

  constructor() {
    Object.assign(globalThis, {
      __inputs: (value: boolean | string | undefined) => this.inputs.set(value),
    });
  }

  heard(name: string): void {
    this.events.update((list) => [...list, name]);
  }

  run(): void {
    void this.lesson()?.element.run();
  }

  mark(): void {
    void this.model()
      ?.feature("marks")
      .then((m) => m.link([{ from: 0, to: 4 }]));
  }
}
