<script lang="ts">
  // A Svelte page that uses `@paidia/svelte` as a site would: the server renders it, the client hydrates it.
  import {
    elementPlayground,
    Playground,
    PlaygroundOutput,
    type PlaygroundProps,
  } from "@paidia/svelte";
  import Engine from "./Engine.svelte";

  const messages = { downloadSize: "[{size}]" };
  const examples = [{ id: "one", label: "One", code: 'echo "one"' }];

  let code = $state('echo "svelte"');
  let events = $state<string[]>([]);
  let element = $state<PlaygroundProps["element"]>(null);
  const model = elementPlayground(() => element);
  const heard = (name: string) => events.push(name);
</script>

<main>
  <p id="mirror">{code}</p>
  <Engine model={model.current} />
  <Playground
    id="lesson"
    bind:element
    language="echo"
    base="/paidia/"
    bind:value={code}
    {messages}
    setup="# setup <b>"
    {examples}
    onchange={(_value, detail) => heard(`code:${detail.by}`)}
    onstate={() => heard("state")}
    onitems={() => heard("items")}
    ondiagnostics={() => heard("diagnostics")}
    onlink={() => heard("link")}
  >
    {#snippet runIcon()}<b>R</b>{/snippet}
  </Playground>
  <PlaygroundOutput for="lesson" output="run" controls />
  <!-- A site's item view, written as Svelte component, is on the page of ViewsApp (`/<name>-views/`), so that this page registers nothing (D124). -->
  <button type="button" id="set" onclick={() => (code = 'echo "set by the page"')}>Set</button>
  <button type="button" id="run" onclick={() => void model.current?.run()}>Run from the page</button>
  <button type="button" id="mark" onclick={() => void model.current?.feature("marks").then((m) => m.link([{ from: 0, to: 4 }]))}>
    Link
  </button>
  <ul id="events">
    {#each events as name, i (i)}
      <li>{name}</li>
    {/each}
  </ul>
</main>
