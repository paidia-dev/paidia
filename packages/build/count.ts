/** A count with its noun, as a finding or a command says it: `1 page`, `2 pages`. */
export const count = (n: number, one: string, many = `${one}s`): string =>
  `${n} ${n === 1 ? one : many}`;
