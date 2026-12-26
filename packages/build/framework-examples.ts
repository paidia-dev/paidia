/**
 * The smallest example of each framework package, for its README (`npm-framework.ts`): the element with the
 * code bound both ways, by the handler that docs/frameworks.md names under "Each edit". Astro's is the
 * integration and a page with the fence that it makes a playground.
 */
import type { PackageId } from "./npm-common.ts";

const HI = `'print("hi")'`;

type Block = readonly [language: string, code: string];

/** By the package's id: each block's language, and its lines. */
export const FRAMEWORK_EXAMPLES: Readonly<Partial<Record<PackageId, readonly Block[]>>> = {
  react: [
    [
      "tsx",
      `import { useState } from "react";
import { Playground } from "@paidia/react";

export function Lesson() {
  const [code, setCode] = useState(${HI});
  return <Playground language="python" value={code} onChange={setCode} />;
}`,
    ],
  ],
  preact: [
    [
      "tsx",
      `import { useState } from "preact/hooks";
import { Playground } from "@paidia/preact";

export function Lesson() {
  const [code, setCode] = useState(${HI});
  return <Playground language="python" value={code} onInput={setCode} />;
}`,
    ],
  ],
  solid: [
    [
      "tsx",
      `import { createSignal } from "solid-js";
import { Playground } from "@paidia/solid";

export function Lesson() {
  const [code, setCode] = createSignal(${HI});
  return <Playground language="python" value={code()} onInput={setCode} />;
}`,
    ],
  ],
  vue: [
    [
      "vue",
      `<script setup lang="ts">
import { ref } from "vue";
import { Playground } from "@paidia/vue";
const code = ref(${HI});
</script>
<template>
  <Playground language="python" v-model="code" />
</template>`,
    ],
  ],
  svelte: [
    [
      "svelte",
      `<script lang="ts">
  import { Playground } from "@paidia/svelte";
  let code = $state(${HI});
</script>
<Playground language="python" bind:value={code} />`,
    ],
  ],
  angular: [
    [
      "ts",
      `import { Component, signal } from "@angular/core";
import { Playground } from "@paidia/angular";

@Component({
  selector: "app-lesson",
  imports: [Playground],
  template: '<paidia-playground language="python" [(value)]="code" />',
})
export class Lesson {
  code = signal(${HI});
}`,
    ],
  ],
  astro: [
    [
      "ts",
      `// astro.config.ts
import { defineConfig } from "astro/config";
import paidia from "@paidia/astro";

export default defineConfig({
  integrations: [paidia({ dir: "playgrounds" })],
});`,
    ],
    [
      "md",
      `<!-- src/pages/lesson.md -->

\`\`\`python playground
print("hi")
\`\`\``,
    ],
  ],
};
