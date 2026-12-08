/**
 * A very small IndexedDB wrapper.
 *
 * No dependency for this: the app needs two stores and five operations, and a
 * library would cost more than it saves. Everything is promise-based and
 * fails soft — a browser that refuses IndexedDB (private mode, `file://` in
 * some browsers) must degrade to "no autosave, no recent list", never crash.
 */

// The name stays `growbyneed` on purpose: the autosave and the recent list of every
// existing installation live in this database. A new name would start empty and
// silently lose them; renaming needs a migration that copies the old one first.
const DB_NAME = 'growbyneed';
const DB_VERSION = 1;

export const STORE_RECENT = 'recent';
export const STORE_AUTOSAVE = 'autosave';

let opening: Promise<IDBDatabase | null> | null = null;

/**
 * How long to wait for the open request before giving up.
 *
 * Measured, not guessed: opened from a `file://` document, Chrome hands out an
 * `IDBOpenDBRequest` that never fires *any* event — not success, not error,
 * not blocked. Without this timeout every call that touches storage would wait
 * forever, and the UI would sit in its busy state for the rest of the session.
 */
const OPEN_TIMEOUT_MS = 3000;

/** Open the database once; `null` means IndexedDB is unusable here. */
export function openDb(): Promise<IDBDatabase | null> {
  if (opening) return opening;

  opening = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }

    let settled = false;
    const finish = (db: IDBDatabase | null) => {
      if (settled) return;
      settled = true;
      resolve(db);
    };

    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      // Chrome throws here for opaque origins.
      finish(null);
      return;
    }

    const timer = setTimeout(() => finish(null), OPEN_TIMEOUT_MS);
    const settle = (db: IDBDatabase | null) => {
      clearTimeout(timer);
      finish(db);
    };

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_RECENT)) {
        db.createObjectStore(STORE_RECENT, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_AUTOSAVE)) {
        db.createObjectStore(STORE_AUTOSAVE);
      }
    };
    request.onsuccess = () => settle(request.result);
    request.onerror = () => settle(null);
    request.onblocked = () => settle(null);
  });

  return opening;
}

function run<T>(
  store: string,
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T | null> {
  return openDb().then(
    (db) =>
      new Promise<T | null>((resolve) => {
        if (!db) {
          resolve(null);
          return;
        }
        let request: IDBRequest<T>;
        try {
          request = action(db.transaction(store, mode).objectStore(store));
        } catch {
          resolve(null);
          return;
        }
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
      }),
  );
}

export function idbGet<T>(store: string, key: IDBValidKey): Promise<T | null> {
  return run<T>(store, 'readonly', (s) => s.get(key) as IDBRequest<T>);
}

export function idbGetAll<T>(store: string): Promise<T[]> {
  return run<T[]>(store, 'readonly', (s) => s.getAll() as IDBRequest<T[]>).then(
    (rows) => rows ?? [],
  );
}

/** Returns false when the write did not happen — e.g. a value that cannot be cloned. */
export function idbPut(store: string, value: unknown, key?: IDBValidKey): Promise<boolean> {
  return run(
    store,
    'readwrite',
    (s) => (key === undefined ? s.put(value) : s.put(value, key)) as IDBRequest<IDBValidKey>,
  ).then((result) => result !== null);
}

export function idbDelete(store: string, key: IDBValidKey): Promise<void> {
  return run(store, 'readwrite', (s) => s.delete(key) as IDBRequest<undefined>).then(
    () => undefined,
  );
}

/** Is IndexedDB usable here at all? Drives the honest message in the UI. */
export async function idbAvailable(): Promise<boolean> {
  return (await openDb()) !== null;
}

/**
 * Close the connection and forget the cached handle.
 *
 * Only tests need this today — an open connection blocks `deleteDatabase`,
 * so each test has to let go before it can start from an empty store.
 */
export async function closeDb(): Promise<void> {
  const db = opening ? await opening : null;
  db?.close();
  opening = null;
}
