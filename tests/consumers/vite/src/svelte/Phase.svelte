<script lang="ts">
  // Reads one slice of the model, and nothing else: it updates when the phase changes.
  import { type PlaygroundModel, playgroundState } from "@paidia/svelte";

  let { model }: { model: PlaygroundModel | undefined } = $props();
  const phase = playgroundState(
    () => model,
    (s) => s.phase,
  );
  // How many times each reader of one slice updated: a page's own bookkeeping, read by the test.
  const holder = globalThis as { __renders?: Record<string, number> };
holder.__renders ??= {};
const renders = holder.__renders;
  $effect(() => {
    void phase.current;
    renders["phase"] = (renders["phase"] ?? 0) + 1;
  });
</script>

<p id="phase">{phase.current ?? "none"}</p>
