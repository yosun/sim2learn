import { CanonicalWorldDocument } from '../document/schema';

const DB_NAME = 'SpatialNotebookDB';
const STORE_NAME = 'snapshots';
const DB_VERSION = 1;

let dbPromise: Promise<IDBDatabase> | null = null;

function getDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB is not available in this environment.'));
      return;
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => {
      reject(new Error('Failed to open IndexedDB'));
    };

    request.onsuccess = () => {
      resolve(request.result);
    };

    request.onupgradeneeded = (event: IDBVersionChangeEvent) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
  });

  return dbPromise;
}

export async function saveSnapshot(id: string, document: CanonicalWorldDocument): Promise<void> {
  try {
    const db = await getDb();
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      
      // Store a deep clone to ensure we're not saving references that might mutate
      const request = store.put(structuredClone(document), id);

      request.onsuccess = () => resolve();
      request.onerror = () => reject(new Error('Failed to save snapshot to IndexedDB'));
    });
  } catch (err) {
    console.warn('[snapshotDb] IndexedDB unavailable, skipping local snapshot save:', err);
  }
}

export async function loadSnapshot(id: string): Promise<CanonicalWorldDocument | null> {
  try {
    const db = await getDb();
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, 'readonly');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(id);

      request.onsuccess = () => {
        resolve(request.result as CanonicalWorldDocument || null);
      };
      
      request.onerror = () => reject(new Error('Failed to load snapshot from IndexedDB'));
    });
  } catch (err) {
    console.warn('[snapshotDb] IndexedDB unavailable, returning null for snapshot load:', err);
    return null;
  }
}

export async function clearSnapshots(): Promise<void> {
  try {
    const db = await getDb();
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.clear();

      request.onsuccess = () => resolve();
      request.onerror = () => reject(new Error('Failed to clear snapshots from IndexedDB'));
    });
  } catch (err) {
    console.warn('[snapshotDb] IndexedDB unavailable, skipping snapshot clear:', err);
  }
}
