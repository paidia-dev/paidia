<script lang="ts">
  // A Svelte page that uses `@paidia/svelte` as a site would: the server renders it, the client hydrates it.
  import {
    elementPlayground,
    Playground,
    PlaygroundOutput,
    type PaidiaPlaygroundElement,
    playgroundState,
  } from "@paidia/svelte";
  import Engine from "./Engine.svelte";

  const messages = { downloadSize: "[{size}]" };
  const examples = [{ id: "one", label: "One", code: 'echo "one"' }];

  let code = $state('echo "svelte"');
  let events = $state<string[]>([]);
  let element = $state<PaidiaPlaygroundElement>();
  const model = elementPlayground(() => element);
  let language = $state("echo");
  let tests = $state<string | undefined>();
  let wrap = $state(false);
  let open = $state(true);
  // `part` changes, the model does not: `current` reads the part that the page asks for.
  let part = $state<"language" | "code">("language");
  const shown = playgroundState(
    () => model.current,
    (s) => (part === "code" ? s.code : s.language?.id),
  );
  const heard = (name: string) => events.push(name);
</script>

<main>
  <p id="mirror">{code}</p>
  <Engine model={model.current} />
  <p id="part">{shown.current ?? "none"}</p>
  {#if open}
  <Playground
    id="lesson"
    bind:element
    {language}
    {tests}
    {wrap}
    base="/paidia/"
    bind:value={code}
    {messages}
    setup="# setup <b>"
    {examples}
    onchange={() => heard("commit")}
    oninput={(_value, detail) => heard(`code:${detail.by}`)}
    onstate={() => heard("state")}
    onitems={() => heard("items")}
    ondiagnostics={() => heard("diagnostics")}
    onlink={() => heard("link")}
    onbind={({ playground }) => heard(playground ? "bind" : "gone")}
    onclick={() => heard("click")}
  >
    {#snippet runIcon()}<b>R</b>{/snippet}
  </Playground>
  {/if}
  <PlaygroundOutput for="lesson" output="run" controls />
  <!-- A site's item view, written as Svelte component, is on the page of ViewsApp (`/<name>-views/`), so that this page registers nothing (D124). -->
  <button type="button" id="set" onclick={() => (code = 'echo "set by the page"')}>Set</button>
  <button type="button" id="run" onclick={() => void model.current?.run()}>Run from the page</button>
  <button type="button" id="mark" onclick={() => void model.current?.feature("marks").then((m) => m.link([{ from: 0, to: 4 }]))}>
    Link
  </button>
  <!-- What the page changes of a playground that is there: its language, a prop it takes away, the
       part that a component reads, and whether the playground is on the page at all. -->
  <button type="button" id="language" onclick={() => (language = "degrade")}>Language</button>
  <button type="button" id="wrap" onclick={() => (wrap = !wrap)}>Wrap</button>
  <button type="button" id="tests" onclick={() => (tests = tests ? undefined : "the tests")}>Tests</button>
  <button type="button" id="read-code" onclick={() => (part = "code")}>Read the code</button>
  <button type="button" id="toggle" onclick={() => (open = !open)}>Open or close</button>
  <ul id="events">
    {#each events as name, i (i)}
      <li>{name}</li>
    {/each}
  </ul>
</main>
