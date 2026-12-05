<script setup lang="ts">
// A Vue page that uses `paidia/vue` as a site would: the server renders it, the client hydrates it.
import { Playground, PlaygroundOutput, useElementPlayground, usePlaygroundState } from "paidia/vue";
import { ref } from "vue";

const messages = { runSized: "Go ({name}, {size})" };
const examples = [{ id: "one", label: "One", code: 'echo "one"' }];

const code = ref('echo "vue"');
const events = ref<string[]>([]);
const lesson = ref<InstanceType<typeof Playground> | null>(null);
const model = useElementPlayground(lesson);
const phase = usePlaygroundState(model, (s) => s.phase);
const heard = (name: string) => events.value.push(name);
</script>

<template>
  <main>
    <p id="mirror">{{ code }}</p>
    <p id="phase">{{ phase ?? "none" }}</p>
    <Playground
      id="lesson"
      ref="lesson"
      language="echo"
      base="/paidia/"
      v-model:code="code"
      :messages="messages"
      setup="# setup <b>"
      :examples="examples"
      @code-change="heard('code')"
      @state="heard('state')"
      @items="heard('items')"
      @diagnostics="heard('diagnostics')"
      @link="heard('link')"
    />
    <PlaygroundOutput for="lesson" output="run" controls />
    <button type="button" id="set" @click="code = 'echo &quot;set by the page&quot;'">Set</button>
    <button type="button" id="run" @click="void model?.run()">Run from the page</button>
    <button type="button" id="mark" @click="model?.link([{ from: 0, to: 4 }])">Link</button>
    <ul id="events">
      <li v-for="(name, i) in events" :key="i">{{ name }}</li>
    </ul>
  </main>
</template>
