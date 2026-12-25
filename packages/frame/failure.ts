/** The longest text of a failure, its message and its stack each: a longer one is cut. */
export const MAX_FAILURE = 64 * 1024;

/**
 * A worker's failure as an error (docs/plan.md D233), for a host of any kind: the sandbox frame's page,
 * and the kit's world under Node.js. `message` is what the worker's error says, its name and message,
 * for a reader. `stack` is the worker's, for a console or a log alone, with the message in front where
 * the browser's leaves it out; without one it is the message. The worker chooses both texts, so nothing here
 * takes longer than in proportion to their length: whether the one is anywhere in the other would.
 */
export function workerError(message: string, stack?: string): Error {
  const said = message.slice(0, MAX_FAILURE);
  const trace = stack?.slice(0, MAX_FAILURE);
  const error = new Error(said);
  error.stack = !trace ? said : trace.startsWith(said) ? trace : `${said}\n${trace}`;
  return error;
}
