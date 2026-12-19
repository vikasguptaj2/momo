// Several IPC notifications may describe the same change. Combine a synchronous
// burst and keep a trailing read for changes received while SQLite was busy.
export function serializeRefresh(read: () => Promise<void>) {
  let pending: Promise<void> | undefined;
  let dirty = false;
  return () => {
    if (pending) {
      dirty = true;
      return pending;
    }
    pending = Promise.resolve().then(async () => {
      try {
        do {
          dirty = false;
          await read();
        } while (dirty);
      } finally {
        pending = undefined;
      }
    });
    return pending;
  };
}
