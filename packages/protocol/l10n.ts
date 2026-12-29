// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Other titles for what a manifest declares (docs/plan.md D84, D205): a package's `l10n` file for a
 * language, and what a site says in its place (`configure({ titles })`), in one shape.
 */
import { type Infer, object, optional, record, string } from "./schema.ts";

const title = string({ maxLength: 64 });

/** The shape of the titles; `strict` refuses a key it does not know, as a site's settings do. */
export const l10nSchema = (strict: boolean) =>
  object(
    {
      name: optional(title),
      description: optional(string({ maxLength: 500 })),
      /** By output id: its title, its options' titles and values', its parameters' and its parts' titles. */
      outputs: optional(
        record(
          object(
            {
              title: optional(title),
              options: optional(
                record(
                  object({ title: optional(title), values: optional(record(title)) }, { strict }),
                ),
              ),
              params: optional(record(title)),
              parts: optional(record(title)),
            },
            { strict },
          ),
        ),
      ),
      /** By group id: its title. */
      groups: optional(record(title)),
      /** By the example's name in the manifest. */
      examples: optional(record(string({ maxLength: 100 }))),
    },
    { strict },
  );

/**
 * A package's file of titles in another language, JSON (D84): a missing or empty one stays the
 * manifest's.
 */
export const l10nFile = /* @__PURE__ */ l10nSchema(false);
export type L10nFile = Infer<typeof l10nFile>;
