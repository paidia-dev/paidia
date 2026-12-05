<script lang="ts">
  // A Svelte page that uses `paidia/svelte` as a site would: the server renders it, the client hydrates it.
  import {
    elementPlayground,
    Playground,
    PlaygroundOutput,
    playgroundState,
    type PlaygroundProps,
  } from "paidia/svelte";

  const messages = { runSized: "Go ({name}, {size})" };
  const examples = [{ id: "one", label: "One", code: 'echo "one"' }];

  let code = $state('echo "svelte"');
  let events = $state<string[]>([]);
  let element = $state<PlaygroundProps["element"]>(null);
  const model = elementPlayground(() => element);
  const pg = playgroundState(() => model.current);
  const heard = (name: string) => events.push(name);
</script>

<main>
  <p id="mirror">{code}</p>
  <p id="phase">{pg.phase ?? "none"}</p>
  <Playground
    id="lesson"
    bind:element
    language="echo"
    base="/paidia/"
    bind:code
    {messages}
    setup="# setup <b>"
    {examples}
    oncodechange={() => heard("code")}
    onstate={() => heard("state")}
    onitems={() => heard("items")}
    ondiagnostics={() => heard("diagnostics")}
    onlink={() => heard("link")}
  />
  <PlaygroundOutput for="lesson" output="run" controls />
  <button type="button" id="set" onclick={() => (code = 'echo "set by the page"')}>Set</button>
  <button type="button" id="run" onclick={() => void model.current?.run()}>Run from the page</button>
  <button type="button" id="mark" onclick={() => model.current?.link([{ from: 0, to: 4 }])}>
    Link
  </button>
  <ul id="events">
    {#each events as name, i (i)}
      <li>{name}</li>
    {/each}
  </ul>
</main>
