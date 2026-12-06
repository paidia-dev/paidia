// The server's entry for the Vue and Svelte pages: what a framework's server build would hold.
// build.ts compiles it with Vite's server build and calls these to print each page's HTML.
import { render } from "svelte/server";
import { createSSRApp } from "vue";
import { renderToString } from "vue/server-renderer";
import SvelteApp from "./svelte/App.svelte";
import SvelteViewsApp from "./svelte/ViewsApp.svelte";
import VueApp from "./vue/App.vue";
import VueViewsApp from "./vue/ViewsApp.vue";

export const renderVuePage = (): Promise<string> => renderToString(createSSRApp(VueApp));
export const renderSveltePage = (): string => render(SvelteApp).body;
export const renderVueViewsPage = (): Promise<string> => renderToString(createSSRApp(VueViewsApp));
export const renderSvelteViewsPage = (): string => render(SvelteViewsApp).body;
