import mdx from "@astrojs/mdx";
import solid from "@astrojs/solid-js";
import { generateHydrationScript } from "@solidjs/web";
import { defineConfig } from "astro/config";
import paidia from "@paidia/astro";

const dir = process.env["PLAYGROUNDS_DIR"];
if (!dir) throw new Error("PLAYGROUNDS_DIR: the built playgrounds directory");

// Solid's hydration bootstrap (`window._$HY`), which @astrojs/solid-js puts inline in a page
// and Astro's CSP does not hash: its text, between the tags.
const hydration = /<script>([\s\S]*?)<\/script>/.exec(generateHydrationScript())?.[1];
if (hydration === undefined) throw new Error("@solidjs/web wrote no hydration script");

export default defineConfig({
  integrations: [
    solid(),
    mdx(),
    paidia({
      dir,
      base: "/paidia/",
      inlineScripts: [hydration],
      tabGroups: { label: "Version", sync: "version" },
    }),
  ],
  // A strict policy, as a meta element with hashes for Astro's own inline scripts. The integration
  // adds what a page with playgrounds needs: the frames, the packages' files, and blob: images.
  security: {
    csp: {
      directives: ["default-src 'none'", "img-src 'self'", "base-uri 'none'", "form-action 'none'"],
    },
  },
});
