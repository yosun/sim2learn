import { vi } from 'vitest';

// Core verification must never begin making billable or nondeterministic model
// calls simply because a developer happens to have credentials in their shell,
// browser storage, or a local .env file. Individual contract tests opt back in
// with a fake key and a mocked fetch response.
vi.stubEnv('VITE_GEMINI_API_KEY', '');
vi.stubEnv('GEMINI_API_KEY', '');

delete (globalThis as typeof globalThis & { GEMINI_API_KEY?: string }).GEMINI_API_KEY;

const values = new Map<string, string>();
const memoryStorage: Storage = {
  get length() {
    return values.size;
  },
  clear: () => values.clear(),
  getItem: key => values.get(key) ?? null,
  key: index => [...values.keys()][index] ?? null,
  removeItem: key => values.delete(key),
  setItem: (key, value) => values.set(key, String(value))
};

Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: memoryStorage
});
