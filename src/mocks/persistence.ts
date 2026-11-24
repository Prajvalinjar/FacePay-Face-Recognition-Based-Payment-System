import { openMockStorage } from "@/mocks/storage-node";

/**
 * Single-document storage is deliberately limited to the synthetic demonstration.
 * A versioned write prevents lost updates across concurrent requests and replicas.
 * Callbacks can rerun and must contain no irreversible external side effects.
 */
export async function withMockState<T, R>(
  seed: () => T | Promise<T>,
  run: (state: T) => R | Promise<R>,
  writable = true,
): Promise<R> {
  const store = openMockStorage();
  for (let attempt = 0; attempt < 8; attempt++) {
    const snapshot = await store.read();
    const state: T = snapshot ? JSON.parse(snapshot.payload) : await seed();
    const result = await run(state);
    if (!writable && snapshot) return result;
    if (await store.save(snapshot?.version ?? null, JSON.stringify(state)))
      return result;
  }
  throw new Error("The workspace is busy. Please try again.");
}
