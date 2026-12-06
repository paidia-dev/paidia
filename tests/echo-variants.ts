/**
 * The echo fixture as the test sites serve it. The fixture declares input (`takes`, `options`),
 * which the conformance kit checks; a playground that draws fields grows when its manifest
 * arrives, so the test sites serve `echo` without them (their pages measure layout) and
 * `echo-input`, the fixture whole, to the spec that is about the fields (D91).
 */
import type { ManifestSource } from "../packages/build/assemble.ts";

/** The fixture's manifest without what a reader could be asked for. */
export function withoutInput(source: ManifestSource): ManifestSource {
  return {
    ...source,
    outputs: source.outputs.map(({ takes: _takes, options: _options, ...output }) => output),
  } as ManifestSource;
}

/** The fixture's manifest under the id `echo-input`, input declared as it is. */
export function asEchoInput(source: ManifestSource): ManifestSource {
  return { ...source, id: "echo-input", aliases: [] } as ManifestSource;
}
