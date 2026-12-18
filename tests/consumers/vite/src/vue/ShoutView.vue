<script setup lang="ts">
// The echo package's own kind, drawn by a Vue component (`defineItemView` in `client.ts`).
import type { SiteItemCtx } from "@paidia/core/element";
import { inject, } from "vue";

defineProps<{ item: { data: { text: string } }; ctx: SiteItemCtx }>();
// The site's own context: it reaches the component through the wrapper's Teleport.
const theme = inject("theme", "none");
</script>

<template>
  <p id="shout">{{ theme }}|{{ ctx.language }}|{{ ctx.output }}|{{ item.data.text }}</p>
</template>
