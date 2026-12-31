/**
 * Serialises async work per key inside one process, preventing lost updates
 * when two requests from the same client read-modify-write the store at once.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class KeyedLock {
  private readonly tails = new Map<string, Promise<void>>();

  /** Number of keys with pending work. */
  get pending(): number {
    return this.tails.size;
  }

  /**
   * Runs `task` after every previously queued task for `key` has settled.
   *
   * @param key - Lock key.
   * @param task - Work to run exclusively.
   * @returns The task result.
   *
   * @author Andres Gutierrez Velez
   * @since 30/12/2026
   * @contact sr.willardkraft@gmail.com
   */
  async run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    let release: () => void = () => undefined;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.then(() => current);
    this.tails.set(key, tail);
    await previous;
    try {
      return await task();
    } finally {
      release();
      if (this.tails.get(key) === tail) this.tails.delete(key);
    }
  }
}
