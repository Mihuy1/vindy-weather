import { createStore, del, get, set, type UseStore } from "idb-keyval";

export interface KeyValueStorage {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
}

export const DATABASE_NAME = "vindy-weather";
export const OBJECT_STORE_NAME = "keyval";

export function createIdbStorage(): KeyValueStorage {
  const store: UseStore = createStore(DATABASE_NAME, OBJECT_STORE_NAME);
  return {
    get: (key) => get(key, store),
    set: (key, value) => set(key, value, store),
    del: (key) => del(key, store),
  };
}
