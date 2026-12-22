/**
 * Long work done a piece at a time: it yields wherever it can be broken off.
 * It comes out the same whether it's done all at once or in pieces.
 */
export type Pieces<T> = Generator<void, T, void>;

/** All of it, now. */
export function atOnce<T>(work: Pieces<T>): T {
  for (;;) {
    const r = work.next();
    if (r.done) return r.value;
  }
}

/** All of it, with a chance to `breathe` between the pieces. */
export async function inPieces<T>(work: Pieces<T>, breathe: () => Promise<void>): Promise<T> {
  for (;;) {
    const r = work.next();
    if (r.done) return r.value;
    await breathe();
  }
}
