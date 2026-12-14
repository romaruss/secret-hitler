import { randomUUID } from 'node:crypto';
import seedrandom from 'seedrandom';

export type Random = () => number;

export const createRandom = (seed?: string): Random => seedrandom(seed ?? randomUUID());

export const randomInt = (random: Random, maxExclusive: number): number =>
  Math.floor(random() * maxExclusive);

/** Fisher-Yates shuffle returning a new array. */
export const shuffle = <T>(items: readonly T[], random: Random): T[] => {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = randomInt(random, i + 1);
    const current = result[i] as T;
    result[i] = result[j] as T;
    result[j] = current;
  }
  return result;
};
