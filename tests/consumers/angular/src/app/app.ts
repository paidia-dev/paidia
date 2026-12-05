// An Angular page that uses the elements with `paidia/angular` as a site would: prerendered on
// a server, then hydrated. Properties and events bind on the bare element; `playgroundSignal`
// reads the model.
import {
  afterNextRender,
  CUSTOM_ELEMENTS_SCHEMA,
  Component,
  type ElementRef,
  signal,
  viewChild,
} from "@angular/core";
import {
  defineElements,
  type PaidiaPlaygroundElement,
  type PaidiaPlaygroundEventMap,
  playgroundSignal,
} from "paidia/angular";

@Component({
  selector: "app-root",
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `
    <main>
      <p id="mirror">{{ code() }}</p>
      <p id="phase">{{ phase() ?? "none" }}</p>
      <paidia-playground
        #lesson
        id="lesson"
        language="echo"
        base="/paidia/"
        [code]="code()"
        [messages]="messages"
        [setup]="setup"
        [examples]="examples"
        (playground-change)="changed($event)"
        (playground-state)="heard('state')"
        (playground-items)="heard('items')"
        (playground-diagnostics)="heard('diagnostics')"
        (playground-link)="heard('link')"
      >
        <pre><code class="language-echo">{{ code() }}</code></pre>
      </paidia-playground>
      <paidia-output for="lesson" output="run" controls></paidia-output>
      <button type="button" id="set" (click)="set()">Set</button>
      <button type="button" id="run" (click)="run()">Run from the page</button>
      <button type="button" id="mark" (click)="mark()">Link</button>
      <ul id="events">
        @for (name of events(); track $index) {
          <li>{{ name }}</li>
        }
      </ul>
    </main>
  `,
})
export class App {
  readonly messages = { runSized: "Go ({name}, {size})" };
  readonly setup = "# setup <b>";
  readonly examples = [{ id: "one", label: "One", code: 'echo "one"' }];

  readonly code = signal('echo "angular"');
  readonly events = signal<string[]>([]);
  readonly lesson = viewChild<ElementRef<PaidiaPlaygroundElement>>("lesson");
  readonly phase = playgroundSignal(this.lesson, (s) => s.phase);

  constructor() {
    // The elements' definition, in the browser only.
    afterNextRender(() => void defineElements());
  }

  heard(name: string): void {
    this.events.update((list) => [...list, name]);
  }

  changed(event: Event): void {
    const { detail } = event as PaidiaPlaygroundEventMap["playground-change"];
    // The page's own write is not an edit to report.
    if (detail.by === "host") return;
    this.code.set(detail.code);
    this.heard("code");
  }

  set(): void {
    this.code.set('echo "set by the page"');
  }

  run(): void {
    void this.lesson()?.nativeElement.run();
  }

  mark(): void {
    this.lesson()?.nativeElement.link([{ from: 0, to: 4 }]);
  }
}
