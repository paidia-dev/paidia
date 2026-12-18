// The echo package's own kind, drawn by an Angular component (`defineItemView` in `main.ts`).
import { ChangeDetectionStrategy, Component, inject, InjectionToken, input } from "@angular/core";
import type { SiteItemCtx } from "@paidia/core/element";
import type { SiteItem } from "@paidia/angular";

/** The site's own provider: it reaches the component through the wrapper's injector. */
export const THEME = new InjectionToken<string>("theme", { factory: () => "none" });

@Component({
  selector: "app-shout",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p id="shout">{{ theme }}|{{ ctx().language }}|{{ ctx().output }}|{{ item().data.text }}</p>`,
})
export class Shout {
  readonly item = input.required<SiteItem<{ text: string }>>();
  readonly ctx = input.required<SiteItemCtx>();
  readonly theme = inject(THEME);
}
