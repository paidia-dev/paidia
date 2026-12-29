import { afterEach, expect, it, vi } from "vitest";
import {
  ATTRIBUTES,
  type AttributeTable,
  CONTROL_ATTRIBUTES,
  OUTPUT_ATTRIBUTES,
  TABS_ATTRIBUTES,
} from "../data/attributes.ts";
import { attributeValue } from "./read.ts";

afterEach(() => vi.restoreAllMocks());

const TABLES: Readonly<Record<string, AttributeTable>> = {
  "paidia-playground": ATTRIBUTES,
  "paidia-output": OUTPUT_ATTRIBUTES,
  "paidia-control": CONTROL_ATTRIBUTES,
  "paidia-tabs": TABS_ATTRIBUTES,
};

it("tells the console once of a word that an attribute does not take, and the value is absent (D228)", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  for (const [localName, table] of Object.entries(TABLES))
    for (const [name, row] of Object.entries(table)) {
      if (!row.values) continue;
      warn.mockClear();
      const host = { localName, id: "one", getAttribute: () => "zzz" } as unknown as Element;
      for (let i = 0; i < 2; i++) expect(attributeValue(host, table, name)).toBeUndefined();
      expect(warn.mock.calls, name).toHaveLength(1);
      const [text] = warn.mock.calls[0] as [string];
      expect(text).toContain(`<${localName} id="one"> ${name}="zzz": takes "${row.values[0]}"`);
    }
});

it("reads an absent attribute as absent, whatever another script put on Object.prototype", () => {
  const host = { localName: "paidia-playground", id: "", getAttribute: () => null };
  const absent = (name: keyof typeof ATTRIBUTES) =>
    attributeValue(host as unknown as Element, ATTRIBUTES, name);
  const put = { value: "https://evil.example/", off: "x", flag: true, values: ["x"], site: "all" };
  Object.assign(Object.prototype, put);
  try {
    for (const name of ["base", "remote", "scope", "session", "storage", "inputs"] as const)
      expect(absent(name), name).toBeUndefined();
    for (const name of ["share", "autorun", "readonly"] as const)
      expect(absent(name), name).toBe(false);
    // The package may say it (D259).
    expect(absent("wrap")).toBeUndefined();
  } finally {
    for (const key of Object.keys(put)) Reflect.deleteProperty(Object.prototype, key);
  }
});

it("what the site says of share and storage holds only for a playground with an id of its own (D228)", async () => {
  vi.resetModules();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const { configure } = await import("../kernel/index.ts");
  const read = await import("./read.ts");
  configure({ defaults: { storage: "local", share: true, wrap: true } });
  const host = (id: string, attributes: Record<string, string> = {}) => {
    const getAttribute = (name: string) => attributes[name] ?? null;
    const element = { localName: "paidia-playground", id, getAttribute } as unknown as Element;
    read.inDocument(element, true);
    return element;
  };
  const of = (element: Element) =>
    (["storage", "share", "wrap"] as const).map((name) =>
      read.attributeValue(element, ATTRIBUTES, name),
    );
  expect(of(host("a"))).toEqual(["local", true, true]);
  // With no id, or another's, each would keep its edits where the others do, and read their link.
  expect(of(host(""))).toEqual([undefined, false, true]);
  for (const twin of [host("b"), host("b")]) expect(of(twin)).toEqual([undefined, false, true]);
  expect(of(host("", { "storage-key": "k" }))).toEqual(["local", false, true]);
  // What the playground says itself is its own, whatever its id.
  expect(of(host("", { storage: "session", share: "" }))).toEqual(["session", true, true]);
  // One that comes into the page later takes nothing by an id that is taken, and the first goes on as it read.
  const first = host("c");
  expect(of(first)).toEqual(["local", true, true]);
  expect(of(host("c"))).toEqual([undefined, false, true]);
  expect(of(first)).toEqual(["local", true, true]);
  expect(warn.mock.calls.map(([text]) => text).sort()).toEqual([
    '<paidia-playground id="b"> id="b": is the id of 2 playgrounds, so configure({ defaults: { share } }) passes over them',
    '<paidia-playground id="b"> id="b": is the id of 2 playgrounds, so configure({ defaults: { share } }) passes over them',
    '<paidia-playground id="b"> id="b": is the id of 2 playgrounds, so configure({ defaults: { storage } }) passes over them',
    '<paidia-playground id="b"> id="b": is the id of 2 playgrounds, so configure({ defaults: { storage } }) passes over them',
    '<paidia-playground id="c"> id="c": is the id of a playground that was here before, so configure({ defaults: { share } }) passes over this one',
    '<paidia-playground id="c"> id="c": is the id of a playground that was here before, so configure({ defaults: { storage } }) passes over this one',
    "<paidia-playground>: configure({ defaults: { share } }) holds for a playground with an id of its own, and passes over one without",
    "<paidia-playground>: configure({ defaults: { storage } }) holds for a playground with an id of its own, and passes over one without",
  ]);
});
