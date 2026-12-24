// An Angular page that uses `@paidia/angular` as a site would: prerendered on a server, then
// hydrated, with no zone.js and no schema for the custom elements. `[(value)]` binds the code
// both ways, `[formField]` a signal form's field, `(items)` and the other outputs are typed, and
// `elementPlayground` and `playgroundSignal` read one slice of the model.
import { Component, signal, viewChild } from "@angular/core";
import { form, FormField } from "@angular/forms/signals";
import { elementPlayground, Playground, PlaygroundOutput, playgroundSignal } from "@paidia/angular";
import { Engine } from "./engine";

@Component({
  selector: "app-root",
  imports: [Playground, PlaygroundOutput, FormField, Engine],
  template: `
    <main>
      <p id="mirror">{{ code() }}</p>
      <app-engine [model]="model()" />
      <p id="part">{{ shown() ?? "none" }}</p>
      @if (open()) {
      <paidia-playground
        #lesson
        id="lesson"
        [language]="language()"
        [tests]="tests()"
        [wrap]="wrap()"
        base="/paidia/"
        [(value)]="code"
        [messages]="messages"
        [setup]="setup"
        [examples]="examples"
        (edited)="heard('code:' + $event.by)"
        (change)="heard('commit')"
        (state)="heard('state')"
        (items)="heard('items')"
        (diagnostics)="heard('diagnostics')"
        (link)="heard('link')"
        (bind)="heard($event.playground ? 'bind' : 'gone')"
        (click)="heard('click')"
      >
        <pre><code class="language-echo">{{ first }}</code></pre>
        <span slot="run-icon"><b>R</b></span>
      </paidia-playground>
      }
      <paidia-output for="lesson" output="run" controls />
      <button type="button" id="set" (click)="code.set('echo &quot;set by the page&quot;')">Set</button>
      <button type="button" id="run" (click)="run()">Run from the page</button>
      <button type="button" id="mark" (click)="mark()">Link</button>
      <!-- What the page changes of a playground that is there: its language, an input it takes away,
           the part that a component reads, and whether the playground is on the page at all. -->
      <button type="button" id="language" (click)="language.set('degrade')">Language</button>
      <button type="button" id="wrap" (click)="wrap.set(!wrap())">Wrap</button>
      <button type="button" id="tests" (click)="tests.set(tests() ? undefined : 'the tests')">Tests</button>
      <button type="button" id="read-code" (click)="part.set('code')">Read the code</button>
      <button type="button" id="toggle" (click)="open.set(!open())">Open or close</button>
      <ul id="events">
        @for (name of events(); track $index) {
          <li>{{ name }}</li>
        }
      </ul>
      <h2>A program that asks, answered by the page</h2>
      <paidia-playground #asker id="asker" language="degrade" base="/paidia/" (ask)="answer($event)">
        <pre><code class="language-degrade">Name?</code></pre>
      </paidia-playground>
      <paidia-output for="asker" output="run" />
      <button type="button" id="run-asker" (click)="runAsker()">Run the asker</button>
      <p id="asked">{{ asked() }}</p>
      <h2>A field of a signal form</h2>
      <p id="form-value">{{ account().code }}</p>
      <paidia-playground id="field" language="echo" base="/paidia/" [formField]="fields.code">
        <pre><code class="language-echo">{{ firstField }}</code></pre>
      </paidia-playground>
      <button type="button" id="set-field" (click)="account.set({ code: 'echo &quot;set by the form&quot;' })">
        Set the field
      </button>
    </main>
  `,
})
export class App {
  readonly messages = { downloadSize: "[{size}]" };
  readonly setup = "# setup <b>";
  readonly examples = [{ id: "one", label: "One", code: 'echo "one"' }];

  readonly first = 'echo "angular"';
  readonly code = signal(this.first);
  readonly events = signal<string[]>([]);
  readonly lesson = viewChild("lesson", { read: Playground });
  readonly model = elementPlayground(() => this.lesson()?.element);
  readonly language = signal("echo");
  readonly tests = signal<string | undefined>(undefined);
  readonly wrap = signal(false);
  readonly open = signal(true);
  /** Changes while the model does not: the signal reads the part that the page asks for. */
  readonly part = signal<"language" | "code">("language");
  readonly shown = playgroundSignal(this.model, (s) =>
    this.part() === "code" ? s.code : s.language?.id,
  );

  readonly askerRef = viewChild("asker", { read: Playground });
  readonly askerModel = elementPlayground(() => this.askerRef()?.element);
  /** What the page heard of `playground-ask`: the prompt, and whether the event was cancelable. */
  readonly asked = signal("");
  private answers = 0;

  readonly firstField = 'echo "field"';
  readonly account = signal({ code: this.firstField });
  readonly fields = form(this.account);

  /** `(ask)` gives the event: cancelling it keeps the playground's own line away, and the page answers. */
  answer(event: CustomEvent<{ prompt: string; run: string }>): void {
    event.preventDefault();
    this.asked.set(`${event.detail.prompt}|${event.cancelable}`);
    const reply = this.answers++ === 0 ? { text: "from angular" } : { eof: true as const };
    void this.askerModel()
      ?.feature("input-live")
      .then((api) => api.answer(reply, event.detail.run));
  }

  heard(name: string): void {
    this.events.update((list) => [...list, name]);
  }

  runAsker(): void {
    void this.askerRef()?.element.run();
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
