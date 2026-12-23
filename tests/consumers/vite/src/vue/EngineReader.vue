<script setup lang="ts">
// Reads one slice of the model, and nothing else: it renders when the engine's state changes.
import { type PlaygroundModel, usePlaygroundState } from "@paidia/vue";
import { onBeforeUpdate } from "vue";

const props = defineProps<{ model: PlaygroundModel | undefined }>();
const engine = usePlaygroundState(
  () => props.model,
  (s) => s.state.engine,
);
// How many times each reader of one slice rendered: a page's own bookkeeping, read by the test.
const holder = globalThis as { __renders?: Record<string, number> };
holder.__renders ??= {};
const renders = holder.__renders;
renders["engine"] = (renders["engine"] ?? 0) + 1;
onBeforeUpdate(() => {
  renders["engine"] = (renders["engine"] ?? 0) + 1;
});
</script>

<template>
  <p id="engine">{{ engine ?? "none" }}</p>
</template>
