<script setup lang="ts">
// A site control's view, drawn by a Vue component (`defineControl` in `views-client.ts`).
import type { BoundControl, ControlViewContext } from "@paidia/core/element";
import { inject } from "vue";

const props = defineProps<{ control: BoundControl; context: ControlViewContext; version: number }>();
// The site's own context: it reaches the component through the wrapper's Teleport.
const theme = inject("theme", "none");
// `version` says the playground changed, so the state is read again.
const read = (_version: number) => props.control.state(props.context.translator()).label;
const label = () => read(props.version);
</script>

<template>
  <button type="button" class="site-rich" @click="control.press($event)">{{ theme }}:{{ label() }}</button>
</template>
