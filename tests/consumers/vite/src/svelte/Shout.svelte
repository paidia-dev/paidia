<script lang="ts">
  // The echo package's own kind, drawn by a Svelte component (`defineItemView` in `client.ts`).
  import type { SiteItemCtx } from "@paidia/core/element";
  import { getContext, } from "svelte";

  let { item, ctx }: { item: { data: { text: string } }; ctx: SiteItemCtx } = $props();
  // The site's own context: `mount` carries the owner's contexts.
  const theme = getContext<string | undefined>("theme") ?? "none";
</script>

<p id="shout">{theme}|{ctx.language}|{ctx.output}|{item.data.text}</p>
