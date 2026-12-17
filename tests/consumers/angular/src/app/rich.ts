// A site control's view, drawn by an Angular component (`defineControl` in `views/main.ts`).
import { ChangeDetectionStrategy, Component, computed, inject, input } from "@angular/core";
import type { BoundControl, ControlViewContext } from "@paidia/core/element";
import { THEME } from "./shout";

@Component({
  selector: "app-rich",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<button type="button" class="site-rich" (click)="control().press($event)">{{ theme }}:{{ label() }}</button>`,
})
export class RichButton {
  readonly control = input.required<BoundControl>();
  readonly context = input.required<ControlViewContext>();
  readonly version = input.required<number>();
  readonly theme = inject(THEME);
  readonly label = computed(() => {
    this.version();
    return this.control().state(this.context().translator()).label;
  });
}
