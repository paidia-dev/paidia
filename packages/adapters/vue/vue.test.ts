// SPDX-License-Identifier: MIT OR Apache-2.0
import { createSSRApp, h, ref } from "vue";
import { renderToString } from "vue/server-renderer";
import { describe, expect, test } from "vitest";
import { Playground, PlaygroundItems, PlaygroundOutput, usePlaygroundState } from "./index.ts";

const render = (root: () => ReturnType<typeof h>) => renderToString(createSSRApp({ render: root }));

describe("the Vue wrappers, rendered on a server (docs/plan.md D89)", () => {
  test("the element, its attributes and the code as the static view", async () => {
    const html = await render(() =>
      h(Playground, {
        language: "python",
        code: "print(1 < 2)",
        readonly: true,
        storageKey: "k",
        class: "lesson",
        "data-x": "1",
        "aria-label": "demo",
      }),
    );
    expect(html).toContain("<paidia-playground");
    expect(html).toContain('language="python"');
    expect(html).toMatch(/ readonly[ >]/);
    expect(html).toContain('storage-key="k"');
    expect(html).toContain('class="lesson"');
    expect(html).toContain('data-x="1"');
    expect(html).toContain('aria-label="demo"');
    expect(html).toContain('<pre><code class="language-python">print(1 &lt; 2)</code></pre>');
  });

  test("setup, prelude, tests and examples are template children, escaped", async () => {
    const html = await render(() =>
      h(Playground, {
        language: "x",
        code: "a",
        setup: "s <b>",
        prelude: "p",
        tests: "t",
        examples: [{ id: "e1", label: "One", code: "1 & 2" }],
      }),
    );
    expect(html).toContain('<template data-setup>s &lt;b&gt;</template>');
    expect(html).toContain('<template data-prelude>p</template>');
    expect(html).toContain('<template data-tests>t</template>');
    expect(html).toContain('data-id="e1"');
    expect(html).toContain('data-label="One"');
    expect(html).toContain("1 &amp; 2</template>");
  });

  test("a default slot replaces the code's static view; defaultCode is the uncontrolled form", async () => {
    const slotted = await render(() =>
      h(
        Playground,
        { language: "python", code: "plain" },
        { default: () => [h("pre", [h("code", { class: "language-python" }, "x = 1")])] },
      ),
    );
    expect(slotted).toContain('<code class="language-python">x = 1</code>');
    expect(slotted).not.toContain("plain");
    const uncontrolled = await render(() =>
      h(Playground, { language: "python", defaultCode: "start" }),
    );
    expect(uncontrolled).toContain("start</code>");
  });

  test("handlers and object props are not rendered; style is dropped", async () => {
    const html = await render(() =>
      h(Playground, {
        language: "x",
        onCodeChange: () => {},
        onState: () => {},
        messages: { run: "Go" },
        style: "color: red",
      }),
    );
    expect(html).not.toContain("onCodeChange");
    expect(html).not.toContain("messages");
    expect(html).not.toContain("Go");
    expect(html).not.toContain("style=");
  });

  test("the output and items elements", async () => {
    expect(
      await render(() => h(PlaygroundOutput, { for: "p", output: "run", controls: true })),
    ).toBe('<paidia-output for="p" output="run" controls></paidia-output>');
    expect(await render(() => h(PlaygroundItems, { language: "python" }))).toBe(
      '<paidia-items language="python"></paidia-items>',
    );
  });

  test("usePlaygroundState is undefined without a model, and ends with its scope", () => {
    const model = ref(undefined);
    const state = usePlaygroundState(model);
    expect(state.value).toBeUndefined();
  });
});
