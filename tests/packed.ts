/**
 * The package `packed` (docs/plan.md D19): the `lazy` package with an outputs worker of WebAssembly's kind, and two
 * files that `assemble` stores as brotli, one of them in parts and lazy. For `prepare.ts` and `embed-prepare.ts`.
 */
import { cp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { assemble, type ManifestSource } from "../packages/build/assemble.ts";

/** The texts of the two: of hardly any repetition but themselves twice, further apart than gzip looks back. Each saves over 512 KiB. */
export function packedTexts(): Record<"data/start.bin" | "data/late.bin", string> {
  let seed = 7;
  const digits = (length: number) =>
    Array.from({ length }, () => {
      seed = (seed * 48271) % 2147483647;
      return (seed % 36).toString(36);
    }).join("");
  const twice = (text: string) => text + text;
  return { "data/start.bin": twice(digits(900_000)), "data/late.bin": twice(digits(1_100_000)) };
}

export async function writePacked(target: string): Promise<void> {
  await cp(join(import.meta.dirname, "packages", "lazy"), target, { recursive: true });
  for (const [path, text] of Object.entries(packedTexts()))
    await writeFile(join(target, path), text);
  const source = JSON.parse(await readFile(join(target, "source.json"), "utf8")) as ManifestSource;
  const outputs = source.workers[0];
  const variant = outputs?.variants[0];
  if (!outputs || !variant) throw new Error("the lazy package has no outputs worker");
  const files = ["outputs.js", "data/start.bin", { path: "data/late.bin", lazy: true }];
  const workers = [{ ...outputs, variants: [{ ...variant, runtime: "wasm" as const, files }] }];
  const described = { ...source, id: "packed", name: "Packed", extensions: [".packed"], workers };
  const { workers: made } = await assemble(target, described, { partBytes: 620_000 });
  const stored = made[0]?.variants[0]?.files
    .slice(1)
    .map((f) => [f.encoding, f.parts?.length ?? 0]);
  if (JSON.stringify(stored) !== '[["brotli",0],["brotli",2]]')
    throw new Error(`the files of packed are stored as ${JSON.stringify(stored)}`);
}
