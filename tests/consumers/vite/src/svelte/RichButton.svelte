<script lang="ts">
  // A site control's view, drawn by a Svelte component (`defineControl` in `views-client.ts`).
  import type { BoundControl, ControlViewContext } from "@paidia/core/element";
  import { getContext } from "svelte";

  let {
    control,
    context,
    version,
  }: { control: BoundControl; context: ControlViewContext; version: number } = $props();
  // The site's own context: `mount` carries the owner's contexts.
  const theme = getContext<string | undefined>("theme") ?? "none";
  // `version` says the playground changed, so the state is read again.
  const read = (_version: number) => control.state(context.translator()).label;
  const label = $derived(read(version));
</script>

<button type="button" class="site-rich" onclick={(event) => void control.press(event)}>
  {theme}:{label}
</button>
