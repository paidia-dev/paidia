/// <reference types="astro/client" />

// What the playgrounds integration registers for `Playground.astro`.
declare module "virtual:paidia" {
  const config: import("@paidia/core/fences").MarkdownOptions;
  export default config;
  export function firstOn(request: object): boolean;
}
