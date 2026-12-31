/** An id from each list in turn, the first list's first, each id once. */
export function inTurn(lists: string[][]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (let i = 0; i < Math.max(0, ...lists.map((l) => l.length)); i++) {
    for (const l of lists) {
      const id = l[i];
      if (id !== undefined && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
  }
  return out;
}
