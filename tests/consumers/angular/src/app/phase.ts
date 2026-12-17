// Reads one slice of the model, and nothing else: its view is checked when the phase changes.
import { ChangeDetectionStrategy, Component, input } from "@angular/core";
import { type PlaygroundModel, playgroundSignal } from "@paidia/angular";

/** How many times each reader of one slice rendered: a page's own bookkeeping, read by the test. */
const holder = globalThis as { __renders?: Record<string, number> };
holder.__renders ??= {};
const renders = holder.__renders;

@Component({
  selector: "app-phase",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p id="phase">{{ phase() ?? "none" }}{{ counted() }}</p>`,
})
export class Phase {
  readonly model = input<PlaygroundModel | undefined>();
  readonly phase = playgroundSignal(this.model, (s) => s.phase);

  /** The view calls this when it renders: nothing is printed. */
  counted(): string {
    renders["phase"] = (renders["phase"] ?? 0) + 1;
    return "";
  }
}
