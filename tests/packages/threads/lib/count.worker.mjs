// Slot 0 counts, slot 1 says how many workers are here. The first blocks in `Atomics.wait` until
// the second wakes it; each answers whether it was the one that waited.
onmessage = ({ data: shared }) => {
  const first = Atomics.add(shared, 1, 1) === 0;
  if (first) while (Atomics.load(shared, 2) === 0) Atomics.wait(shared, 2, 0);
  else {
    Atomics.store(shared, 2, 1);
    Atomics.notify(shared, 2);
  }
  for (let i = 0; i < 1000; i++) Atomics.add(shared, 0, 1);
  postMessage(first);
};
