/**
 * Data for editors (docs/plan.md D87): `html-custom-data.json`, which VS Code
 * reads to complete and explain the elements' tags and attributes in HTML,
 * and `web-types.json`, which JetBrains IDEs read for the same. The Custom
 * Elements Manifest (`custom-elements.json`) is `api.ts`'s own.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ATTRIBUTES,
  type AttributeRow,
  CONTROL_ATTRIBUTES,
  OUTPUT_ATTRIBUTES,
  TABS_ATTRIBUTES,
} from "../../data/attributes.ts";
import { API } from "../../element/api.ts";

const version = (): string => {
  const pkg = JSON.parse(
    readFileSync(join(import.meta.dirname, "..", "..", "..", "package.json"), "utf8"),
  ) as { paidia: { version: string } };
  return pkg.paidia.version;
};

const markdown = (value: string) => ({ kind: "markdown", value });

/**
 * The words an editor offers for an attribute: its row's `values` (`packages/data/attributes.ts`),
 * or for a row that takes ids besides its words, which `values` would refuse, those words here.
 */
const OPEN_WORDS: Record<string, Record<string, readonly string[]>> = {
  "paidia-playground": { live: ["shown", "all", "none"], tabs: ["all", "none"] },
};

const TABLES: Record<string, Readonly<Record<string, AttributeRow>>> = {
  "paidia-playground": ATTRIBUTES,
  "paidia-output": OUTPUT_ATTRIBUTES,
  "paidia-control": CONTROL_ATTRIBUTES,
  "paidia-tabs": TABS_ATTRIBUTES,
};

const wordsOf = (tag: string, name: string): readonly string[] | undefined =>
  TABLES[tag]?.[name]?.values ?? OPEN_WORDS[tag]?.[name];

const attributesOf = (tag: string) =>
  (API.find((e) => e.tag === tag)?.attributes ?? []).filter(
    (a) => !a.description.startsWith("Deprecated"),
  );

/** `html-custom-data.json`, VS Code's custom data format 1.1. */
export function htmlCustomData(): string {
  return `${JSON.stringify(
    {
      version: 1.1,
      tags: API.map((e) => ({
        name: e.tag,
        description: markdown(e.summary),
        attributes: attributesOf(e.tag).map((a) => {
          const values = wordsOf(e.tag, a.name);
          return {
            name: a.name,
            description: markdown(a.description),
            ...(values ? { values: values.map((name) => ({ name })) } : {}),
          };
        }),
      })),
    },
    null,
    2,
  )}\n`;
}

/** `web-types.json`, JetBrains' web-types format. */
export function webTypes(): string {
  return `${JSON.stringify(
    {
      $schema: "https://json.schemastore.org/web-types",
      // The npm package that ships the file (docs/plan.md D148).
      name: "@paidia/core",
      version: version(),
      "description-markup": "markdown",
      contributions: {
        html: {
          elements: API.map((e) => ({
            name: e.tag,
            description: e.summary,
            attributes: attributesOf(e.tag).map((a) => ({
              name: a.name,
              description: a.description,
              value:
                a.type === "boolean"
                  ? { kind: "no-value" }
                  : {
                      kind: "plain",
                      type: a.type === "number" ? "number" : "string",
                      // A flag with words may stand alone.
                      ...(a.row.flag ? { required: false } : {}),
                    },
            })),
            js: {
              properties: e.properties.map((p) => ({
                name: p.name,
                description: p.description,
                type: p.type,
              })),
              events: e.events.map((v) => ({ name: v.name, description: v.description })),
            },
          })),
        },
      },
    },
    null,
    2,
  )}\n`;
}
