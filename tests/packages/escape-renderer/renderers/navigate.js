// A renderer that navigates to the test's TCP server, or has the browser fetch a page ahead, for the e2e test that
// nothing reaches the server where the frame's header allows no connection (docs/plan.md D105, D232). `only` names the way.
const make = (name, attributes) => {
  const element = Object.assign(document.createElement(name), attributes);
  document.body.append(element);
  return element;
};
const WAYS = {
  location: (to) => {
    location.href = to;
  },
  replace: (to) => location.replace(to),
  frame: (to) => make("iframe", { src: to }),
  link: (to) => make("a", { href: to }).click(),
  refresh: (to) => make("meta", { httpEquiv: "refresh", content: `0;url=${to}` }),
  prerender: (to) => make("link", { rel: "prerender", href: to }),
};
export function render(data) {
  WAYS[data.only](`http://${data.host}:${data.tcp}/navigate`);
}
