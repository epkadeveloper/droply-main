/**
 * Fallback for browsers without the File System Access API. Incoming data is
 * flushed to IndexedDB in blocks, so JavaScript memory stays small. The final
 * Blob references the stored blocks instead of copying them into one buffer.
 */
import type { FileSink, SaveTarget, SinkFile } from "./types";

const DB_NAME = "droply-transfers";
const BLOCKS = "blocks";
const SESSIONS = "sessions";
const FLUSH_BYTES = 8 * 1024 * 1024;
const STALE_AFTER_MS = 24 * 60 * 60 * 1000;

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function committed(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error ?? new DOMException("Aborted", "AbortError"));
  });
}

function openDatabase(): Promise<IDBDatabase> {
  const open = indexedDB.open(DB_NAME, 1);
  open.onupgradeneeded = () => {
    open.result.createObjectStore(BLOCKS); // key: [sessionId, fileIndex, blockIndex]
    open.result.createObjectStore(SESSIONS); // key: sessionId, value: last update time
  };
  return request(open);
}

const sessionRange = (sessionId: string, file?: number): IDBKeyRange =>
  file === undefined
    ? IDBKeyRange.bound([sessionId], [sessionId, []])
    : IDBKeyRange.bound([sessionId, file], [sessionId, file, []]);

async function deleteSession(db: IDBDatabase, sessionId: string): Promise<void> {
  const transaction = db.transaction([BLOCKS, SESSIONS], "readwrite");
  transaction.objectStore(BLOCKS).delete(sessionRange(sessionId));
  transaction.objectStore(SESSIONS).delete(sessionId);
  await committed(transaction);
}

/** Removes data left behind by tabs that were closed more than a day ago. */
export async function removeStaleTransfers(now = Date.now()): Promise<void> {
  const db = await openDatabase();
  try {
    const store = db.transaction(SESSIONS).objectStore(SESSIONS);
    const [keys, times] = await Promise.all([request(store.getAllKeys()), request(store.getAll())]);
    for (let i = 0; i < keys.length; i += 1) {
      if (now - Number(times[i]) > STALE_AFTER_MS) await deleteSession(db, String(keys[i]));
    }
  } finally {
    db.close();
  }
}

export async function createIndexedDbTarget(sessionId: string): Promise<SaveTarget> {
  await removeStaleTransfers();
  const db = await openDatabase();

  const createSink = async (file: SinkFile, fileIndex: number): Promise<FileSink> => {
    let pending: Uint8Array<ArrayBuffer>[] = [];
    let pendingBytes = 0;
    let blockCount = 0;

    const flush = async (): Promise<void> => {
      if (pendingBytes === 0) return;
      const block = new Blob(pending);
      const transaction = db.transaction([BLOCKS, SESSIONS], "readwrite");
      transaction.objectStore(BLOCKS).put(block, [sessionId, fileIndex, blockCount]);
      transaction.objectStore(SESSIONS).put(Date.now(), sessionId);
      await committed(transaction);
      blockCount += 1;
      pending = [];
      pendingBytes = 0;
    };

    return {
      write: async (chunk) => {
        pending.push(chunk);
        pendingBytes += chunk.byteLength;
        if (pendingBytes >= FLUSH_BYTES) await flush();
      },
      finalize: async () => {
        await flush();
        const store = db.transaction(BLOCKS).objectStore(BLOCKS);
        const blocks = (await request(store.getAll(sessionRange(sessionId, fileIndex)))) as Blob[];
        if (blocks.length !== blockCount) throw new DOMException("Stored data is missing", "DataError");
        // Always a generic type: received content must never render in this origin.
        const blob = new Blob(blocks, { type: "application/octet-stream" });
        return { kind: "download", savedAs: file.name, blob };
      },
      abort: async () => {
        pending = [];
        pendingBytes = 0;
        const transaction = db.transaction(BLOCKS, "readwrite");
        transaction.objectStore(BLOCKS).delete(sessionRange(sessionId, fileIndex));
        await committed(transaction);
      },
    };
  };

  return {
    kind: "indexeddb",
    createSink,
    dispose: async () => {
      await deleteSession(db, sessionId);
      db.close();
    },
  };
}
