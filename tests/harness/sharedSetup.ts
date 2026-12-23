/**
 * Work that several tests share (minutes of storm passes), done once, when the first of them asks for it.
 * In a `beforeAll` that fails or runs out of time vitest skips the tests that needed it, and nothing says which
 * (BL-101). Here each of them fails, with a message that names the setup (Spec 23, VEH-12).
 */
export interface SharedSetup<T> {
  /** Its result, the same for every test that awaits it; rejects for all of them if the work failed or ran out of time. */
  (): Promise<T>;
  /** The timeout for a test that awaits it (ms): past the setup's own limit, so that its message comes first. */
  readonly timeout: number;
}

/** `limitS` is there to end a hang, not to check speed: give it several times what a busy machine takes.
 *  `stop` is aborted when the time is up; the work ends what it has started. */
export function sharedSetup<T>(name: string, limitS: number, work: (stop: AbortSignal) => Promise<T>): SharedSetup<T> {
  let result: Promise<T> | null = null;
  return Object.assign(() => (result ??= run(name, limitS, work)), { timeout: limitS * 1000 + 30_000 });
}

async function run<T>(name: string, limitS: number, work: (stop: AbortSignal) => Promise<T>): Promise<T> {
  const stop = new AbortController();
  const late = new Error(`The setup "${name}" ran out of time (limit ${limitS} s), so this test could not run.`);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work(stop.signal),
      new Promise<never>((_, fail) => {
        timer = setTimeout(() => fail(late), limitS * 1000);
      }),
    ]);
  } catch (e) {
    if (e === late) throw late;
    throw new Error(`The setup "${name}" failed, so this test could not run: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
  } finally {
    clearTimeout(timer);
    stop.abort();
  }
}
