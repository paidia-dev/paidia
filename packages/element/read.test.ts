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
  } finally {
    for (const key of Object.keys(put)) Reflect.deleteProperty(Object.prototype, key);
  }
});
