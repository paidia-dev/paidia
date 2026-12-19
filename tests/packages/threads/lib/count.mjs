/** Two workers add 1000 each to one counter in shared memory, both held until both are there. */
export async function count() {
  const shared = new Int32Array(new SharedArrayBuffer(12));
  const workers = [0, 1].map(() => {
    const worker = new Worker(new URL("count.worker.mjs", import.meta.url), { type: "module" });
    const done = new Promise((resolve, reject) => {
      worker.onmessage = (event) => resolve(event.data);
      worker.onerror = (event) => reject(new Error(event.message));
    });
    worker.postMessage(shared);
    return done;
  });
  const waited = await Promise.all(workers);
  return `two workers counted ${Atomics.load(shared, 0)}, ${waited.filter(Boolean).length} waited`;
}
