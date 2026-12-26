/** What a build says on the terminal (`./output.ts`). */
import { expect, it, vi } from "vitest";
import { say, warn } from "./output.ts";

it("says a line that names a file as text, whatever its name holds (D243)", () => {
  const said: unknown[] = [];
  const log = vi.spyOn(console, "log").mockImplementation((text) => said.push(text));
  const warned = vi.spyOn(console, "warn").mockImplementation((text) => said.push(text));
  for (const tell of [say, warn]) tell("note: a\u001b[2J\u009b2J\u202e.txt");
  log.mockRestore();
  warned.mockRestore();
  expect(said).toHaveLength(2);
  for (const text of said)
    for (const raw of ["\u001b", "\u009b", "\u202e"]) expect(text).not.toContain(raw);
});
