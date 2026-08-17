// Core verification must never begin making billable or nondeterministic model
// calls simply because a developer happens to have server credentials in their
// shell or a local .env file. Individual transport tests opt back in with a
// mocked Worldmatica backend response.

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
