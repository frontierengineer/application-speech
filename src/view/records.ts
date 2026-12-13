import type { Store } from '../../../application';
import { ACTIVITY_PREFIX, type ActivityRecord, recordOf } from '../activity.ts';

export interface Records {
  // Each worker's record, by its key in the store.
  held: ReadonlyMap<string, ActivityRecord>;
  // Answers once those in the store were read.
  read(): Promise<void>;
  stop(): void;
}

// What each worker's engine keeps of its activity in the store, followed as
// it changes: changed() is called each time one was read or went away, and
// failed() with why one could not be read.
export function followRecords(store: Store, changed: () => void, failed: (reason: string) => void): Records {
  const held = new Map<string, ActivityRecord>();
  const reads = new Map<string, number>();
  const readOne = async (key: string): Promise<void> => {
    const asked = (reads.get(key) ?? 0) + 1;
    reads.set(key, asked);
    const got = await store.getJson(key);
    if (reads.get(key) !== asked) return;
    if (!got.ok) {
      failed(got.message);
      return;
    }
    const record = recordOf(got.value);
    if (record === null) held.delete(key);
    else held.set(key, record);
    changed();
  };
  const watched = store.watch(ACTIVITY_PREFIX, (change) => {
    if (change.kind === 'written') {
      void readOne(change.key);
      return;
    }
    reads.set(change.key, (reads.get(change.key) ?? 0) + 1);
    held.delete(change.key);
    changed();
  });
  return {
    held,
    async read() {
      const keys = await store.list(ACTIVITY_PREFIX);
      if (keys.ok) await Promise.all(keys.value.map(readOne));
      else failed(keys.message);
      changed();
    },
    stop: () => watched.unsubscribe(),
  };
}
