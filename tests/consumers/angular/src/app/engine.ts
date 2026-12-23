// Reads one slice of the model, and nothing else: its view is checked when the engine's state changes.
import { ChangeDetectionStrategy, Component, input } from "@angular/core";
import { type PlaygroundModel, playgroundSignal } from "@paidia/angular";

/** How many times each reader of one slice rendered: a page's own bookkeeping, read by the test. */
const holder = globalThis as { __renders?: Record<string, number> };
holder.__renders ??= {};
const renders = holder.__renders;

@Component({
  selector: "app-engine",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p id="engine">{{ engine() ?? "none" }}{{ counted() }}</p>`,
})
export class Engine {
  readonly model = input<PlaygroundModel | undefined>();
  readonly engine = playgroundSignal(this.model, (s) => s.state.engine);

  /** The view calls this when it renders: nothing is printed. */
  counted(): string {
    renders["engine"] = (renders["engine"] ?? 0) + 1;
    return "";
  }
}
