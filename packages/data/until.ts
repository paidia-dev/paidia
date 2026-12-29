// SPDX-License-Identifier: MIT OR Apache-2.0
/** What `wait` gives, or the reason of `signal` if it is aborted first. */
export function until<T>(signal: AbortSignal | undefined, wait: Promise<T>): Promise<T> {
  if (!signal) return wait;
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    if (signal.aborted) stop();
    signal.addEventListener("abort", stop, { once: true });
    void wait.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });
}
