/** The error a host makes of a worker's failure (docs/plan.md D233). */
import { expect, it } from "vitest";
import { MAX_FAILURE, workerError } from "./failure.ts";

it("puts the message in front of a stack that leaves it out, and cuts both", () => {
  const stack = "Error: no\n    at run (blob:null/w:1:1)";
  expect(workerError("Error: no", stack).stack).toBe(stack);
  expect(workerError("Error: no", "run@blob:null/w:1:1").stack).toBe(
    "Error: no\nrun@blob:null/w:1:1",
  );
  expect(workerError("Error: no").stack).toBe("Error: no");
  const long = workerError("m".repeat(MAX_FAILURE + 1), "s".repeat(MAX_FAILURE + 1));
  expect(long.message).toHaveLength(MAX_FAILURE);
  expect(long.stack).toHaveLength(2 * MAX_FAILURE + 1);
});

it("takes no longer for texts that nearly repeat each other", () => {
  // To look for the one in the other takes a third of a second in V8.
  const message = `${"a".repeat(8192)}b${"a".repeat(16_384)}`;
  const stack = "a".repeat(MAX_FAILURE);
  // The processor's time, in microseconds: a busy machine makes a test wait, not compute.
  const began = process.threadCpuUsage();
  for (let i = 0; i < 10; i++) workerError(message, stack);
  const { user, system } = process.threadCpuUsage(began);
  expect(user + system).toBeLessThan(200_000);
});
