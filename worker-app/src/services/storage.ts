/**
 * Async key-value storage adapter. The web build uses localStorage; the React Native build
 * swaps this file for AsyncStorage / SQLite without touching callers.
 */
export interface KeyValueStorage {
  getJSON<T>(key: string): Promise<T | null>;
  setJSON(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
}

export class StorageFullError extends Error {
  constructor() {
    super('Phone storage is full. Connect to the internet so saved photos can upload.');
    this.name = 'StorageFullError';
  }
}

const PREFIX = 'sop-worker:';

export const storage: KeyValueStorage = {
  async getJSON<T>(key: string) {
    const raw = window.localStorage.getItem(PREFIX + key);
    if (raw == null) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  },
  async setJSON(key, value) {
    try {
      window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch (err) {
      if (err instanceof DOMException && err.name === 'QuotaExceededError') throw new StorageFullError();
      throw err;
    }
  },
  async remove(key) {
    window.localStorage.removeItem(PREFIX + key);
  },
};
