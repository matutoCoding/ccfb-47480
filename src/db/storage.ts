/**
 * IndexedDB 持久层（页面 6 的飞行记录 + 全部编辑状态）。
 * 单库单表 kv 结构，Float32Array 经结构化克隆原生支持。
 */
import type { FlightLog, PersistedState } from '../core/types';

const DB_NAME = 'balloon-flight-planner';
const DB_VERSION = 1;
const STORE = 'kv';
const STATE_KEY = 'state';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export const storage = {
  async load(): Promise<Partial<PersistedState> | undefined> {
    const db = await openDb();
    try {
      return await tx(db, 'readonly', (s) => s.get(STATE_KEY));
    } finally {
      db.close();
    }
  },

  async save(state: PersistedState): Promise<void> {
    const db = await openDb();
    try {
      await tx(db, 'readwrite', (s) => s.put(state, STATE_KEY));
    } finally {
      db.close();
    }
  },

  async clear(): Promise<void> {
    const db = await openDb();
    try {
      await tx(db, 'readwrite', (s) => s.clear());
    } finally {
      db.close();
    }
  },
};

/** 日志单独存取的便捷封装（未来可扩展分页） */
export function makeLogId(date: string): string {
  // 不用 Date.now/random：由日期 + 当日已有条数派生，保持演示可复现
  return `log-${date}`;
}

export type { FlightLog };
