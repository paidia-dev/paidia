<script lang="ts">
  // Reads one slice of the model, and nothing else: it updates when the engine's state changes.
  import { type PlaygroundModel, playgroundState } from "@paidia/svelte";

  let { model }: { model: PlaygroundModel | undefined } = $props();
  const engine = playgroundState(
    () => model,
    (s) => s.state.engine,
  );
  // How many times each reader of one slice updated: a page's own bookkeeping, read by the test.
  const holder = globalThis as { __renders?: Record<string, number> };
holder.__renders ??= {};
const renders = holder.__renders;
  $effect(() => {
    void engine.current;
    renders["engine"] = (renders["engine"] ?? 0) + 1;
  });
</script>

<p id="engine">{engine.current ?? "none"}</p>
