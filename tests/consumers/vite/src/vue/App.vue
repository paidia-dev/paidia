<script setup lang="ts">
// A Vue page that uses `@paidia/vue` as a site would: the server renders it, the client hydrates it.
import {
  Playground,
  PlaygroundOutput,
  useElementPlayground,
  usePlaygroundState,
} from "@paidia/vue";
import { ref } from "vue";
import EngineReader from "./EngineReader.vue";

const messages = { downloadSize: "[{size}]" };
const examples = [{ id: "one", label: "One", code: 'echo "one"' }];

const code = ref('echo "vue"');
const events = ref<string[]>([]);
const lesson = ref<InstanceType<typeof Playground> | null>(null);
const model = useElementPlayground(lesson);
const language = ref("echo");
const tests = ref<string | undefined>();
const wrap = ref(false);
const open = ref(true);
// `part` changes, the model does not: the ref reads the part that the page asks for.
const part = ref<"language" | "code">("language");
const shown = usePlaygroundState(model, (s) => (part.value === "code" ? s.code : s.language?.id));
const heard = (name: string) => events.value.push(name);
</script>

<template>
  <main>
    <p id="mirror">{{ code }}</p>
    <EngineReader :model="model" />
    <p id="part">{{ shown ?? "none" }}</p>
    <Playground
      v-if="open"
      id="lesson"
      ref="lesson"
      :language="language"
      :tests="tests"
      :wrap="wrap"
      base="/paidia/"
      v-model="code"
      :messages="messages"
      setup="# setup <b>"
      :examples="examples"
      @change="heard('commit')"
      @input="(_value, detail) => heard(`code:${detail.by}`)"
      @state="heard('state')"
      @items="heard('items')"
      @diagnostics="heard('diagnostics')"
      @link="heard('link')"
      @bind="({ playground }) => heard(playground ? 'bind' : 'gone')"
      @click="heard('click')"
    >
      <template #run-icon><b>R</b></template>
    </Playground>
    <PlaygroundOutput for="lesson" output="run" controls />
    <!-- A site's item view, written as Vue component, is on the page of ViewsApp (`/<name>-views/`), so that this page registers nothing (D124). -->
    <button type="button" id="set" @click="code = 'echo &quot;set by the page&quot;'">Set</button>
    <button type="button" id="run" @click="void model?.run()">Run from the page</button>
    <button type="button" id="mark" @click="model?.feature('marks').then((m) => m.link([{ from: 0, to: 4 }]))">Link</button>
    <!-- What the page changes of a playground that is there: its language, a prop it takes away, the
         part that a component reads, and whether the playground is on the page at all. -->
    <button type="button" id="language" @click="language = 'degrade'">Language</button>
    <button type="button" id="wrap" @click="wrap = !wrap">Wrap</button>
    <button type="button" id="tests" @click="tests = tests ? undefined : 'the tests'">Tests</button>
    <button type="button" id="read-code" @click="part = 'code'">Read the code</button>
    <button type="button" id="toggle" @click="open = !open">Open or close</button>
    <ul id="events">
      <li v-for="(name, i) in events" :key="i">{{ name }}</li>
    </ul>
  </main>
</template>
