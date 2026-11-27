// 아주 작은 IndexedDB key-value 저장소 (필기 데이터가 커질 수 있어 localStorage 대신 사용)
const db = new Promise((resolve, reject) => {
  const req = indexedDB.open('quest-house', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('kv');
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

async function run(mode, fn) {
  const tx = (await db).transaction('kv', mode);
  const req = fn(tx.objectStore('kv'));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const get = async (key, fallback) => (await run('readonly', (s) => s.get(key))) ?? fallback;
export const set = (key, value) => run('readwrite', (s) => s.put(value, key));
export const del = (key) => run('readwrite', (s) => s.delete(key));
