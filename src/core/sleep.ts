/** Waits so long. A file of its own, so tests don't have to. */
export const sleep = (ms: number): Promise<void> =>
  new Promise((done) => setTimeout(done, ms));
