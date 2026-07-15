// Storage abstraction.
//
// Right now this persists to the browser's localStorage, which is
// per-device and per-browser only (not shared across users or devices).
//
// When you're ready for real multi-user usage tracking, replace the
// three functions below with calls to your backend/database — nothing
// in App.jsx needs to change, since it only ever calls storage.get/set.

export const storage = {
  async get(key) {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? { key, value: raw } : null;
    } catch (e) {
      return null;
    }
  },
  async set(key, value) {
    try {
      window.localStorage.setItem(key, value);
      return { key, value };
    } catch (e) {
      return null;
    }
  },
};
