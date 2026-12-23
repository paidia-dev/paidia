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
    paidia({
      dir,
      base: "/paidia/",
      inlineScripts: [hydration],
      tabGroups: { label: "Version", sync: "version" },
    }),
  ],
  // A strict policy, as a meta element with hashes for Astro's own inline
  // scripts, plus what a page with playgrounds needs (packages/headers'
  // pageAdditions): the frames, the packages' files, and blob: images.
  security: {
    csp: {
      directives: [
        "default-src 'none'",
        "connect-src 'self'",
        "frame-src 'self'",
        "img-src 'self' blob:",
        "base-uri 'none'",
        "form-action 'none'",
      ],
      // Solid's hydration bootstrap is hashed by the playgrounds integration (`inlineScripts`).
      scriptDirective: { resources: ["'self'"] },
      styleDirective: { resources: ["'self'"] },
    },
  },
});
