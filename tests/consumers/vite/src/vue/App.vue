<script setup lang="ts">
// A Vue page that uses `@paidia/vue` as a site would: the server renders it, the client hydrates it.
import { Playground, PlaygroundOutput, useElementPlayground } from "@paidia/vue";
import { ref } from "vue";
import EngineReader from "./EngineReader.vue";

const messages = { downloadSize: "[{size}]" };
const examples = [{ id: "one", label: "One", code: 'echo "one"' }];

const code = ref('echo "vue"');
const events = ref<string[]>([]);
const lesson = ref<InstanceType<typeof Playground> | null>(null);
const model = useElementPlayground(lesson);
const heard = (name: string) => events.value.push(name);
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
      :examples="examples"
      @change="(_value, detail) => heard(`code:${detail.by}`)"
      @state="heard('state')"
      @items="heard('items')"
      @diagnostics="heard('diagnostics')"
      @link="heard('link')"
    >
      <template #run-icon><b>R</b></template>
    </Playground>
    <PlaygroundOutput for="lesson" output="run" controls />
    <!-- A site's item view, written as Vue component, is on the page of ViewsApp (`/<name>-views/`), so that this page registers nothing (D124). -->
    <button type="button" id="set" @click="code = 'echo &quot;set by the page&quot;'">Set</button>
    <button type="button" id="run" @click="void model?.run()">Run from the page</button>
    <button type="button" id="mark" @click="model?.feature('marks').then((m) => m.link([{ from: 0, to: 4 }]))">Link</button>
    <ul id="events">
      <li v-for="(name, i) in events" :key="i">{{ name }}</li>
    </ul>
  </main>
</template>
