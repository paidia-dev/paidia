import { describe, expect, it } from "vitest";
import { defineControl } from "../core/controls/index.ts";
import { configure } from "../kernel/index.ts";
import { commandControl, forward, toolbarOf } from "./playground.ts";

describe("a model's event on the element", () => {
  const event = (name: string, detail: unknown, cancelable = false) =>
    new CustomEvent(name, { detail, cancelable });
  const heard = (target: EventTarget, name: string) => {
    const events: CustomEvent[] = [];
    target.addEventListener(name, (event) => events.push(event as CustomEvent));
    return events;
  };

  it("arrives as it came: the framework's and a site feature's, bubbling and composed", () => {
    const host = new EventTarget();
    const framework = heard(host, "playground-input");
    const site = heard(host, "acme.graded");
    forward(host, event("playground-input", { output: "run" }));
    const graded = event("acme.graded", { score: 3 }, true);
    forward(host, graded);
    expect(graded.defaultPrevented).toBe(false);
    expect(framework.map((e) => [e.detail, e.bubbles, e.composed, e.cancelable])).toEqual([
      [{ output: "run" }, true, true, false],
    ]);
    expect(site.map((e) => [e.detail, e.cancelable])).toEqual([[{ score: 3 }, true]]);
  });

  it("is cancelled for the feature when the page cancels it", () => {
    const host = new EventTarget();
    host.addEventListener("acme.submit", (event) => event.preventDefault());
    const submit = event("acme.submit", null, true);
    forward(host, submit);
    expect(submit.defaultPrevented).toBe(true);
  });

  it("is never a platform event, whatever the model dispatched", () => {
    const host = new EventTarget();
    const names = ["click", "command", "submit", "input", "change"];
    const lists = names.map((name) => heard(host, name));
    for (const name of names) forward(host, event(name, {}, true));
    expect(lists.flat()).toEqual([]);
  });
});

it("keeps Stop where the site's default alone starts the playground by itself (D228)", () => {
  const words = (attributes: Record<string, string>) =>
    toolbarOf({ getAttribute: (name: string) => attributes[name] ?? null } as unknown as Element);
  expect(words({ toolbar: "run" })).toEqual(["run"]);
  configure({ defaults: { autorun: true, toolbar: "copy" } });
  expect(words({ toolbar: "run" })).toEqual(["run", "stop"]);
  // The playground's own word on `autorun`, and the site's default for `toolbar`, are taken as written.
  expect(words({ toolbar: "run", autorun: "" })).toEqual(["run"]);
  expect(words({ toolbar: "none", autorun: "false" })).toEqual(["none"]);
  expect(words({})).toEqual(["copy"]);
  configure({ defaults: { autorun: false, toolbar: "default" } });
});

describe("the control a command presses", () => {
  const state = () => ({ label: "Go" });
  defineControl({ name: "acme.plain", state, press: () => {} });
  defineControl({ name: "acme.cmd", command: true, state, press: () => {} });

  it("is any built-in control's, by its name after two hyphens", () => {
    for (const name of ["run", "stop", "reset", "edit", "format", "copy", "download"])
      expect(commandControl(`--${name}`)).toBe(name);
  });

  it("is a site's only if its definition says command: true", () => {
    expect(commandControl("--acme.cmd")).toBe("acme.cmd");
    expect(commandControl("--acme.plain")).toBeUndefined();
  });

  it("is nothing for a name no control has, a platform command or no string", () => {
    for (const command of [
      "--acme.none",
      "--",
      "run",
      "x--run",
      "show-modal",
      "toggle-popover",
      7,
      null,
    ])
      expect(commandControl(command)).toBeUndefined();
  });
});
