const running = new Set<string>();

/** Runs an action that makes something. Asking again while it is still running does nothing, so one intention makes one thing. */
export async function once<T>(key: string, work: () => Promise<T>): Promise<T | undefined> {
  if (running.has(key)) return undefined;
  running.add(key);
  try { return await work(); } finally { running.delete(key); }
}
