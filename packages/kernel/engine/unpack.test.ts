import { expect, it, vi } from "vitest";
import { Unpacker } from "./unpack.ts";

it("a frame that is refused before a file needs it is no unhandled rejection, and fails the file that comes", async () => {
  // Vitest fails the run for a rejection that nothing handles.
  const over = vi.fn();
  const refused = new Error("this page allows no frame");
  const unpacker = new Unpacker(Promise.reject(refused), over);
  await vi.waitFor(() => expect(over).toHaveBeenCalledOnce());
  await new Promise((resolve) => setTimeout(resolve, 0));
  await expect(unpacker.unpack(new Blob([]), 0, "")).rejects.toBe(refused);
});
