// Os livros ficam no aparelho (IndexedDB): "books" tem os dados, "files" os ficheiros.
let db;
const open = () => db ??= new Promise((ok, no) => {
  const r = indexedDB.open('reader', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('books', { keyPath: 'id' }); r.result.createObjectStore('files'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const run = async (stores, mode, fn) => {
  const t = (await open()).transaction(stores, mode), out = fn(t);
  return new Promise((ok, no) => { t.oncomplete = () => ok(out?.result); t.onerror = t.onabort = () => no(t.error); });
};
export const allBooks = () => run(['books'], 'readonly', (t) => t.objectStore('books').getAll());
export const getFile = async (id) => { const b = await run(['files'], 'readonly', (t) => t.objectStore('files').get(id)); return b && new Blob([b]); };
export const saveBook = (b) => run(['books'], 'readwrite', (t) => t.objectStore('books').put(b));
export const addBook = async (b, file) => {
  const bytes = await file.arrayBuffer();
  return run(['books', 'files'], 'readwrite', (t) => { t.objectStore('files').put(bytes, b.id); t.objectStore('books').put(b); });
};
export const removeBook = (id) => run(['books', 'files'], 'readwrite', (t) => { t.objectStore('books').delete(id); t.objectStore('files').delete(id); });
export const prefs = {
  get: () => ({ size: 1, theme: 'auto', font: 'Newsreader', turn: 'slide', view: 'gallery', ...JSON.parse(localStorage.getItem('reader.prefs') || '{}') }),
  set: (p) => localStorage.setItem('reader.prefs', JSON.stringify({ ...prefs.get(), ...p })),
};
