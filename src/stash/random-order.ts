// A random order that stays put while a list is scrolled: the same seed gives the same pages.

/** The seed in a Stash sort (`random_<seed>`), else one drawn now. */
export function randomSeed(sort: string): number {
  const seeded = /^random_(\d+)$/.exec(sort);
  return seeded ? Number(seeded[1]) % 2147483647 || 1 : Math.floor(Math.random() * 2147483646) + 1;
}
