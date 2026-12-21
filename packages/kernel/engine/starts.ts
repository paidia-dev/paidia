/**
 * The starts of workers that go on now on the page, of any package (docs/plan.md D175). What is
 * made ready ahead of the reader (`./ahead.ts`, `./early.ts`) waits for them, and an engine started
 * ahead that is not ready yet gives way to one of another package. In the engine's chunk: the
 * engine says when it starts (`./workers.ts`).
 */

const going = new Set<Promise<unknown>>();
const heard = new Set<(engine: object) => void>();

/** `engine` starts workers; `start` settles when that is over. */
export function startGoes(engine: object, start: Promise<unknown>): void {
  going.add(start);
  const over = () => void going.delete(start);
  start.then(over, over);
  for (const handler of heard) handler(engine);
}

/** `handler` is called with each engine that begins to start workers. */
export const onStart = (handler: (engine: object) => void): void => void heard.add(handler);

/** Resolves once no start goes on. */
export async function startsOver(): Promise<void> {
  while (going.size > 0) await Promise.allSettled([...going]);
}
