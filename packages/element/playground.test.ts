import { describe, expect, it } from "vitest";
import { forward } from "./playground.ts";

describe("a model's event on the element", () => {
  const heard = (target: EventTarget, name: string) => {
    const events: CustomEvent[] = [];
    target.addEventListener(name, (event) => events.push(event as CustomEvent));
    return events;
  };

  it("arrives as it came: the framework's and a site feature's, bubbling and composed", () => {
    const host = new EventTarget();
    const framework = heard(host, "playground-input");
    const site = heard(host, "acme.graded");
    expect(forward(host, "playground-input", { output: "run" }, { cancelable: false })).toBe(true);
    expect(forward(host, "acme.graded", { score: 3 }, { cancelable: true })).toBe(true);
    expect(framework.map((e) => [e.detail, e.bubbles, e.composed, e.cancelable])).toEqual([
      [{ output: "run" }, true, true, false],
    ]);
    expect(site.map((e) => [e.detail, e.cancelable])).toEqual([[{ score: 3 }, true]]);
  });

  it("is cancelled for the feature when the page cancels it", () => {
    const host = new EventTarget();
    host.addEventListener("acme.submit", (event) => event.preventDefault());
    expect(forward(host, "acme.submit", null, { cancelable: true })).toBe(false);
  });

  it("is never a platform event, whatever the model dispatched", () => {
    const host = new EventTarget();
    const names = ["click", "command", "submit", "input", "change"];
    const lists = names.map((name) => heard(host, name));
    for (const name of names) expect(forward(host, name, {}, { cancelable: true })).toBe(true);
    expect(lists.flat()).toEqual([]);
  });
});
