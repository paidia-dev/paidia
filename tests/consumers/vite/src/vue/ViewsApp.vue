<script setup lang="ts">
// A Vue page that uses `@paidia/vue` as a site would: the server renders it, the client hydrates it.
import {
  Playground,
  PlaygroundControl,
  PlaygroundOutput,
  PlaygroundTabs,
  useElementPlayground,
} from "@paidia/vue";
import { onMounted, provide, reactive, ref } from "vue";
import EngineReader from "./EngineReader.vue";

// The site's own context, read by the item view.
provide("theme", "ocean");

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
// Lists from reactive state reach the element as Vue's Proxies, set before it is defined.
const at = { line: 0, character: 4 };
const files = reactive([{ name: "lib.echo", text: "x" }]);
const notes = reactive([
  { kind: "completion" as const, range: { start: at, end: at }, items: ["from-vue"] },
]);

const code = ref('echo "vue"');
const events = ref<string[]>([]);
const lesson = ref<InstanceType<typeof Playground> | null>(null);
const model = useElementPlayground(lesson);
const heard = (name: string) => events.value.push(name);
// The fields the page asks for, which the test changes: a prop that is a flag with words.
const inputs = ref<boolean | string | undefined>(undefined);
onMounted(() =>
  Object.assign(globalThis, { __inputs: (value: boolean | string | undefined) => (inputs.value = value) }),
);
</script>

<template>
  <main>
    <p id="mirror">{{ code }}</p>
    <EngineReader :model="model" />
    <Playground
      id="lesson"
      ref="lesson"
      language="echo"
      base="/paidia/"
      v-model="code"
      :messages="messages"
      setup="# setup <b>"
      stdin="|piped"
      :inputs="inputs"
      :files="files"
      :note-list="notes"
      :examples="examples"
      :toolbar="['run', 'examples']"
      :disable="['rename', 'references']"
      :markers="markers"
      :storage="store"
      storage-key="lesson"
      @input="(_value, detail) => heard(`code:${detail.by}`)"
      @state="heard('state')"
      @items="heard('items')"
      @diagnostics="heard('diagnostics')"
      @link="heard('link')"
    >
      <template #run-icon><b>R</b></template>
    </Playground>
    <!-- The form that keeps its place (docs/frameworks.md). -->
    <Playground
      id="held"
      language="echo"
      base="/paidia/"
      editor="plain"
      default-value='echo "held"'
      :note-list="notes"
    />
    <PlaygroundOutput for="lesson" output="run" controls />
    <PlaygroundOutput for="lesson" output="rich" />
    <PlaygroundControl for="lesson" name="site.rich" />
    <PlaygroundOutput id="given" :items="given" provenance="site" />
    <!-- A press before the element has made its model would be lost: the button waits for it. -->
    <button type="button" id="rich" :disabled="!model" @click="void model?.run('rich')">
      Rich
    </button>
    <button type="button" id="set" @click="code = 'echo &quot;set by the page&quot;'">Set</button>
    <button type="button" id="run" @click="void model?.run()">Run from the page</button>
    <button type="button" id="mark" @click="model?.feature('marks').then((m) => m.link([{ from: 0, to: 4 }]))">Link</button>
    <ul id="events">
      <li v-for="(name, i) in events" :key="i">{{ name }}</li>
    </ul>
    <PlaygroundTabs id="versions" label="Version">
      <Playground language="echo" base="/paidia/" label="One" default-value='echo "one"' />
      <Playground language="echo" base="/paidia/" label="Two" default-value='echo "two"' />
    </PlaygroundTabs>
  </main>
</template>
