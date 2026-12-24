<script lang="ts">
  // A Svelte page that uses `@paidia/svelte` as a site would: the server renders it, the client hydrates it.
  import {
    elementPlayground,
    Playground,
    PlaygroundControl,
    PlaygroundOutput,
    PlaygroundTabs,
    type PaidiaPlaygroundElement,
  } from "@paidia/svelte";
  import { setContext } from "svelte";
  import Engine from "./Engine.svelte";

  // The site's own context, read by the item view.
  setContext("theme", "ocean");

  const messages = { downloadSize: "[{size}]" };
  const examples = [{ id: "one", label: "One", code: 'echo "one"' }];
  const given = [{ kind: "text/plain", data: "given by the page" }];
  // What is no text goes to the element's property: marks as a list, and a store of the page's own.
  const markers = [{ lines: [1, 1] as [number, number] }];
  const store = {
    list: async () => ({ entries: [] }),
    load: async () => {
      (globalThis as { __loads?: number }).__loads = 1;
      return undefined;
    },
    save: async (key: string | undefined) => ({ key: key ?? "one", updated: "" }),
    delete: async () => {},
  };
  // Lists from `$state` reach the element as Svelte's Proxies, set before it is defined.
  const at = { line: 0, character: 4 };
  const files = $state([{ name: "lib.echo", text: "x" }]);
  const notes = $state([
    { kind: "completion" as const, range: { start: at, end: at }, items: ["from-svelte"] },
  ]);

  let code = $state('echo "svelte"');
  let events = $state<string[]>([]);
  let element = $state<PaidiaPlaygroundElement>();
  const model = elementPlayground(() => element);
  const heard = (name: string) => events.push(name);
  // The fields the page asks for, which the test changes: a prop that is a flag with words.
  let inputs = $state<boolean | string | undefined>(undefined);
  $effect(() => void Object.assign(globalThis, { __inputs: (value: typeof inputs) => (inputs = value) }));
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
    stdin="|piped"
    {inputs}
    {files}
    noteList={notes}
    {examples}
    toolbar={["run", "examples"]}
    disable={["rename", "references"]}
    {markers}
    storage={store}
    storageKey="lesson"
    oninput={(_value, detail) => heard(`code:${detail.by}`)}
    onstate={() => heard("state")}
    onitems={() => heard("items")}
    ondiagnostics={() => heard("diagnostics")}
    onlink={() => heard("link")}
  >
    {#snippet runIcon()}<b>R</b>{/snippet}
  </Playground>
  <!-- The form that keeps its place (docs/frameworks.md), with a file in the server's HTML. -->
  <Playground id="held" language="echo" base="/paidia/" editor="plain" notes noteList={notes}>
    <pre><code>echo "held"</code></pre>
    <template data-file="lib.echo">x</template>
  </Playground>
  <PlaygroundOutput for="lesson" output="run" controls />
  <PlaygroundOutput for="lesson" output="rich" />
  <PlaygroundControl for="lesson" name="site.rich" />
  <PlaygroundOutput id="given" items={given} provenance="site" />
  <!-- A press before the element has made its model would be lost: the button waits for it. -->
  <button
    type="button"
    id="rich"
    disabled={!model.current}
    onclick={() => void model.current?.run("rich")}
  >
    Rich
  </button>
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
  <PlaygroundTabs id="versions" label="Version">
    <Playground language="echo" base="/paidia/" label="One" value={'echo "one"'} />
    <Playground language="echo" base="/paidia/" label="Two" value={'echo "two"'} />
  </PlaygroundTabs>
</main>
